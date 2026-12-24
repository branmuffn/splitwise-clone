// RMB (Brian, 2026-12-11: "add RMB ... make sure it's fully integrated and working"; then "change CNY to RMB"). The yuan
// is stored as CNY (its ISO code, needed for exchange rates) and people see "RMB" everywhere: pickers, headers, CSV. This walks a whole trip in yuan through the real forms: group, expenses typed the
// usual ways (300元, RMB 88.80, 40 RMB), a dollar expense beside them, the converted view, filter, CSV, a payment,
// profile and settings. Accounts are name-only "E2E ..." ones; the nightly cleanup removes them after a day.
import { Browser, check, failureCount, linkTo, memberIds, run, step } from "./helpers.mjs";

const L = new Browser("Lin"), W = new Browser("Wei");
const lin = `E2E Lin ${run}`, wei = `E2E Wei ${run}`;
let r, g, gid, code, ids = {};

const addExpense = async (who, description, amount, currency, paidBy, split) => {
  const page = await who.get(`${g}/expenses/new`);
  ids = memberIds(page.html);
  const form = who.forms(page.html).find((f) => f.includes('name="description"'));
  const extra = split.type === "equal"
    ? Object.fromEntries(split.include.map((n) => [`include_${ids[n]}`, "on"]))
    : Object.fromEntries(Object.entries(split.values).map(([n, v]) => [`value_${ids[n]}`, v]));
  return who.post(page.url.pathname, form, {
    description, amount, currency, paid_by: ids[paidBy], category: "food", expense_date: "2026-12-11", notes: "",
    split_type: split.type, ...extra,
  });
};
const option = (html, value, label) => new RegExp(`<option[^>]*value="${value}"[^>]*>${label.replace(/[()]/g, "\\$&")}</option>`).test(html);
const selected = (html, value) => new RegExp(`<option[^>]*value="${value}"[^>]*selected|<option[^>]*selected[^>]*value="${value}"`).test(html);

await step("a group in yuan", async () => {
  await L.submit("/start", "name", { name: lin });
  r = await L.get("/");
  check("new group picker says RMB", option(r.html, "CNY", "RMB · Chinese Yuan"), (/<option[^>]*value="CNY"[^>]*>[^<]*/.exec(r.html) ?? [""])[0]);
  r = await L.submit("/", "name", { name: `Beijing ${run}`, currency: "CNY" });
  gid = r.url.pathname.split("/")[2]; g = `/groups/${gid}`;
  code = /tracking-\[0\.3em\][^>]*>([A-Z0-9]{6,12})/.exec(r.html)?.[1];
  check("group created, header says RMB", r.text.includes("· RMB") && !r.text.includes("CNY") && Boolean(code), r.text.slice(0, 300));
  r = await W.submit(`/join/${code}`, "name", { name: wei });
  check("Wei joined", r.url.pathname === g, r.url.href);
});

await step("expense form: RMB in the picker, yuan preselected", async () => {
  r = await L.get(`${g}/expenses/new`);
  check("expense picker says RMB", option(r.html, "CNY", "RMB"));
  check("group's yuan preselected", selected(r.html, "CNY"));
  check("other currencies unchanged", option(r.html, "USD", "USD") && option(r.html, "JPY", "JPY"));
});

await step("yuan expenses typed the usual ways", async () => {
  r = await addExpense(L, "Hotpot", "300元", "CNY", lin, { type: "equal", include: [lin, wei] });
  check("300元 accepted", r.url.pathname === g && r.text.includes("Hotpot") && r.text.includes("CN¥300.00"), r.text.slice(0, 400));
  check("Lin is owed CN¥150.00", /You are owed CN¥150\.00/.test(r.text), r.text.slice(0, 600));
  r = await addExpense(W, "Taxi", "RMB 88.80", "CNY", wei, { type: "equal", include: [lin, wei] });
  check("RMB 88.80 accepted (jiao kept)", r.text.includes("Taxi") && r.text.includes("CN¥88.80"));
  r = await addExpense(L, "Tea", "60", "CNY", lin, { type: "exact", values: { [lin]: "20元", [wei]: "40 RMB" } });
  check("exact split typed 20元 / 40 RMB", r.text.includes("Tea"), r.text.slice(0, 300));
  r = await L.get(g);
  check("Lin is owed CN¥145.60 (150 − 44.40 + 40)", /You are owed CN¥145\.60/.test(r.text), r.text.slice(0, 600));
  check("Wei's view matches", /You owe CN¥145\.60/.test((await W.get(g)).text));
  r = await addExpense(L, "Bad", "12.555元", "CNY", lin, { type: "equal", include: [lin, wei] });
  check("3 decimals refused with a plain message", r.text.includes("Enter a valid amount.") && !r.text.includes("no decimals"), r.text.slice(0, 300));
});

