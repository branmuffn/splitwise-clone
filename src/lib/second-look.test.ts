// Second look fixes (Brian approved points 1 to 5, 2026-12-16). Pure rules are tested directly; the page layout is
// checked against the real source, like phone-fit.test.ts, so a later edit can't quietly bring the old screens back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dayLabel, moreDetailsInUse } from "./expense-details.ts";
import { isSolo, nothingLogged, orderSuggestions, paymentWords, showFullInvite } from "./group-view.ts";
import { SPLIT_TYPES, splitHeading } from "./splits.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const home = read("../app/page.tsx");
const group = read("../app/groups/[id]/page.tsx");
const form = read("../app/groups/expense-form.tsx");
const settle = read("../app/groups/[id]/settle/page.tsx");

const me = { id: "me", standin: false };
const sam = { id: "sam", standin: false };
const riley = { id: "riley", standin: true };

test("point 1: just you is a solo group; nothing logged means no expenses yet", () => {
  assert.equal(isSolo([me]), true);
  assert.equal(isSolo([me, sam]), false);
  assert.equal(nothingLogged([], []), true);
  assert.equal(nothingLogged([{}], []), false);
  assert.equal(nothingLogged([], [{}]), false);
});

test("point 1: empty home shows Start a new group first, no totals or tabs", () => {
  assert.match(home, /noGroups \? \(\s*<FirstGroup /);
  assert.match(read("../app/groups/group-forms.tsx"), /function FirstGroup[\s\S]*?Start a new group[\s\S]*?<CreateGroupForm[\s\S]*?Join with a code[\s\S]*?<JoinGroupForm/);
  assert.match(home, /"no expenses yet"/);
  assert.doesNotMatch(home, /Create one or join with a code below/);
});

test("point 1: a solo group asks who you split with, with add by name and the invite link", () => {
  assert.match(group, /Who are you splitting with\?/);
  assert.match(group, /<AddStandInForm action=\{addStandIn\.bind\(null, id\)\} back="group" \/>/);
  assert.match(group, /"No expenses yet" : "Everyone is settled up 🎉"/);
});

test("point 2: More details opens by itself only when editing an expense that uses it", () => {
  const plain = { category: "general", notes: "", repeat: "none", hasReceipt: false };
  assert.equal(moreDetailsInUse(false, { ...plain, category: "food" }), false);
  assert.equal(moreDetailsInUse(true, plain), false);
  assert.equal(moreDetailsInUse(true, { ...plain, notes: "  " }), false);
  assert.equal(moreDetailsInUse(true, { ...plain, category: "food" }), true);
  assert.equal(moreDetailsInUse(true, { ...plain, notes: "cash" }), true);
  assert.equal(moreDetailsInUse(true, { ...plain, repeat: "monthly" }), true);
  assert.equal(moreDetailsInUse(true, { ...plain, hasReceipt: true }), true);
});

test("point 2: the summary says Today, otherwise the date", () => {
  assert.equal(dayLabel("2026-12-16", "2026-12-16"), "Today");
  assert.equal(dayLabel("2026-12-03", "2026-12-16"), "Dec 3, 2026");
  assert.equal(dayLabel("", "2026-12-16"), "No date");
});

test("point 2: Description, Amount, Paid by and Split come before More details, which holds the rest", () => {
  const at = (s: string) => form.indexOf(s);
  for (const f of ['id="description"', 'id="amount"', 'id="paid_by"', 'aria-label="Split type"']) assert.ok(at(f) > 0 && at(f) < at("<details"), f);
  for (const f of ['id="category"', 'id="expense_date"', 'id="repeat_interval"', 'id="notes"', 'id="receipt"']) {
    assert.ok(at(f) > at("<details") && at(f) < at("</details>"), f);
  }
  // A required field hidden in a closed section would block saving without a word.
  assert.doesNotMatch(form, /id="expense_date"[^>]*required/);
  assert.match(form, /\[&::-webkit-details-marker\]:hidden/);
});

test("point 3: plain split labels, a hint for each, and a matching heading", () => {
  assert.deepEqual(SPLIT_TYPES.map((t) => t.label), ["Equally", "By amount", "By %", "By shares", "By item"]);
  for (const t of SPLIT_TYPES) assert.ok(t.hint.length > 0 && t.hint.length <= 60, t.value);
  assert.equal(splitHeading("equal"), "Split equally");
  assert.equal(splitHeading("exact"), "Split by amount");
  assert.equal(splitHeading("shares"), "Split by shares");
  assert.equal(splitHeading("itemized"), "Split by item");
  assert.equal(splitHeading("nope"), "Split");
});

test("point 3: itemized chips and the remove button get a bigger tap area", () => {
  assert.match(form, /className=\{`tap-pad cursor-pointer rounded-full border px-3 py-1\.5 text-sm/);
  assert.match(form, /className="tap-pad rounded-md px-2\.5 text-gray-400/);
});

test("point 4: your own payments first, the one you picked before all", () => {
  const t = (from: string, to: string, currency = "USD") => ({ from, to, cents: 100, currency });
  const list = [t("sam", "riley"), t("riley", "me"), t("me", "sam"), t("me", "riley", "EUR")];
  assert.deepEqual(orderSuggestions(list, "me").map((x) => `${x.from}>${x.to}`), ["me>sam", "me>riley", "riley>me", "sam>riley"]);
  const picked = orderSuggestions(list, "me", { from: "sam", to: "riley", currency: "USD" });
  assert.equal(`${picked[0].from}>${picked[0].to}`, "sam>riley");
  const name = (id: string) => ({ sam: "Sam", riley: "Riley" })[id] ?? id;
  assert.equal(paymentWords(t("me", "sam"), "me", name), "You pay Sam");
  assert.equal(paymentWords(t("sam", "me"), "me", name), "Sam pays you");
  assert.equal(paymentWords(t("sam", "riley"), "me", name), "Sam pays Riley");
});

test("point 4: one name for settling up", () => {
  assert.match(settle, /title: "Settle up"/);
  assert.match(settle, />Settle up<\/h1>/);
  assert.match(read("../app/groups/settle-form.tsx"), /<FoldCard title="Record a different payment"/); // folded since P4 (2026-12-24)
  assert.doesNotMatch(settle, />Record a payment</);
  assert.match(group, /\n\s*Mark paid\n/);
});

test("point 5: full invite block only while someone still has to join", () => {
  assert.equal(showFullInvite([me]), true);
  assert.equal(showFullInvite([me, riley]), true);
  assert.equal(showFullInvite([me, sam]), false);
  assert.match(group, /settings#invite/);
});

test("no em dashes in the screens touched here", () => {
  for (const [name, src] of Object.entries({ home, group, form, settle })) assert.doesNotMatch(src, /\u2014/, name);
});
