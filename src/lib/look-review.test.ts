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
  assert.match(group, /lg:grid-cols-\[minmax\(0,1fr\)_23\.25rem\]/); // computers: two columns
  assert.match(read("../app/groups/[id]/loading.tsx"), /<PageLoading wide \/>/); // the same frame while it loads
});

test("P4: the free form opens by itself only for a payment the list doesn't have", () => {
  const settle = read("../app/groups/[id]/settle/page.tsx");
  assert.match(settle, /open=\{Boolean\(picked && !pickedRow && !stale\)\}/);
  assert.match(read("../app/groups/settle-form.tsx"), /useState\(\(\) => startOpen \|\| Boolean\(state\?\.error\)\)/); // an error is never folded away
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
