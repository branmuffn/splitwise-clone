// The database bugs found in the 2026-12-21 review, each as a story with real rows (supabase/migrations/20261222100000).
//
//   npm install --no-save @electric-sql/pglite      # once; does not change package.json
//   node supabase/tests/review-fixes.mjs            # schema.sql + every migration + the newest one again
//   node supabase/tests/review-fixes.mjs a.sql b.sql  # these files instead, in this order
//
// Exits 0 only if every check passes. Nothing is saved and no Supabase project is touched.
import path from "node:path";
import { readFileSync } from "node:fs";
import { apply, defaultFiles, here, newDb } from "./db.mjs";

const own = process.argv.slice(2).map((f) => path.resolve(f));
const files = own.length ? own : [...defaultFiles(), ...defaultFiles().slice(-2)]; // the last two twice: they must be safe to run again
const db = await newDb();
for (const f of files) await apply(db, f);

let failed = 0, passed = 0;
const check = (name, ok, extra = "") => {
  if (ok) passed++; else failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : ` (${typeof extra === "string" ? extra : JSON.stringify(extra)})`}`);
};
const story = async (name, fn) => {
  await db.exec("reset role; select set_config('request.jwt.claims', '', false);");
  try { await fn(); } catch (e) { check(name, false, `stopped: ${e.message}`); }
  await db.exec("reset role;");
};
const rows = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params = []) => Object.values((await rows(sql, params))[0] ?? {})[0];
// Run as the database owner (the SQL Editor, the nightly job) or as a signed-in person (row level security applies).
const admin = async (sql, params) => { await db.exec("reset role;"); return rows(sql, params); };
const as = async (uid, sql, params) => {
  await db.exec(`reset role; select set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', false); set role authenticated;`);
  try { return await rows(sql, params); } finally { await db.exec("reset role; select set_config('request.jwt.claims', '', false);"); }
};
const fails = async (p) => { try { await p; return ""; } catch (e) { return e.message; } };

let n = 0;
// kind: "email" | "anon"; age in days
const person = async (name, { email = "", age = 0 } = {}) => {
  const id = `00000000-0000-4000-9000-${String(++n).padStart(12, "0")}`;
  await admin(
    "insert into auth.users (id, email, is_anonymous, raw_user_meta_data, created_at) values ($1, $2, $3, $4, now() - $5 * interval '1 day')",
    [id, email || null, !email, { display_name: name }, age],
  );
  return id;
};
const real = (name, age = 90) => person(name, { email: `${name.toLowerCase()}-${n}@mail.test`, age });
const demo = (name, age = 40) => person(name, { email: `demo-${name.toLowerCase()}-${n}@example.com`, age });
const nameOnly = (name, age = 90) => person(name, { age });
const group = async (owner, ...others) => {
  const gid = Object.values((await as(owner, "select public.create_group('Trip', 'USD')"))[0])[0];
  for (const o of others) await as(o, "select public.join_group($1)", [(await admin("select join_code from public.groups where id = $1", [gid]))[0].join_code]);
  return gid;
};
const standin = async (gid, by, name, age = 2) => {
  const id = await nameOnly(name, 0);
  await as(by, "select public.add_standin($1, $2)", [gid, id]);
  await admin("update auth.users set created_at = now() - $2 * interval '1 day' where id = $1", [id, age]);
  return id;
};
const day = (ago) => new Date(Date.now() - ago * 864e5).toISOString().slice(0, 10);
const save = async (by, gid, paidBy, shares, o = {}) => Object.values((await as(by,
  `select public.save_expense(p_expense_id => $1, p_group_id => $2, p_description => $3, p_amount_cents => $4, p_currency => 'USD',
     p_paid_by => $5, p_category => 'general', p_notes => null, p_expense_date => $6, p_split_type => $7, p_splits => $8,
     p_split_details => $9, p_repeat_interval => $10)`,
  [o.id ?? null, gid, o.description ?? "Dinner", Object.values(shares).reduce((a, b) => a + b, 0), paidBy, o.date ?? day(3), o.type ?? "equal",
    JSON.stringify(Object.entries(shares).map(([user_id, share_cents]) => ({ user_id, share_cents }))), o.details ? JSON.stringify(o.details) : null, o.repeat ?? "none"]))[0])[0];
const pay = (by, gid, from, to, cents) => as(by,
  "insert into public.payments (group_id, from_user, to_user, amount_cents, currency) values ($1, $2, $3, $4, 'USD')", [gid, from, to, cents]);
const nightly = () => admin("select public.cleanup_old_demo_accounts() as n").then((r) => r[0].n);
const exists = async (table, id) => (await admin(`select 1 from ${table} where id = $1`, [id])).length === 1;
// Every group's balances and totals, to prove a run changed nothing that is still there.
const books = async () => Object.fromEntries((await admin(`
  select g.id, jsonb_build_object(
    'spent', (select coalesce(sum(amount_cents), 0) from public.expenses e where e.group_id = g.id),
    'shares', (select coalesce(jsonb_object_agg(user_id, c), '{}') from (select user_id, sum(share_cents) c from public.expense_splits s where s.group_id = g.id group by 1) x),
    'paid', (select coalesce(jsonb_object_agg(paid_by, c), '{}') from (select paid_by, sum(amount_cents) c from public.expenses s where s.group_id = g.id group by 1) x),
    'payments', (select coalesce(jsonb_agg(jsonb_build_array(from_user, to_user, amount_cents) order by id), '[]') from public.payments p where p.group_id = g.id)
  ) as b from public.groups g`)).map((r) => [r.id, JSON.stringify(r.b)]));
