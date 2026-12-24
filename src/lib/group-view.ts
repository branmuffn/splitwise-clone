// Second look (Brian, 2026-12-16): small rules for what the group and settle up pages show. Pure, so they are unit-tested.
import type { Transfer } from "./balances.ts";

type MemberLike = { id: string; standin: boolean };

// Point 1: a group with only you gets one "Who are you splitting with?" card instead of Balances and "Who owes whom".
export function isSolo(members: MemberLike[]): boolean {
  return members.length <= 1;
}

// Point 5: the full invite block (invite link, code, add by name) shows only while the group is just you or someone
// added by name hasn't joined yet. Otherwise one small "Invite" button (the code and link stay in Settings).
export function showFullInvite(members: MemberLike[]): boolean {
  return isSolo(members) || members.some((m) => m.standin);
}

// Point 1: "No expenses yet" instead of "settled up" when nothing has been logged at all.
export function nothingLogged(expenses: unknown[], payments: unknown[]): boolean {
  return expenses.length === 0 && payments.length === 0;
}

// Point 4: on Settle up, the payment the person came for comes first, then their own (they pay, or they get paid), then
// the rest. The order inside each group is kept.
export function orderSuggestions<T extends Transfer>(transfers: T[], userId: string, picked?: Partial<Transfer>): T[] {
  const rank = (t: Transfer) => {
    if (picked && t.from === picked.from && t.to === picked.to && t.currency === picked.currency) return 0;
    if (t.from === userId) return 1;
    if (t.to === userId) return 2;
    return 3;
  };
  return transfers.map((t, i) => ({ t, i })).sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i).map((x) => x.t);
}

// P2 and P4 (2026-12-24): a payment as a row about one person: "Sam Carter / owes you", "Sam Carter / you owe", and between
// two others "Sam Carter / owes Riley Chen". Settle up says "pays" and "pay" instead.
export type PaymentLine = { id: string; name: string; words: string; tone: "in" | "out" | "other" };
export function paymentLine(t: Pick<Transfer, "from" | "to">, userId: string, nameOf: (id: string) => string, verb: "owe" | "pay"): PaymentLine {
  if (t.from === userId) return { id: t.to, name: nameOf(t.to), words: `you ${verb}`, tone: "out" };
  const to = t.to === userId ? "you" : nameOf(t.to);
  return { id: t.from, name: nameOf(t.from), words: `${verb}s ${to}`, tone: t.to === userId ? "in" : "other" };
}

// How many payments a list shows before "Show 4 more". A list one longer than that is shown whole.
export function firstRows(count: number, max = 5): number {
  return count <= max + 1 ? count : max;
}

// Point 4: "You pay Sam", "Sam pays you", "Sam pays Riley" (the amount follows on the page).
export function paymentWords(t: Pick<Transfer, "from" | "to">, userId: string, nameOf: (id: string) => string): string {
  if (t.from === userId) return `You pay ${nameOf(t.to)}`;
  if (t.to === userId) return `${nameOf(t.from)} pays you`;
  return `${nameOf(t.from)} pays ${nameOf(t.to)}`;
}