await step("dollars beside yuan, converted view, filter, CSV", async () => {
  r = await addExpense(W, "Visa fee", "30", "USD", wei, { type: "equal", include: [lin, wei] });
  check("USD expense added", r.text.includes("Visa fee"));
  r = await L.get(g);
  check("balances kept per currency", /You are owed CN¥145\.60/.test(r.text) && /You owe \$15\.00/.test(r.text), r.text.slice(0, 600));
  check("'All in RMB' toggle shown", r.text.includes("All in RMB"));
  check("no CNY anywhere on the group page", !r.text.includes("CNY"));
  r = await L.get(`${g}?view=converted`);
  const converted = r.text.includes("converted to RMB at today's rates");
  check("converted view in yuan (today's rate)", converted && /≈\s*CN¥/.test(r.text), r.text.slice(0, 600));
  r = await L.get(`${g}?currency=CNY`);
  check("currency filter: yuan only", r.text.includes("Hotpot") && r.text.includes("Taxi") && !r.text.includes("Visa fee"));
  check("filter picker says RMB", option(r.html, "CNY", "RMB"));
  const csv = await L.request(`${g}/export`);
  const lines = csv.html.replace(/^\uFEFF/, "").trim().split("\r\n");
  const hotpot = lines.find((l) => l.includes("Hotpot")) ?? "";
  check("CSV says RMB with the amount", hotpot.includes(",RMB,") && hotpot.includes("300.00") && !csv.html.includes("CNY"), hotpot);
  check("CSV has both currencies", lines.some((l) => l.includes("Visa fee") && l.includes(",USD,")));
});

await step("profile and group settings", async () => {
  r = await L.get("/profile");
  check("profile picker says RMB", option(r.html, "CNY", "RMB · Chinese Yuan"));
  r = await L.submit("/profile", "currency", { name: lin, currency: "CNY" });
  r = await L.get("/profile");
  check("yuan saved as default currency", selected(r.html, "CNY"));
  r = await L.get("/");
  check("home overall total converted to yuan", /Overall: you (are owed|owe) ≈ CN¥[\d,]+\.\d\d/.test(r.text) && r.text.includes("Converted to RMB at today's rates"), r.text.slice(0, 500));
  r = await L.get(`${g}/settings`);
  check("group settings picker says RMB, yuan selected", option(r.html, "CNY", "RMB · Chinese Yuan") && selected(r.html, "CNY"));
});

await step("pay back in yuan", async () => {
  r = await W.get(`${g}/settle`);
  check("payment picker says RMB", option(r.html, "CNY", "RMB"));
  // Brian 12-17 (option A): two currencies owed, so Settle up offers one currency by default, by currency one tap away
  check("settle: All in RMB (the group's currency) is the default, amounts approximate", /Suggested payments\s*All in RMB\s*By currency/.test(r.text) && /≈CN¥/.test(r.text.split("Record a different payment")[0]) && !/\$/.test(r.text.split("Record a different payment")[0]), r.text.slice(0, 700));
  r = await W.get(`${g}/settle?pay=currency`);
  check("settle: By currency lists the yuan payment", /CN¥145\.60/.test(r.text.split("Record a different payment")[0]) && !/≈/.test(r.text.split("Record a different payment")[0]), r.text.slice(0, 700));
  r = await W.submit(`${g}/settle`, "note", { from_user: ids[wei], to_user: ids[lin], amount: "145.60元", currency: "CNY", paid_on: "2026-12-11", note: "WeChat Pay" }, true);
  check("payment 145.60元 recorded", r.url.pathname === g, r.url.href + " " + r.text.slice(0, 300));
  r = await L.get(g);
  check("yuan settled, dollars still owed", !/CN¥145\.60/.test(r.text.split("Balances")[0]) && !/You are owed CN¥/.test(r.text) && /You owe \$15\.00/.test(r.text), r.text.slice(0, 600));
  r = await W.submit(`${g}/settle`, "note", { from_user: ids[wei], to_user: ids[lin], amount: "abc元", currency: "CNY", paid_on: "2026-12-11" }, true);
  check("bad payment amount refused", r.text.includes("Enter a valid amount."), r.text.slice(0, 300));
});

// Brian 12-18 (2b): "All in RMB" Mark as paid settles each currency in full, so nothing comes back when rates move.
await step("one-currency Mark as paid settles every currency exactly", async () => {
  // Lin owes Wei $15 (USD); now Wei also owes Lin 50元: mixed currencies, opposite directions
  r = await addExpense(L, "Dumplings", "100元", "CNY", lin, { type: "equal", include: [lin, wei] });
  check("yuan expense added beside the dollar debt", r.text.includes("Dumplings"));
  r = await W.get(`${g}/settle`);
  const top = r.text.split("Record a different payment")[0];
  check("one row for the pair, in RMB", (top.match(/≈CN¥/g) ?? []).length === 1, top.slice(0, 500));
  r = await W.get(`${g}?view=converted`);
  const mark = linkTo(r.html, "Mark paid")?.replaceAll("&amp;", "&");
  check("group page All in RMB: Mark paid link", Boolean(mark), r.text.slice(0, 500));
  r = await W.get(mark);
  check("picked one-currency row has the in-full Mark as paid; form not filled with the converted amount",
    r.html.includes('name="parts"') && !/name="amount"[^>]*value="[\d.]+"[^>]*required|required[^>]*value="[\d.]+"[^>]*name="amount"/.test(r.html.split("Record a different payment")[1] ?? ""), r.text.slice(0, 500));
  r = await W.submit(`${g}/settle`, "parts", {});
  check("Mark as paid recorded", r.url.pathname === g, r.url.href + " " + r.text.slice(0, 300));
  r = await L.get(g);
  check("both currencies at exactly zero (no $ or CN¥ left owed)", !/You (owe|are owed) (\$|CN¥)/.test(r.text), r.text.slice(0, 600));
  check("recorded in their own currencies, noted", r.text.includes("Part of settling up in RMB") && !r.text.includes("CNY"), r.text.slice(0, 900));
});

console.log(failureCount() ? `\n${failureCount()} FAILURES` : "\nALL PASS");