const unchanged = (before, after) => Object.keys(after).filter((g) => before[g] !== after[g]);
const lopsided = () => admin("select e.id from public.expenses e where e.amount_cents <> (select coalesce(sum(share_cents), 0) from public.expense_splits s where s.expense_id = e.id)");

// ---------------------------------------------------------------- H1: the nightly clean-up

await story("H1 stand-in with a settled share", async () => {
  const [a, b] = [await real("Ann"), await real("Ben")];
  const g = await group(a, b);
  const sam = await standin(g, a, "Sam");
  await save(a, g, a, { [a]: 3000, [b]: 3000, [sam]: 3000 });
  await pay(a, g, sam, a, 3000);
  await as(a, "select public.remove_member($1, $2)", [g, sam]);
  const before = await books();
  await nightly();
  check("H1: a removed stand-in's share and payment stay (every expense still adds up)", (await lopsided()).length === 0, await lopsided());
  check("H1: balances are the same after the nightly run", unchanged(before, await books()).length === 0);
  const unused = await standin(g, a, "Typo");
  await as(a, "select public.remove_member($1, $2)", [g, unused]);
  await nightly();
  check("H1: a removed stand-in nobody logged anything for is still cleaned up", !(await exists("auth.users", unused)));
});

await story("H1 name-only person who settled and left", async () => {
  const [a, b, c] = [await real("Ann"), await real("Ben"), await nameOnly("Cal")];
  const g = await group(a, b, c);
  await save(a, g, a, { [a]: 2000, [b]: 2000, [c]: 2000 });
  await save(c, g, c, { [a]: 3000, [b]: 3000, [c]: 3000 });
  await pay(b, g, b, c, 4000);
  await as(c, "select public.leave_group($1)", [g]);
  const before = await books();
  await nightly();
  check("H1: a name-only person who left keeps their expense and payment in the group", unchanged(before, await books()).length === 0 && (await exists("auth.users", c)));
});

await story("H1 group creator who left", async () => {
  const [c, a] = [await nameOnly("Cleo"), await real("Ann")];
  const g = await group(c, a);
  await as(c, "select public.leave_group($1)", [g]);
  await nightly();
  check("H1: a group stays when the name-only person who made it has left", await exists("public.groups", g));
});

await story("H1 only a comment", async () => {
  const [a, c] = [await real("Ann"), await nameOnly("Cory")];
  const g = await group(a, c);
  const e = await save(a, g, a, { [a]: 500 });
  await as(c, "insert into public.expense_comments (expense_id, group_id, body) values ($1, $2, 'Hi')", [e, g]);
  await as(c, "select public.leave_group($1)", [g]);
  await nightly();
  check("H1: someone whose only trace is a comment is kept", await exists("auth.users", c));
});

await story("H1 what is still removed", async () => {
  const [idle, fresh, idleDemo, youngDemo] = [await nameOnly("Idle", 31), await nameOnly("New", 29), await demo("Idle", 31), await demo("Young", 29)];
  await nightly();
  check("H1: a name-only account with no history in no group goes after 30 days, not before", !(await exists("auth.users", idle)) && (await exists("auth.users", fresh)));
  check("H1: demo accounts keep their 30 days", !(await exists("auth.users", idleDemo)) && (await exists("auth.users", youngDemo)));
});

await story("H1 demo-only group", async () => {
  const [alex, sam] = [await demo("Alex", 5), await demo("friend-sam", 5)];
  const g = await group(alex, sam);
  const riley = await standin(g, alex, "Riley");
  const typo = await standin(g, alex, "Typo");
  await as(alex, "select public.remove_member($1, $2)", [g, typo]);
  await nightly(); // Typo goes now; the group's history still mentions them, which must not keep it forever
  check("H1: a young demo group stays", (await exists("public.groups", g)) && !(await exists("auth.users", typo)));
  await admin("update auth.users set created_at = now() - interval '31 days' where id = any($1)", [[alex, sam]]);
  await nightly();
  check("H1: a demo-only group and its people (stand-in included) are cleaned up after 30 days",
    !(await exists("public.groups", g)) && !(await exists("auth.users", alex)) && !(await exists("auth.users", sam)) && !(await exists("auth.users", riley)));
});

await story("H1 demo-only group with a full history", async () => {
  const [alex, sam] = [await demo("Alex"), await demo("friend-sam")];
  const g = await group(alex, sam);
  const riley = await standin(g, alex, "Riley");
  const e = await save(alex, g, alex, { [alex]: 100, [sam]: 100, [riley]: 100 }, { repeat: "monthly", date: day(70) });
  await as(sam, "select public.materialize_recurring($1)", [g]);
  await pay(sam, g, sam, alex, 100);
  await as(sam, "insert into public.expense_comments (expense_id, group_id, body) values ($1, $2, 'Hi')", [e, g]);
  await nightly();
  check("H1: a demo group with expenses, payments and comments is cleaned up too", !(await exists("public.groups", g)) && !(await exists("auth.users", riley)));
});

