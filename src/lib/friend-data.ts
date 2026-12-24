import type { ExpenseInput, PaymentInput } from "@/lib/balances";
import { everyRow } from "@/lib/every-row";
import { friendBalances, type FriendGroupInput } from "@/lib/friends";
import { createClient, getCurrentUser } from "@/lib/supabase/server";

type GroupRow = { id: string; name: string; simplify_debts: boolean; join_code: string };
type MemberRow = {
  group_id: string;
  user_id: string;
  profiles: { display_name: string | null; email: string | null; standin_group: string | null } | null;
};
type ExpenseRow = Omit<ExpenseInput, "splits"> & { group_id: string; expense_splits: ExpenseInput["splits"] };
type PaymentRow = PaymentInput & { group_id: string };

// Raw rows (already limited to the user's groups by RLS) -> friends with per-group balances.
// firstCurrency: the user's default currency, listed first in each friend's amounts.
export function buildFriends(userId: string, groups: GroupRow[], members: MemberRow[], expenses: ExpenseRow[], payments: PaymentRow[], firstCurrency?: string) {
  const inputs: FriendGroupInput[] = groups.map((g) => ({
    id: g.id,
    name: g.name,
    simplify: g.simplify_debts,
    joinCode: g.join_code,
    members: members
      .filter((m) => m.group_id === g.id)
      .map((m) => ({
        id: m.user_id,
        name: m.profiles?.display_name ?? "Unknown",
        email: m.profiles?.email ?? "",
        standin: Boolean(m.profiles?.standin_group),
      })),
    expenses: expenses.filter((e) => e.group_id === g.id).map((e) => ({ ...e, splits: e.expense_splits })),
    payments: payments.filter((p) => p.group_id === g.id),
  }));
  return friendBalances(userId, inputs, firstCurrency);
}

export const MEMBER_SELECT = "group_id, user_id, profiles(display_name, email, standin_group)";

// Everything the friend page needs, under the current user's RLS.
export async function loadFriends() {
  const supabase = await createClient();
  // The database only hands out the groups this person is in. Read at once, as on the home page.
  const read = () => Promise.all([
    supabase.from("groups").select("id, name, simplify_debts, join_code"),
    supabase.from("group_members").select(MEMBER_SELECT).order("joined_at"),
    everyRow((from, to) => supabase.from("expenses").select("id, group_id, amount_cents, currency, paid_by, expense_splits(user_id, share_cents)").order("id").range(from, to)),
    everyRow((from, to) => supabase.from("payments").select("id, group_id, from_user, to_user, amount_cents, currency").order("id").range(from, to)),
  ]);
  const first = read();
  first.catch(() => {});
  // The database only shows the groups this person is in.
  const [user, { data: mine }] = await Promise.all([getCurrentUser(), supabase.from("groups").select("id")]);
  if (!user) return null;
  // Add any recurring expenses that have come due, as the group pages do.
  const added = await Promise.all((mine ?? []).map((g) => supabase.rpc("materialize_recurring", { gid: g.id })));
  const [{ data: groups, error: groupsError }, { data: members, error: membersError }, expenses, payments] = added.some((r) => r.data) ? await read() : await first;
  if (groupsError || membersError) throw new Error(`Could not load friends: ${(groupsError ?? membersError)?.message}`); // never "no friends"
  return { user, friends: buildFriends(user.id, groups ?? [], members ?? [], expenses, payments, user.defaultCurrency) };
}
