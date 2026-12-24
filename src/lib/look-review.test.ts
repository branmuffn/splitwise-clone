// The looks Brian picked on 2026-12-24 (P2 to P6): the rules behind them, and the layout checked against the real source.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { filterTags, parseFilters } from "./filters.ts";
import { firstRows, paymentLine } from "./group-view.ts";
import { splitSummary } from "./split-summary.ts";
import { computeSplit } from "./splits.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const group = read("../app/groups/[id]/page.tsx");

test("P2: a payment is a row about the other person", () => {
  const name = (id: string) => ({ me: "Alex", sam: "Sam", riley: "Riley" })[id] ?? id;
  const line = (from: string, to: string, verb: "owe" | "pay") => { const l = paymentLine({ from, to }, "me", name, verb); return `${l.name}: ${l.words} (${l.tone})`; };
  assert.equal(line("sam", "me", "owe"), "Sam: owes you (in)");
  assert.equal(line("me", "sam", "owe"), "Sam: you owe (out)");
  assert.equal(line("sam", "riley", "owe"), "Sam: owes Riley (other)");
  assert.equal(line("sam", "me", "pay"), "Sam: pays you (in)");
  assert.equal(line("me", "sam", "pay"), "Sam: you pay (out)");
  assert.equal(line("sam", "riley", "pay"), "Sam: pays Riley (other)");
});

test("P2: a long list folds after five, but never to hide a single row", () => {
  assert.deepEqual([0, 5, 6, 7, 30].map((n) => firstRows(n)), [0, 5, 6, 5, 5]);
});

test("P2: every filter in use is a tag, and taking one off keeps the others", () => {
  const f = parseFilters({ q: "boat & dinner", category: "food", from: "2026-12-01" });
  const tags = filterTags(f, (k, v) => `${k}:${v}`);
  assert.deepEqual(tags.map((t) => t.label), ["q:boat & dinner", "category:food", "from:2026-12-01"]);
  assert.deepEqual(parseFilters(Object.fromEntries(new URLSearchParams(tags[1].query))), parseFilters({ q: "boat & dinner", from: "2026-12-01" }));
  assert.equal(filterTags(parseFilters({}), String).length, 0);
  assert.equal(filterTags(parseFilters({ q: "x" }), String)[0].query, "");
});

test("P2 and P6: one page for phones and computers, with every way out still there", () => {
  for (const href of ["expenses/new", "settle", "stats", "activity", "settings", "settings#invite", "settings#add-person"]) assert.ok(group.includes(`/${href}\``), href);
  assert.match(group, /Everyone&apos;s balances/); // phones: folded under the payments
  assert.match(group, /TWO\.side/); // computers: two columns
  assert.match(read("../app/groups/[id]/loading.tsx"), /<PageLoading wide \/>/); // the same frame while it loads
});