await story("H1 demo account in a real group", async () => {
  const [ann, alex, sam] = [await real("Ann"), await demo("Alex"), await demo("friend-sam")];
  const g = await group(ann, alex);
  await save(alex, g, alex, { [ann]: 3000, [alex]: 3000 });
  const sandbox = await group(alex, sam); // the same demo's own sample group: all or nothing
  await save(sam, sandbox, sam, { [alex]: 500, [sam]: 500 });
  const before = await books();
  await nightly();
  const after = await books();
  check("H1: a demo account that joined a real group is kept, balances unchanged", (await exists("auth.users", alex)) && unchanged(before, after).length === 0 && after[g]);
  check("H1: its sample group is kept whole as well (no half-deleted books)", Boolean(after[sandbox]) && (await exists("auth.users", sam)));
});

await story("H1 real person who left a demo group", async () => {
  for (const trace of ["shares", "payments", "membership"]) {
    const [alex, ann] = [await demo("Alex"), await real("Ann")];
    const g = await group(alex, ann);
    if (trace === "shares") {
      await save(alex, g, alex, { [alex]: 500, [ann]: 500 });
      await save(ann, g, ann, { [alex]: 500, [ann]: 500 });
    }
    if (trace === "payments") { await pay(ann, g, ann, alex, 700); await pay(ann, g, alex, ann, 700); }
    await as(ann, "select public.leave_group($1)", [g]);
    const before = await books();
    await nightly();
    check(`H1: a real person who left a demo group still protects it (only in its ${trace})`, (await exists("public.groups", g)) && (await exists("auth.users", alex)) && unchanged(before, await books()).length === 0);
  }
});

await story("H1 age limits inside one group", async () => {
  const [old, young] = [await demo("Old", 40), await demo("Young", 5)];
  const g = await group(old, young);
  await nightly();
  check("H1: a demo group waits until everyone in it is past 30 days", (await exists("public.groups", g)) && (await exists("auth.users", old)));
});

await story("H1 test accounts", async () => {
  const [t1, t2, t3] = [await person("Tess", { email: `claude-e2e-t-${n}@example.com`, age: 2 }), await nameOnly("E2E Bo", 2), await real("Rae")];
  const g = await group(t1, t2), g2 = await group(t2, t3);
  await nightly();
  check("H1: test accounts linked to a real person are kept, with both groups", (await exists("public.groups", g)) && (await exists("public.groups", g2)) && (await exists("auth.users", t1)));
  const t4 = await person("Tom", { email: `claude-e2e-u-${n}@example.com`, age: 2 });
  const g3 = await group(t4);
  await save(t4, g3, t4, { [t4]: 100 });
  await nightly();
  check("H1: test accounts on their own go after a day", !(await exists("auth.users", t4)) && !(await exists("public.groups", g3)));
});

await story("H1 unclear history", async () => {
  const alex = await demo("Alex");
  const g = await group(alex);
  await admin("insert into public.activity (group_id, actor_id, kind, details) values ($1, null, 'member_joined', $2)", [g, { user_id: "00000000-0000-4000-9999-000000000001" }]);
  await nightly();
  check("H1: a group with someone unknown in its history is kept", (await exists("public.groups", g)) && (await exists("auth.users", alex)));
});

await story("H1 preview query", async () => {
  const ids = [await demo("Pia"), await demo("Pam"), await nameOnly("Pat", 50)];
  await group(ids[0], ids[1]);
  const before = { accounts: await one("select count(*)::int from auth.users"), groups: await one("select count(*)::int from public.groups") };
  const said = (await db.exec(readFileSync(here("supabase/cleanup_preview.sql"), "utf8"))).at(-1).rows[0];
  await nightly();
  const after = { accounts: await one("select count(*)::int from auth.users"), groups: await one("select count(*)::int from public.groups") };
  check("H1: the read-only preview counts exactly what the next run removes",
    said.accounts_to_remove === before.accounts - after.accounts && said.groups_to_remove === before.groups - after.groups && said.accounts_to_remove >= 3, { said, before, after });
});

await story("H1 the nightly job", async () => {
  const jobs = () => admin("select jobname, schedule, command, active from cron.job where jobname = 'cleanup-demo-accounts'");
  const cleanup = files.find((f) => f.endsWith("20261222100000_review_fixes.sql")) ?? files.at(-1); // the one with the job
  const want = [{ jobname: "cleanup-demo-accounts", schedule: "0 4 * * *", command: "select public.cleanup_old_demo_accounts()", active: true }];
  await apply(db, cleanup);
  check("job: still there once when it already existed", JSON.stringify(await jobs()) === JSON.stringify(want), await jobs());
  await admin("select cron.unschedule('cleanup-demo-accounts')");
  check("job: gone after Brian switches it off by hand", (await jobs()).length === 0);
  await apply(db, cleanup);
  check("job: back on after the migration, same name and time", JSON.stringify(await jobs()) === JSON.stringify(want), await jobs());
  for (const f of files.slice(files.lastIndexOf(cleanup) + 1)) await apply(db, f); // the later migrations again, as it would be for real
  const a = await real("Ann");
  for (const fn of ["cleanup_old_demo_accounts()", "cleanup_plan()"])
    check(`job: signed-in people can't run ${fn}`, /permission denied/.test(await fails(as(a, `select * from public.${fn}`))));
});

