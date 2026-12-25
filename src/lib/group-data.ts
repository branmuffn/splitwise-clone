import { notFound } from "next/navigation";
import { computeBalances, groupTransfers, type ExpenseInput } from "@/lib/balances";
import { everyRow } from "@/lib/every-row";
import { allocate } from "@/lib/splits";
import { createClient, getCurrentUser } from "@/lib/supabase/server";

// standin: added by name before they joined (Brian, 2026-11-15); they take over their spot from the invite link.
export type PersonWhoLeft = { id: string; name: string; left_at: string | null; expenses: number; payments: number; settled: boolean };
export type Member = { id: string; name: string; email: string; standin: boolean; addedBy: string | null };

// Everything a group page needs, loaded under the current user's RLS.
// 404s if the group doesn't exist or the user isn't a member.
export async function loadGroup(groupId: string) {
  const data = await tryLoadGroup(groupId);
  if (!data) notFound();
  return data;
}

// Same, but returns null instead of 404ing (for route handlers).
export async function tryLoadGroup(groupId: string) {
  if (!/^[0-9a-f-]{36}$/.test(groupId)) return null;
  const supabase = await createClient();
  const read = () => Promise.all([
    supabase.from("groups").select("*").eq("id", groupId).maybeSingle(),
    supabase
      .from("group_members")
      .select("user_id, joined_at, profiles(display_name, email, standin_group, standin_added_by)")
      .eq("group_id", groupId)
      .order("joined_at")
      .order("user_id"),
    everyRow((from, to) => supabase
      .from("expenses")
      .select("*, expense_splits(user_id, share_cents), expense_comments(count)")
      .eq("group_id", groupId)
      .order("expense_date", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to)),
    everyRow((from, to) => supabase
      .from("payments")
      .select("*")
      .eq("group_id", groupId)
      .order("paid_on", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to)),
  ]);
  // All at once instead of one after the other: three trips to the database became one (2026-12-24). materialize_recurring
  // adds the repeating expenses that have come due (nothing for non-members) and says how many: only then is it read again.
  const first = read();
  first.catch(() => {}); // looked at below, once it is clear that someone is signed in
  // people_who_left: migration 20261225100000. Until it's there, they are "Former member" and there is no "Hand over".
  const [user, { data: added }, { data: gone }] = await Promise.all([
    getCurrentUser(), supabase.rpc("materialize_recurring", { gid: groupId }), supabase.rpc("people_who_left", { gid: groupId }),
  ]);
  if (!user) return null;
  const [{ data: group, error: groupError }, { data: memberRows, error: membersError }, expenseRows, payments] = added ? await read() : await first;
  // A failed read isn't "no such group" or "nobody in it".
  if (groupError || membersError) throw new Error(`Could not load the group: ${(groupError ?? membersError)?.message}`);
  if (!group) return null;

  const members: Member[] = (memberRows ?? []).map((m) => ({
    id: m.user_id,
    name: m.profiles?.display_name ?? "Unknown",
    email: m.profiles?.email ?? "",
    standin: Boolean(m.profiles?.standin_group),
    addedBy: m.profiles?.standin_added_by ?? null,
  }));
  const memberIds = members.map((m) => m.id);

  const expenses = expenseRows.map(({ expense_splits, expense_comments, ...e }) => ({
    ...e,
    commentCount: expense_comments[0]?.count ?? 0,
    // Expenses saved by the old app have no splits yet: treat as equal among current members.
    splits:
      expense_splits.length > 0
        ? expense_splits
        : allocate(e.amount_cents, memberIds.map(() => 1)).map((share_cents, i) => ({ user_id: memberIds[i], share_cents })),
  }));

  const inputs: ExpenseInput[] = expenses;
  const balances = computeBalances(inputs, payments);
  const transfers = groupTransfers(group.simplify_debts, inputs, payments, memberIds);

  const left: PersonWhoLeft[] = gone ?? [];
  const nameOf = (id: string) => members.find((m) => m.id === id)?.name ?? left.find((p) => p.id === id)?.name ?? "Former member";
  const youOr = (id: string) => (id === user.id ? "You" : nameOf(id));
  // The same in the middle of a sentence: "Added by you".
  const youMid = (id: string) => (id === user.id ? "you" : nameOf(id));

  return { user, group, members, expenses, payments, balances, transfers, left, nameOf, youOr, youMid };
}

export type GroupData = NonNullable<Awaited<ReturnType<typeof tryLoadGroup>>>;
