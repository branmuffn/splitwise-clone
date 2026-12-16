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
export function orderSuggestions(transfers: Transfer[], userId: string, picked?: Partial<Transfer>): Transfer[] {
  const rank = (t: Transfer) => {
    if (picked && t.from === picked.from && t.to === picked.to && t.currency === picked.currency) return 0;
    if (t.from === userId) return 1;
    if (t.to === userId) return 2;
    return 3;
  };
  return transfers.map((t, i) => ({ t, i })).sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i).map((x) => x.t);
}

// Point 4: "You pay Sam", "Sam pays you", "Sam pays Riley" (the amount follows on the page).
export function paymentWords(t: Pick<Transfer, "from" | "to">, userId: string, nameOf: (id: string) => string): string {
  if (t.from === userId) return `You pay ${nameOf(t.to)}`;
  if (t.to === userId) return `${nameOf(t.from)} pays you`;
  return `${nameOf(t.from)} pays ${nameOf(t.to)}`;
}