// ---------------------------------------------------------------- H3: recurring copies are never charged twice

const copies = async (id) => (await admin("select expense_date::text d from public.expenses where recurring_source_id = $1 order by 1", [id])).map((r) => r.d);
const fill = (who, g) => as(who, "select public.materialize_recurring($1)", [g]);

await story("H3", async () => {
  const [a, b] = [await real("Ann"), await real("Ben")];
  const g = await group(a, b);
  const shares = { [a]: 120000, [b]: 120000 };
  const rent = (o) => save(a, g, a, shares, { description: "Rent", date: day(70), repeat: "monthly", ...o });
  const id = await rent({});
  await fill(b, g);
  const first = await copies(id);
  check("H3: a monthly bill from 70 days ago gets its 2 copies", first.length === 2, first);
  await rent({ id, repeat: "none" });
  await rent({ id });
  await fill(b, g);
  check("H3: stop, then repeat again: still 2 copies", (await copies(id)).length === 2, await copies(id));
  await rent({ id, date: day(69) });
  await fill(b, g);
  check("H3: a one-day date change adds no second set", (await copies(id)).length === 2, await copies(id));
  await rent({ id, date: day(69), repeat: "biweekly" });
  await fill(b, g);
  check("H3: monthly to every 2 weeks doesn't fill in the past again", (await copies(id)).length === 2, await copies(id));
  // The next copy still comes: look at the counter's next date.
  const next = await one("select (repeat_anchor + interval '2 weeks' * (repeat_count + 1))::date > current_date and (repeat_anchor + interval '2 weeks' * repeat_count)::date <= current_date from public.expenses where id = $1", [id]);
  check("H3: it goes on from today (the next date is the first one after today)", next === true);

  const other = await save(a, g, a, shares, { description: "Internet", date: day(70), repeat: "monthly" });
  await fill(b, g);
  await admin("delete from public.expenses where recurring_source_id = $1", [other]);
  await as(a, "update public.expenses set repeat_interval = 'none', repeat_anchor = null where id = $1", [other]);
  await save(a, g, a, shares, { id: other, description: "Internet", date: day(70), repeat: "monthly" });
  await fill(b, g);
  check("H3: copies someone deleted don't come back after stop and repeat", (await copies(other)).length === 0, await copies(other));

  const late = await save(a, g, a, shares, { description: "Gym", date: day(40) });
  await save(a, g, a, shares, { id: late, description: "Gym", date: day(40), repeat: "monthly" });
  await fill(b, g);
  check("H3: an expense that never repeated still fills in from its own date", (await copies(late)).length === 1, await copies(late));
});

// ---------------------------------------------------------------- H4: nobody is charged after leaving

await story("H4 someone in the split leaves", async () => {
  const [a, b, c] = [await real("Ann"), await real("Ben"), await real("Cal")];
  const g = await group(a, b, c);
  const id = await save(a, g, a, { [a]: 400, [b]: 400, [c]: 400 }, { description: "Rent", date: day(20), repeat: "monthly" });
  const other = await save(a, g, a, { [a]: 400, [b]: 400 }, { description: "Internet", date: day(20), repeat: "monthly" });
  await pay(c, g, c, a, 400);
  const was = await one("select updated_at::text from public.expenses where id = $1", [id]);
  await as(c, "select public.leave_group($1)", [g]);
  check("H4: a repeating bill stops when someone in it leaves", (await one("select repeat_interval from public.expenses where id = $1", [id])) === "none");
  check("H4: other repeating bills go on", (await one("select repeat_interval from public.expenses where id = $1", [other])) === "monthly");
  check("H4: an edit form opened before that sees a newer version", (await one("select updated_at::text from public.expenses where id = $1", [id])) !== was);
  const log = (await admin("select kind, actor_id, details from public.activity where group_id = $1 and details ->> 'left_user' is not null", [g]));
  check("H4: the activity list says which bill stopped, and for whom", log.length === 1 && log[0].kind === "expense_updated" && log[0].details.description === "Rent" && log[0].details.left_user === c, log);
});

await story("H4 a member is removed", async () => {
  const [a, b, c] = [await real("Ann"), await real("Ben"), await real("Cal")];
  const g = await group(a, b, c);
  const id = await save(c, g, c, { [a]: 400, [b]: 400 }, { description: "Rent", date: day(20), repeat: "monthly" });
  await pay(a, g, a, c, 400); await pay(b, g, b, c, 400);
  await as(a, "select public.remove_member($1, $2)", [g, c]);
  check("H4: a repeating bill stops when its payer is removed", (await one("select repeat_interval from public.expenses where id = $1", [id])) === "none");
});