test("P4: the free form opens by itself only for a payment the list doesn't have", () => {
  const settle = read("../app/groups/[id]/settle/page.tsx");
  assert.match(settle, /open=\{Boolean\(picked && !pickedRow && !stale\)\}/);
  assert.match(read("../app/groups/settle-form.tsx"), /useState\(\(\) => startOpen \|\| Boolean\(state\?\.error\) \|\| /); // an error is never folded away
});

test("P3: with groups, one button opens both forms; without, both stand on the page", () => {
  const home = read("../app/page.tsx"), forms = read("../app/groups/group-forms.tsx"), sheet = read("../components/sheet.tsx");
  assert.match(home, /!noGroups && <NewGroupButton/);
  const button = forms.slice(forms.indexOf("function NewGroupButton"));
  assert.ok(button.includes("<CreateGroupForm") && button.includes("<JoinGroupForm"));
  assert.match(sheet, /\{\.\.\.outside\}/); // a tap outside closes it (Esc comes with <dialog>)
  assert.match(read("../components/confirm-sheet.tsx"), /\{\.\.\.outside\}/);
  assert.match(read("../components/use-outside-close.ts"), /pressedOutside\.current && e\.target === e\.currentTarget/); // not at the end of a text selection
  assert.match(sheet, /aria-label="Close"/);
});

test("P5: the bar says what the split comes to", () => {
  const say = (type: Parameters<typeof splitSummary>[0]["type"], amount: number, values: Record<string, string> = {}, ids = ["me", "sam", "riley"]) => {
    const r = computeSplit(type, amount, "USD", ids, new Set(ids), values);
    const s = splitSummary({ type, amount, currency: "USD", shares: r.ok ? r.shares : [], people: ids.length, me: "me", error: r.ok ? "" : r.error });
    return `${s.main} | ${s.sub}${s.wrong ? " !" : ""}`;
  };
  assert.equal(say("equal", 8400), "$28.00 each | 3 people, equally");
  assert.equal(say("equal", 1000), "$3.33 to $3.34 each | 3 people, equally");
  assert.equal(say("equal", 1), "$0.00 to $0.01 each | 3 people, equally");
  assert.equal(say("equal", 500, {}, ["me"]), "$5.00 | 1 person, equally");
  assert.equal(say("equal", 0), "$0.00 | Type an amount");
  assert.equal(say("percent", 10000, { me: "25", sam: "75" }), "Your part $25.00 | of $100.00, by %");
  assert.equal(say("exact", 5000, { sam: "50" }), "Your part $0.00 | of $50.00, by amount");
  assert.equal(say("exact", 5000, { sam: "20" }), "Not ready yet | $30.00 left to assign. !");
});

test("P5: the save button and the error after saving stand in the bar, on the add and the edit page", () => {
  const form = read("../app/groups/expense-form.tsx");
  const bar = form.slice(form.indexOf("<SaveBar>"), form.indexOf("</SaveBar>"));
  assert.ok(bar.includes("<FormMessage state={state} />") && bar.includes('type="submit"'));
  assert.match(read("../app/layout.tsx"), /interactiveWidget: "resizes-content"/); // keeps it above the phone keyboard
});

// P7 to P12 (Brian, 2026-12-24): two columns on a computer. Everything about them hangs on lg: (1024 px and up), so phones and
// tablets keep the page they had. The layout itself is measured in both browsers by tests/e2e/computer.mjs.
test("P6 to P12: two columns only on computers, in the same wide frame while loading", () => {
  const frame = read("../components/page-frame.ts");
  assert.match(frame, /const cols = "lg:grid lg:items-start lg:gap-x-7 lg:space-y-0"/);
  for (const m of frame.matchAll(/\$\{cols\} ([^`]+)`/g)) for (const c of m[1].split(" ")) assert.match(c, /^lg:/);
  const pages: [string, RegExp][] = [
    ["page.tsx", /TWO\.side/], ["groups/[id]/page.tsx", /TWO\.side/], ["groups/[id]/settle/page.tsx", /TWO\.form/], ["groups/[id]/expenses/[expenseId]/page.tsx", /TWO\.form/],
    ["groups/[id]/settings/page.tsx", /TWO\.half/], ["groups/[id]/stats/page.tsx", /TWO\.half/],
  ];
  assert.match(frame, /wide \? "max-w-3xl lg:max-w-\[72\.5rem\]"/); // a tablet keeps the narrow page
  for (const [f, two] of pages) {
    const s = read(`../app/${f}`);
    if (f !== "groups/[id]/page.tsx") assert.match(s, /<PageShell [^>]*\bwide="computer">/, f);
    assert.match(s, two, f);
  }
  for (const f of ["new", "[expenseId]/edit"]) assert.match(read(`../app/groups/[id]/expenses/${f}/page.tsx`), /<PageShell wide="computer">/);
  assert.match(read("../app/groups/expense-form.tsx"), /TWO\.half/);
  assert.match(read("../app/groups/[id]/expenses/[expenseId]/loading.tsx"), /<PageLoading wide="computer" \/>/);
});

test("P7: on a phone one list shows at a time, on a computer both do", () => {
  const tabs = read("../components/home-tabs.tsx");
  assert.doesNotMatch(tabs, /<div hidden=/); // Tailwind's [hidden] is !important: a computer could not show it again
  assert.equal((tabs.match(/\? "" : "max-lg:hidden"/g) ?? []).length, 2);
});

test("the split stands after the amount and before More details, and the bar outside the columns (it would not stay in sight inside)", () => {
  const form = read("../app/groups/expense-form.tsx");
  const order = ["TWO.half", 'htmlFor="amount"', ">Split</h2>", 'title="More details"', "<SaveBar>"].map((x) => form.lastIndexOf(x));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

test("the script that opens the payment form on a computer comes with the form itself, after what it opens", () => {
  // In the page it ran before the server had sent the form: loaded directly, the form stayed shut (2026-12-24).
  const form = read("../app/groups/settle-form.tsx");
  assert.ok(form.indexOf("</FoldCard>") > 0 && form.indexOf("__html: OPEN_WIDE") > form.indexOf("</FoldCard>"));
  assert.doesNotMatch(read("../app/groups/[id]/settle/page.tsx"), /OPEN_WIDE|<script/);
});
