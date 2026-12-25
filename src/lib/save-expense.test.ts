import assert from "node:assert/strict";
import { test } from "node:test";
import { cantDeleteMessage } from "./expense-input.ts";
import { isTemporary, saveExpenseCore, whoLeft, type Db } from "./save-expense.ts";

const [A, B, C, G, E] = ["a", "b", "c", "1", "e"].map((x) => `00000000-0000-4000-8000-${x.padStart(12, "0")}`);
const BASE = "2026-12-20T10:00:00.123456+00:00", NEWER = "2026-12-20T11:00:00.5+00:00";
type Row = Record<string, unknown>;
type Fake = { members: string[]; expense: Row | null; user: string | null; fail?: { table: string; code: string }; oldDb?: boolean; handOver?: boolean; raced?: boolean; calls: { fn: string; args: Row }[]; updates: { patch: Row; eq: Row }[]; former?: { id: string; name: string }[] };
// Just enough of supabase-js for saveExpenseCore: chained selects, one update, and rpc.
function fake(o: Partial<Fake> = {}): Fake & { db: Db } {
  const f: Fake = { members: [A, B], user: A, calls: [], updates: [], expense: row(), ...o };
  const query = (table: string) => {
    const eq: Row = {};
    let patch: Row | null = null;
    const done = () => {
      if (f.fail?.table === table) return { data: null, error: { code: f.fail.code, message: "nope" } };
      if (patch) {
        f.updates.push({ patch, eq: { ...eq } });
        const hit = f.expense && (eq.updated_at === undefined || eq.updated_at === f.expense.updated_at) && !f.raced;
        return { data: hit ? [{ id: E }] : [], error: null };
      }
      if (table === "group_members") return { data: f.members.map((user_id) => ({ user_id })), error: null };
      return { data: f.expense, error: null };
    };
    const q: Row = {};
    for (const m of ["select", "order", "limit"]) q[m] = () => q;
    q.eq = (k: string, v: unknown) => { eq[k] = v; return q; };
    q.update = (p: Row) => { patch = p; return q; };
    q.maybeSingle = async () => done();
    q.then = (ok: (v: unknown) => unknown) => ok(done());
    return q;
  };
  const db = {
    auth: { getClaims: async () => ({ data: f.user ? { claims: { sub: f.user } } : null, error: null }) },
    from: query,
    rpc: async (fn: string, args: Row) => {
      f.calls.push({ fn, args });
      if (f.oldDb && (fn === "former_members" || "p_base" in args || "p_client_id" in args)) return { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
      if (fn === "people_who_left") return f.handOver ? { data: f.former ?? [], error: null } : { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
      if (fn === "former_members") return { data: f.former ?? [], error: null };
      if (f.fail?.table === fn) return { data: null, error: { code: f.fail.code, message: "nope" } };
      if (f.raced) { f.expense = row({ updated_at: NEWER, amount_cents: 8000 }); f.raced = false; return { data: null, error: { code: "ST409", message: "changed" } }; }
      return { data: args.p_expense_id ?? "new-id", error: null };
    },
  } as unknown as Db;
  return Object.assign(f, { db });
}
function row(o: Row = {}): Row {
  return {
    id: E, description: "Dinner", amount_cents: 5000, currency: "USD", paid_by: A, category: "general", notes: null, expense_date: "2026-12-20", split_type: "equal",
    split_details: null, repeat_interval: "none", receipt_path: null, updated_at: BASE,
    expense_splits: [{ user_id: A, share_cents: 2500 }, { user_id: B, share_cents: 2500 }], ...o,
  };
}
const fields = (o: Record<string, string> = {}) => new Map(Object.entries({
  description: "Dinner", amount: "50.00", currency: "USD", paid_by: A, category: "general", notes: "", expense_date: "2026-12-20", split_type: "equal", repeat_interval: "none",
  [`include_${A}`]: "on", [`include_${B}`]: "on", ...o,
}));
const save = (f: Fake & { db: Db }, o: Record<string, string> = {}, opts: { base?: string | null; clientId?: string | null; userId?: string; isNew?: boolean; again?: boolean } = {}) =>
  saveExpenseCore(f.db, { groupId: G, expenseId: opts.isNew ? null : E, base: opts.base === undefined ? BASE : opts.base, clientId: opts.clientId ?? null, userId: opts.userId, again: opts.again }, fields(o), new Date("2026-12-21T12:00:00Z"));
const saves = (f: Fake) => f.calls.filter((c) => c.fn === "save_expense");

// H9
test("an edit based on an older version isn't saved: both versions come back", async () => {
  const f = fake({ expense: row({ updated_at: NEWER, amount_cents: 8000 }) });
  const r = await save(f, { category: "food" });
  assert.ok("conflict" in r);
  assert.equal(r.conflict.amount_cents, 8000);
  assert.equal(r.conflict.updated_at, NEWER);
  assert.equal(saves(f).length, 0);
});
test("'Keep mine' saves on top of the version that was shown, and only that one", async () => {
  const f = fake({ expense: row({ updated_at: NEWER, amount_cents: 8000 }) });
  assert.ok("savedId" in (await save(f, { category: "food" }, { base: NEWER })));
  assert.equal(saves(f)[0].args.p_base, NEWER);
  assert.ok("conflict" in (await save(fake({ expense: row({ updated_at: "2026-12-20T12:00:00+00:00", amount_cents: 9900 }) }), {}, { base: NEWER })));
});
test("someone saving in the same instant is caught by the database", async () => {
  const r = await save(fake({ raced: true }), { category: "food" });
  assert.ok("conflict" in r && r.conflict.amount_cents === 8000);
});
test("an edit without a version is refused, not saved over whatever is there", async () => {
  const f = fake();
  const r = await save(f, {}, { base: null });
  assert.ok("error" in r && /reload/i.test(r.error));
  assert.equal(saves(f).length, 0);
});
test("the same edit sent again after a lost answer counts as saved, not as a clash", async () => {
  const f = fake({ expense: row({ updated_at: NEWER, description: "Dinner out" }) });
  const r = await save(f, { description: "Dinner out" });
  assert.deepEqual(r, { savedId: E });
  assert.equal(saves(f).length, 0);
});

// H6
test("a read that fails, a lost session or someone else signed in means 'later', never 'deleted' or 'refused'", async () => {
  for (const f of [
    fake({ fail: { table: "expenses", code: "57014" } }), fake({ fail: { table: "group_members", code: "" } }), fake({ fail: { table: "save_expense", code: "08006" } }),
    fake({ fail: { table: "expenses", code: "PGRST301" } }), fake({ user: null }),
  ]) assert.ok("later" in (await save(f, { category: "food" })), JSON.stringify(f.fail ?? "signed out"));
  const other = fake({ user: C, members: [], expense: null });
  assert.ok("later" in (await save(other, {}, { userId: A })));
  assert.ok("later" in (await save(fake({ user: B }), {}, { userId: A, isNew: true, base: null })));
});
test("'deleted' only when the read worked and the person is still in the group", async () => {
  assert.ok("gone" in (await save(fake({ expense: null }))));
  const out = await save(fake({ expense: null, members: [] }));
  assert.ok("error" in out && /member/.test(out.error));
});
test("which database errors are worth another try", () => {
  for (const code of ["", "08006", "57014", "53300", "40001", "PGRST000", "PGRST002", "PGRST301"]) assert.equal(isTemporary({ code }), true, code);
  for (const code of ["42501", "23514", "P0001", "PGRST116", "PGRST202", "ST409"]) assert.equal(isTemporary({ code }), false, code);
});

// H5
test("a new expense carries the phone's id; an older database still gets it without", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const f = fake();
  assert.deepEqual(await save(f, {}, { isNew: true, base: null, clientId: id }), { savedId: "new-id" });
  assert.equal(saves(f)[0].args.p_client_id, id);
  const old = fake({ oldDb: true });
  assert.deepEqual(await save(old, {}, { isNew: true, base: null, clientId: id }), { savedId: "new-id" });
  assert.equal(saves(old).length, 2);
  assert.ok(!("p_client_id" in saves(old)[1].args) && !("p_base" in saves(old)[1].args));
  assert.ok("savedId" in (await save(fake({ oldDb: true }), { category: "food" })));
  const odd = fake();
  await save(odd, {}, { isNew: true, base: null, clientId: "not-an-id" });
  assert.equal(saves(odd)[0].args.p_client_id, null);
});

// Second look, 2026-12-23: stored, but the answer was an error, so the amount is corrected and sent with the same id.
test("a correction of a new expense that was stored after all is saved, never dropped", async () => {
  const o = { isNew: true, again: true, base: null, clientId: "11111111-1111-4111-8111-111111111111" };
  const f = fake({ expense: row({ created_at: BASE }) });
  assert.deepEqual(await save(f, { amount: "55.00" }, o), { savedId: E });
  assert.deepEqual([saves(f)[0].args.p_expense_id, saves(f)[0].args.p_amount_cents, saves(f)[0].args.p_base], [E, 5500, BASE]);
  const same = fake({ expense: row({ created_at: BASE }) });
  assert.deepEqual(await save(same, {}, o), { savedId: E });
  assert.equal(saves(same).length, 0);
  const missing = fake({ expense: null });
  assert.deepEqual(await save(missing, {}, o), { savedId: "new-id" });
  assert.equal(saves(missing)[0].args.p_client_id, o.clientId);
  assert.ok("later" in (await save(fake({ fail: { table: "expenses", code: "57014" } }), {}, o)));
});
test("and if someone changed it meanwhile, both versions come back; 'Keep mine' then goes on top", async () => {
  const o = { isNew: true, again: true, base: null, clientId: "11111111-1111-4111-8111-111111111111" };
  const theirs = () => fake({ expense: row({ created_at: BASE, updated_at: NEWER, amount_cents: 8000 }) });
  const f = theirs(), r = await save(f, { amount: "55.00" }, o);
  assert.ok("conflict" in r && r.conflict.amount_cents === 8000 && saves(f).length === 0);
  const g = theirs();
  assert.deepEqual(await save(g, { amount: "55.00" }, { ...o, base: NEWER }), { savedId: E });
  assert.equal(saves(g)[0].args.p_base, NEWER);
});

// H2
const left = (o: Row = {}) => row({ amount_cents: 9000, expense_splits: [A, B, C].map((user_id) => ({ user_id, share_cents: 3000 })), ...o });
test("someone in the split left: a title change is saved without touching payer or shares", async () => {
  const f = fake({ expense: left(), former: [{ id: C, name: "Cal" }] });
  assert.deepEqual(await save(f, { description: "Dinner out", amount: "90.00", notes: "x" }), { savedId: E });
  assert.equal(saves(f).length, 0);
  assert.equal(f.updates.length, 1);
  assert.equal(f.updates[0].eq.updated_at, BASE);
  assert.deepEqual(Object.keys(f.updates[0].patch).sort(), ["category", "description", "expense_date", "notes", "repeat_interval", "updated_at"]);
  assert.equal(f.updates[0].patch.description, "Dinner out");
});
test("someone in the split left: a changed amount, payer or split is refused and names them", async () => {
  for (const o of [{ amount: "80.00" }, { amount: "90.00", paid_by: B }, { amount: "90.00", [`include_${B}`]: "" }]) {
    const f = fake({ expense: left(), former: [{ id: C, name: "Cal" }] });
    const r = await save(f, o as Record<string, string>);
    assert.ok("error" in r && /^Cal left this group/.test(r.error), JSON.stringify(r));
    assert.equal(saves(f).length + f.updates.length, 0);
  }
  const old = await save(fake({ expense: left(), oldDb: true }), { amount: "80.00" });
  assert.ok("error" in old && /^Someone in this expense left/.test(old.error), JSON.stringify(old));
});
test("the payer left: nothing is saved, and the message says who", async () => {
  const f = fake({ expense: left({ paid_by: C }), former: [{ id: C, name: "Cal" }] });
  const r = await save(f, { description: "Dinner out", amount: "90.00", paid_by: A });
  assert.ok("error" in r && /Cal paid for this and left the group/.test(r.error), JSON.stringify(r));
  assert.equal(saves(f).length + f.updates.length, 0);
});
test("an expense with someone who left can't start repeating", async () => {
  const f = fake({ expense: left(), former: [{ id: C, name: "Cal" }] });
  const r = await save(f, { amount: "90.00", repeat_interval: "monthly" });
  assert.ok("error" in r && /repeat/.test(r.error));
  assert.equal(f.updates.length, 0);
});
test("a title change that loses the race shows both versions too", async () => {
  const f = fake({ expense: left(), raced: true });
  assert.ok("conflict" in (await save(f, { description: "x", amount: "90.00" })));
});

// Brian 2026-12-24: deleting an old expense or payment with someone who left would leave a debt nobody can settle
test("who left: named when known, nobody while everyone is here", async () => {
  const db = (f: ReturnType<typeof fake>) => f.db;
  assert.equal(await whoLeft(db(fake({ expense: null })), G, [A, B]), null);
  assert.deepEqual(await whoLeft(db(fake({ expense: null, former: [{ id: C, name: "Cal" }] })), G, [A, C, C]), { names: "Cal", handOver: false });
  assert.deepEqual(await whoLeft(db(fake({ expense: null, handOver: true, former: [{ id: C, name: "Cal" }] })), G, [A, C]), { names: "Cal", handOver: true });
  assert.deepEqual(await whoLeft(db(fake({ expense: null })), G, [C]), { names: undefined, handOver: false });
  assert.match(cantDeleteMessage("expense", "Cal"), /^Cal left the group, so this expense can't be deleted/);
  assert.match(cantDeleteMessage("expense", "Cal"), /If they join again with the group's link, it can\.$/);
  assert.match(cantDeleteMessage("expense", "Cal", true), /nobody can settle\.$/); // the button is under it
  assert.match(cantDeleteMessage("payment", "Cal", true), /Group settings first, then it can\.$/);
  assert.match(cantDeleteMessage("payment"), /^Someone in this payment left the group/);
});