await story("H4 left before the fix", async () => {
  const [a, b, c] = [await real("Ann"), await real("Ben"), await real("Cal")];
  const g = await group(a, b, c);
  const id = await save(c, g, c, { [a]: 400, [b]: 400, [c]: 400 }, { description: "Rent", date: day(70), repeat: "monthly" });
  const fine = await save(a, g, a, { [a]: 400, [b]: 400 }, { description: "Internet", date: day(70), repeat: "monthly" });
  await admin("delete from public.group_members where group_id = $1 and user_id = $2", [g, c]); // as it was left by the old version
  await fill(a, g);
  check("H4: no copy is made for someone who already left", (await copies(id)).length === 0, await copies(id));
  check("H4: the other bills still get their copies", (await copies(fine)).length === 2);
  const d = await real("Dan");
  check("H4: an outsider can't stop it", (await as(d, "select public.stop_repeating($1) ok", [id]))[0].ok === false);
  check("H4: Stop repeating works although the payer left", (await as(b, "select public.stop_repeating($1) ok", [id]))[0].ok === true
    && (await one("select repeat_interval from public.expenses where id = $1", [id])) === "none");
  const names = await as(a, "select * from public.former_members($1)", [g]);
  check("H2: members can see the name of someone who left (for the message)", names.length === 1 && names[0].id === c && names[0].name === "Cal", names);
  check("H2: outsiders can't", (await as(d, "select * from public.former_members($1)", [g])).length === 0);
});

// ---------------------------------------------------------------- H5: the same expense sent twice

const send = (by, gid, clientId, cents = 3000, extra = "") => as(by,
  `select public.save_expense(p_expense_id => null, p_group_id => $1, p_description => 'Taxi', p_amount_cents => $2, p_currency => 'USD', p_paid_by => $3,
     p_category => 'general', p_notes => null, p_expense_date => current_date, p_split_type => 'equal', p_splits => $4, p_client_id => $5 ${extra}) id`,
  [gid, cents, by, JSON.stringify([{ user_id: by, share_cents: cents }]), clientId]).then((r) => r[0].id);

await story("H5", async () => {
  const [a, b] = [await real("Ann"), await real("Ben")];
  const g = await group(a, b);
  const key = "11111111-1111-4111-8111-111111111111";
  const first = await send(a, g, key), again = await send(a, g, key);
  check("H5: the same expense sent twice is stored once", first === again && (await one("select count(*)::int from public.expenses where group_id = $1", [g])) === 1);
  check("H5: its shares aren't doubled", (await one("select sum(share_cents)::int from public.expense_splits where expense_id = $1", [first])) === 3000);
  check("H5: another expense is its own", (await send(a, g, "22222222-2222-4222-8222-222222222222")) !== first);
  check("H5: the id can't be changed afterwards", /permission denied/.test(await fails(as(a, "update public.expenses set client_id = null where id = $1", [first]))));
});

await story("H9 at the database", async () => {
  const [a, b] = [await real("Ann"), await real("Ben")];
  const g = await group(a, b);
  const id = await save(a, g, a, { [a]: 2500, [b]: 2500 });
  const base = await one("select updated_at::text from public.expenses where id = $1", [id]);
  const edit = (by, cents, basis) => as(by,
    `select public.save_expense(p_expense_id => $1, p_group_id => $2, p_description => 'Dinner', p_amount_cents => $3, p_currency => 'USD', p_paid_by => $4,
       p_category => 'general', p_notes => null, p_expense_date => current_date, p_split_type => 'equal', p_splits => $5, p_base => $6)`,
    [id, g, cents, a, JSON.stringify([{ user_id: a, share_cents: cents }]), basis]);
  await edit(b, 8000, base);
  let code = ""; try { await edit(a, 5000, base); } catch (e) { code = e.code; }
  check("H9: a save based on an older version is refused", code === "ST409", code);
  check("H9: and the other person's amount and shares stay", (await one("select amount_cents from public.expenses where id = $1", [id])) === 8000
    && (await one("select sum(share_cents)::int from public.expense_splits where expense_id = $1", [id])) === 8000);
});

// ---------------------------------------------------------------- M4: "That's me" on a shared expense

await story("M4", async () => {
  const [a, b] = [await real("Ann"), await real("Ben")];
  const g = await group(a, b);
  const sam = await standin(g, a, "Sam");
  const both = await save(a, g, a, { [a]: 3000, [b]: 3000, [sam]: 3000 });
  const pct = await save(a, g, a, { [b]: 5000, [sam]: 5000 }, { type: "percent", details: { values: { [b]: "50", [sam]: "50" } } });
  const alone = await save(a, g, a, { [a]: 3000, [sam]: 3000 });
  await as(b, "select public.claim_standin($1)", [sam]);
  const of = async (id) => (await admin("select e.split_type t, e.split_details d, (select jsonb_object_agg(user_id, share_cents) from public.expense_splits where expense_id = e.id) s from public.expenses e where id = $1", [id]))[0];
  const x = await of(both), y = await of(pct), z = await of(alone);
  check("M4: when both were on an expense it becomes By amount, 6000 and 3000", x.t === "exact" && x.s[b] === 6000 && x.s[a] === 3000, x);
  check("M4: the same for By %, with the old percentages gone", y.t === "exact" && y.d === null && y.s[b] === 10000, y);
  check("M4: an expense with only the stand-in stays as it was", z.t === "equal" && z.s[b] === 3000, z);
});

// ---------------------------------------------------------------- 2026-12-25: hand over what someone who left is on

