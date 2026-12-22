// What the two-version sheet says is different, beyond the title and amount it already shows (Brian picked T1 B, 2026-12-22):
// without it, two versions that differ only in who paid look the same. Pure, so it is unit-tested.
import { categoryOf } from "./categories.ts";
import type { ExpenseInput, StoredExpense } from "./expense-input.ts";
import { formatMoney } from "./money.ts";

export type VersionDiff = { mine: string[]; theirs: string[] };
const SPLIT = { equal: "split equally", exact: "split by amount", percent: "split by %", shares: "split by shares", itemized: "split by item" };
const REPEAT = { none: "doesn't repeat", weekly: "repeats weekly", biweekly: "repeats every 2 weeks", monthly: "repeats monthly", yearly: "repeats yearly" };
const day = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export function versionDiff(theirs: StoredExpense, mine: ExpenseInput, me: string, nameOf: (id: string) => string | undefined): VersionDiff {
  const out: VersionDiff = { mine: [], theirs: [] };
  const add = (a: string, b: string) => { if (a !== b) { out.mine.push(a); out.theirs.push(b); } };
  const payer = (id: string) => `paid by ${nameOf(id) ?? "someone who left"}${id === me ? " (you)" : ""}`;
  add(payer(mine.paidBy), payer(theirs.paid_by));
  if (mine.splitType !== theirs.split_type) add(SPLIT[mine.splitType], SPLIT[theirs.split_type]);
  else {
    const shares = (list: { user_id: string; share_cents: number }[]) => new Map(list.filter((s) => s.share_cents).map((s) => [s.user_id, s.share_cents]));
    const a = shares(mine.shares), b = shares(theirs.splits);
    const people = (m: Map<string, number>) => [...m.keys()].sort().join();
    const names = (m: Map<string, number>) => `split between ${[...m.keys()].map((id) => (id === me ? "you" : (nameOf(id) ?? "someone who left"))).join(", ")}`;
    if (people(a) !== people(b)) add(names(a), names(b));
    else if (mine.amount === theirs.amount_cents && mine.currency === theirs.currency && [...a].some(([id, c]) => b.get(id) !== c)) {
      const own = (m: Map<string, number>) => `your share ${formatMoney(m.get(me) ?? 0, mine.currency)}`;
      if (own(a) !== own(b)) add(own(a), own(b));
      else { out.mine.push("a different split"); out.theirs.push("a different split"); }
    }
  }
  add(day(mine.date), day(theirs.expense_date));
  add(categoryOf(mine.category).label, categoryOf(theirs.category).label);
  add(REPEAT[mine.repeat], REPEAT[theirs.repeat_interval]);
  const note = (n: string) => (n ? `note “${n.length > 40 ? `${n.slice(0, 40)}…` : n}”` : "no note");
  add(note(mine.notes), note(theirs.notes ?? ""));
  return out;
}