await story("hand over", async () => {
  const [a, b, c, d] = [await real("Ann"), await real("Ben"), await real("Cal"), await real("Dan")];
  const g = await group(a, b, c), g2 = await group(c, a);
  const shared = await save(a, g, a, { [a]: 3000, [b]: 3000, [c]: 3000 });
  const alone = await save(c, g, c, { [a]: 1000, [c]: 1000 }, { type: "percent", details: { values: { [a]: "50", [c]: "50" } } });
  const elsewhere = await save(c, g2, c, { [a]: 500, [c]: 500 });
  await as(c, "insert into public.expense_comments (expense_id, group_id, body) values ($1, $2, 'Thanks')", [shared, g]);
  check("hand over: nobody left yet, so nobody is listed", (await as(a, "select * from public.people_who_left($1)", [g])).length === 0);
  check("hand over: refused while they are in the group", /in the group again/.test(await fails(as(a, "select public.hand_over($1, $2, $3)", [g, c, b]))));
  await pay(c, g, c, a, 2000);
  await as(c, "select public.leave_group($1)", [g]);
  const [who, ...more] = await as(b, "select * from public.people_who_left($1)", [g]);
  check("hand over: listed with their name, counts and when they left", !more.length && who.id === c && who.name === "Cal" && who.expenses === 2 && who.payments === 1 && who.settled && who.left_at, who);
  check("hand over: outsiders see nobody and can't do it", (await as(d, "select * from public.people_who_left($1)", [g])).length === 0
    && /not a member/.test(await fails(as(d, "select public.hand_over($1, $2, $3)", [g, c, b])))
    && /not a member/.test(await fails(as(c, "select public.hand_over($1, $2, $3)", [g, c, b]))));
  check("hand over: only to someone in the group", /in the group/.test(await fails(as(a, "select public.hand_over($1, $2, $3)", [g, c, d]))));
  const totals = async () => (await admin(`select m.user_id u, (select coalesce(sum(v), 0)::int from (
      select amount_cents v from public.expenses where group_id = $1 and paid_by = m.user_id
      union all select -share_cents from public.expense_splits where group_id = $1 and user_id = m.user_id
      union all select amount_cents from public.payments where group_id = $1 and from_user = m.user_id
      union all select -amount_cents from public.payments where group_id = $1 and to_user = m.user_id) x) t
    from public.group_members m where m.group_id = $1 order by 1`, [g]));
  const before = await totals(), was = await one("select updated_at::text from public.expenses where id = $1", [shared]);
  await as(a, "select public.hand_over($1, $2, $3)", [g, c, b]);
  check("hand over: nobody's balance changes", JSON.stringify(await totals()) === JSON.stringify(before), [before, await totals()]);
  const of = async (id) => (await admin("select e.paid_by p, e.split_type t, e.split_details d, (select jsonb_object_agg(user_id, share_cents) from public.expense_splits where expense_id = e.id) s from public.expenses e where id = $1", [id]))[0];
  const x = await of(shared), y = await of(alone), z = await of(elsewhere);
  check("hand over: both on it: one share, By amount", x.t === "exact" && x.s[b] === 6000 && x.s[a] === 3000 && !(c in x.s), x);
  check("hand over: only the one who left: payer, share and percentages move", y.p === b && y.t === "percent" && y.d.values[b] === "50" && y.s[b] === 1000, y);
  check("hand over: their other groups stay as they are", z.p === c && z.s[c] === 500, z);
  check("hand over: the payment is from the new person", (await one("select count(*)::int from public.payments where group_id = $1 and from_user = $2 and to_user = $3", [g, b, a])) === 1);
  check("hand over: an edit form opened before sees a newer version", (await one("select updated_at::text from public.expenses where id = $1", [shared])) !== was);
  check("hand over: the comment stays theirs, and they keep their name", (await one("select user_id from public.expense_comments where group_id = $1", [g])) === c
    && (await as(a, "select * from public.people_who_left($1)", [g])).some((p) => p.id === c && p.name === "Cal" && p.expenses === 0 && p.payments === 0));
  check("hand over: one line in the activity list", (await one("select count(*)::int from public.activity where group_id = $1 and kind = 'handed_over'", [g])) === 1
    && (await one("select count(*)::int from public.activity where group_id = $1 and kind = 'expense_updated'", [g])) === 0);
  check("hand over: a second time says so", /already handed over/.test(await fails(as(a, "select public.hand_over($1, $2, $3)", [g, c, b]))));
  await as(a, "delete from public.expenses where id = $1", [alone]);
  check("hand over: then it can be deleted", (await one("select count(*)::int from public.expenses where id = $1", [alone])) === 0);
});

await story("hand over to the other side of a payment", async () => {
  const [a, b, c] = [await real("Ann"), await real("Ben"), await real("Cal")];
  const g = await group(a, b, c);
  await save(a, g, a, { [a]: 100, [c]: 100 });
  await pay(c, g, c, a, 100);
  await as(c, "select public.leave_group($1)", [g]);
  await as(b, "select public.hand_over($1, $2, $3)", [g, c, a]);
  check("hand over: a payment between the two is gone, and the balance is still zero", (await one("select count(*)::int from public.payments where group_id = $1", [g])) === 0
    && (await one("select public.is_settled_in_group($1, $2)", [g, a])) === true);
});

await story("hand over, not settled (old data)", async () => {
  const [a, b, c] = [await real("Ann"), await real("Ben"), await real("Cal")];
  const g = await group(a, b, c);
  await save(a, g, a, { [a]: 100, [c]: 100 });
  await admin("delete from public.group_members where group_id = $1 and user_id = $2", [g, c]);
  check("hand over: a debt can't be given to someone else", /only you/.test(await fails(as(a, "select public.hand_over($1, $2, $3)", [g, c, b]))));
  await as(b, "select public.hand_over($1, $2, $3)", [g, c, b]);
  check("hand over: but you can take it yourself", (await one("select user_id from public.expense_splits where group_id = $1 and user_id <> $2", [g, a])) === b);
});

// ---------------------------------------------------------------- 2026-12-22: longer invite codes, repeats in the creator's time zone

await story("codes", async () => {
  const [a, b, c] = [await real("Ann"), await real("Ben"), await real("Cy")];
  const g = await group(a, b);
  const code = () => one("select join_code from public.groups where id = $1", [g]);
  check("codes: a new group gets 10 characters, no 0/O/1/I", /^[A-HJ-NP-Z2-9]{10}$/.test(await code()), await code());
  await admin("update public.groups set join_code = 'OLD123' where id = $1", [g]);
  await as(c, "select public.join_group($1)", [" old123 "]);
  check("codes: an older 6-character code still lets people in", (await one("select count(*)::int from public.group_members where group_id = $1", [g])) === 3);
  check("codes: other lengths are refused", /groups_join_code_check/.test(await fails(admin("update public.groups set join_code = 'ABCDEFG' where id = $1", [g]))));
  const many = (await admin("select public.new_join_code() c from generate_series(1, 300)")).map((r) => r.c);
  check("codes: 300 in a row are all different and use every letter and digit", new Set(many).size === 300 && new Set(many.join("")).size === 32, new Set(many.join("")).size);
});

await story("time zone", async () => {
  const [a, b, x] = [await real("Ann"), await real("Ben"), await real("Xi")];
  const g = await group(a, b);
  const set = async (who, tz) => Object.values((await as(who, "select public.set_group_time_zone($1, $2)", [g, tz]))[0])[0];
  const zone = () => one("select time_zone from public.groups where id = $1", [g]);
  const today = () => one("select public.group_today($1)::text", [g]);
  check("time zone: UTC until the creator has opened the group", (await zone()) === null && (await today()) === (await one("select (now() at time zone 'UTC')::date::text")));
  check("time zone: another member, a stranger and a made-up name change nothing", !(await set(b, "Asia/Shanghai")) && !(await set(x, "Asia/Shanghai")) && !(await set(a, "Mars/Base")) && (await zone()) === null);
  // Pago Pago is 25 hours behind Kiritimati, so their dates always differ.
  const early = await one("select (now() at time zone 'Pacific/Kiritimati')::date::text");
  const id = await save(a, g, a, { [a]: 500, [b]: 500 }, { description: "Bus", repeat: "weekly", date: await one("select (($1)::date - 7)::text", [early]) });
  check("time zone: the creator's is saved", (await set(a, "Pacific/Pago_Pago")) && (await zone()) === "Pacific/Pago_Pago");
  await fill(b, g);
  check("time zone: not added while it is still yesterday for the creator, whoever opens the group", (await copies(id)).length === 0, await copies(id));
  await set(a, "Pacific/Kiritimati");
  await fill(b, g); await fill(a, g);
  check("time zone: added once, on the day it starts for the creator", JSON.stringify(await copies(id)) === JSON.stringify([early]), await copies(id));
  await set(a, "Pacific/Pago_Pago"); await fill(a, g);
  check("time zone: flying back does not add it again", (await copies(id)).length === 1, await copies(id));
  check("time zone: no line in the group's activity", (await one("select count(*)::int from public.activity where group_id = $1 and kind like 'group%'", [g])) === 0);
});

// ---------------------------------------------------------------- M9: a removed person's old link

await story("M9", async () => {
  const [a, b] = [await real("Ann"), await real("Ben")];
  const g = await group(a, b);
  const code = () => one("select join_code from public.groups where id = $1", [g]);
  const old = await code();
  await as(a, "select public.remove_member($1, $2)", [g, b]);
  check("M9: the old invite code stops working when someone is removed", /No group found/.test(await fails(as(b, "select public.join_group($1)", [old]))) && (await code()) !== old);
  const sam = await standin(g, a, "Sam");
  const kept = await code();
  await as(a, "select public.remove_member($1, $2)", [g, sam]);
  check("M9: removing a name nobody joined with keeps the link others may be about to use", (await code()) === kept);
});

// ---------------------------------------------------------------- H2: editing an expense with someone who left

await story("H2 at the database", async () => {
  const [a, b, c] = [await real("Ann"), await real("Ben"), await real("Cal")];
  const g = await group(a, b, c);
  const shared = await save(a, g, a, { [a]: 1000, [b]: 1000, [c]: 1000 });
  const paid = await save(c, g, c, { [c]: 1000 });
  await pay(c, g, c, a, 1000);
  await as(c, "select public.leave_group($1)", [g]);
  const before = await books();
  // The app changes only these four columns when the money stays the same.
  const retitle = async (id) => { try { return (await as(b, "update public.expenses set description = 'Dinner out', category = 'food', notes = 'x', expense_date = $2 where id = $1 returning id", [id, day(1)])).length; } catch { return 0; } };
  check("H2: a title, category, date or note still saves when someone with a share left", (await retitle(shared)) === 1);
  check("H2: and the shares, the payer and every balance stay", unchanged(before, await books()).length === 0 && (await lopsided()).length === 0);
  check("H2: when the payer left the database refuses, so the app says why", (await retitle(paid)) === 0);
});

// ---------------------------------------------------------------- What the bugs left in old data: counted, never changed

await story("past_data_check.sql", async () => {
  const sql = readFileSync(here("supabase/past_data_check.sql"), "utf8");
  // Inside a read-only transaction: Postgres itself refuses if the file would write anything.
  const look = async () => {
    await db.exec("reset role; begin read only;");
    try { return Object.fromEntries((await rows(sql)).map((r) => [r.nr, r.how_many])); } finally { await db.exec("rollback;"); }
  };
  const [a, b, c] = [await real("Ann"), await real("Ben"), await real("Cal")];
  const g = await group(a, b, c);
  // An ordinary group: nothing to report.
  const zero = await look();
  await save(a, g, a, { [a]: 334, [b]: 333, [c]: 333 });
  await save(a, g, a, { [a]: 667, [b]: 333 }, { type: "shares", description: "Lunch", details: { values: { [a]: "2", [b]: "1" } } });
  await save(a, g, a, { [a]: 3333, [b]: 6667 }, { type: "percent", details: { values: { [a]: "33.33", [b]: "66.67" } } });
  await save(a, g, a, { [a]: 100, [b]: 900 }, { type: "exact", description: "Taxi" });
  await save(a, g, a, { [a]: 500, [b]: 500 }, { description: "Internet", date: day(70), repeat: "monthly" });
  await fill(a, g);
  await pay(b, g, b, a, 500); await pay(b, g, b, a, 700);
  const usual = await look();
  check("past data: an ordinary group gives no hits", JSON.stringify(usual) === JSON.stringify(zero), [zero, usual]);

  // The same rows the old bugs left behind.
  const rent = await save(a, g, a, { [a]: 400, [c]: 400 }, { description: "Rent", date: day(70), repeat: "monthly" });
  await fill(a, g);
  const copy = (source, date, later) => admin(`with n as (insert into public.expenses (group_id, description, amount_cents, paid_by, created_by, expense_date, recurring_source_id, created_at)
      select group_id, description, amount_cents, paid_by, created_by, $2, id, now() + $3::interval from public.expenses where id = $1 returning id, group_id)
    insert into public.expense_splits (expense_id, group_id, user_id, share_cents) select n.id, n.group_id, s.user_id, s.share_cents from n, public.expense_splits s where s.expense_id = $1`, [source, date, later]);
  await admin("update public.expenses set created_at = now() - interval '1 day' where recurring_source_id = $1", [rent]);
  await copy(rent, day(50), "-1 hour");
  let now = await look();
  check("past data 1: a copy filled in again", now[1] - usual[1] === 1, now);
  await as(b, "select public.save_expense(p_expense_id => null, p_group_id => $1, p_description => 'x', p_amount_cents => 100, p_currency => 'USD', p_paid_by => $2, p_category => 'general', p_notes => null, p_expense_date => current_date, p_split_type => 'equal', p_splits => $3)", [g, b, JSON.stringify([{ user_id: b, share_cents: 100 }])]);
  await admin("delete from public.group_members where group_id = $1 and user_id = $2", [g, c]);
  await copy(rent, day(0), "1 minute");
  now = await look();
  check("past data 2, 3, 4: charged after leaving, still repeating, not at zero", now[2] - usual[2] === 1 && now[3] - usual[3] === 1 && now[4] - usual[4] === 1, now);
  const x = await save(a, g, a, { [a]: 500, [b]: 500 }, { description: "Boat" });
  await admin("delete from public.expense_splits where expense_id = $1 and user_id = $2", [x, b]);
  const y = await save(a, g, a, { [a]: 500, [b]: 500 }, { description: "Bus" });
  await admin("delete from public.expenses where id = $1", [y]); // the nightly job has no signed-in person
  const z = await save(a, g, a, { [a]: 3000, [b]: 6000 }, { description: "Merged" });
  await save(a, g, a, { [a]: 3000, [b]: 6000 }, { description: "Items", type: "itemized", details: { items: [{ name: "Pizza", price_cents: 9000, user_ids: [a, b, b] }], tax_cents: 0, tip_cents: 0 } });
  await save(a, g, a, { [a]: 100, [b]: 900 }, { type: "exact", description: "Taxi" });
  await pay(b, g, b, a, 500);
  await save(a, g, a, { [a]: 100 }, { description: "Old", date: "1926-12-20" });
  const books1 = await books();
  now = await look();
  check("past data 5: shares that don't add up", now[5] - usual[5] === 1, now);
  check("past data 6: a deletion with nobody behind it", now[6] - usual[6] === 1, now);
  check("past data 7: shares merged by \"That's me\"", now[7] - usual[7] === 2, [now, z]);
  check("past data 8, 9: the same expense and the same payment twice", now[8] - usual[8] === 1 && now[9] - usual[9] === 1, now);
  check("past data 10: a date in 1926", now[10] - usual[10] === 1, now);
  check("past data: looking changes nothing", JSON.stringify(books1) === JSON.stringify(await books()));
});

console.log(`SUMMARY  ${passed + failed} checks, ${passed} passed, ${failed} failed`);
await db.close();
process.exit(failed ? 1 : 0);
