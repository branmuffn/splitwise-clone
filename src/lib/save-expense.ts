// Saves an expense for the form and for expenses kept offline (src/app/groups/expense-actions.ts). Separate from the
// server action so it can be unit-tested. Review 2026-12-21: H2, H5, H6, H9.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "./database.types.ts";
import {
  cantRepeatMessage, editDefaults, moneyLockedMessage, payerLeftMessage, readDetails, readExpense, sameMoney, type ExpenseInput, type StoredExpense,
} from "./expense-input.ts";
import { joinAnd } from "./remind.ts";
import { versionDiff, type VersionDiff } from "./version-diff.ts";

export type Db = SupabaseClient<Database>;
// What the two-version sheet shows of the saved one.
export type ExpenseVersion = { description: string; amount_cents: number; currency: string; split_type: string; updated_at: string; paid_by: string; diff?: VersionDiff };
export type SaveResult =
  | { savedId: string }
  | { error: string }
  | { later: true } // couldn't check or save right now (database busy, signed out, someone else signed in): keep it, try again
  | { gone: true } // the read worked and the expense isn't there: someone deleted it
  | { conflict: ExpenseVersion }; // changed since this edit was opened: nothing saved, the person picks

type DbError = { code?: string | null; message?: string };

// Worth trying again: no answer at all (no code), or the database/API was busy, restarting, or didn't accept the session.
export function isTemporary(e: DbError): boolean {
  const c = e.code ?? "";
  return c === "" || /^(08|40|53|57|58|XX)/.test(c) || /^PGRST[03]\d\d$/.test(c);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLUMNS = "description, amount_cents, currency, paid_by, category, notes, expense_date, split_type, split_details, repeat_interval, receipt_path, updated_at, expense_splits(user_id, share_cents)";

const version = (e: StoredExpense): ExpenseVersion => ({
  description: e.description, amount_cents: e.amount_cents, currency: e.currency, split_type: e.split_type, updated_at: e.updated_at, paid_by: e.paid_by,
});

async function readStored(db: Db, groupId: string, expenseId: string): Promise<{ stored: StoredExpense | null } | { failed: DbError }> {
  const { data, error } = await db.from("expenses").select(COLUMNS).eq("id", expenseId).eq("group_id", groupId).maybeSingle();
  if (error) return { failed: error };
  if (!data) return { stored: null };
  const { expense_splits, ...e } = data;
  return { stored: { ...e, splits: expense_splits } };
}

// The same expense already (an edit whose answer got lost is sent again)?
function already(e: StoredExpense, x: ExpenseInput): boolean {
  const shares = (s: { user_id: string; share_cents: number }[]) => s.map((y) => `${y.user_id}:${y.share_cents}`).sort().join();
  return e.description === x.description && e.amount_cents === x.amount && e.currency === x.currency && e.paid_by === x.paidBy && e.category === x.category &&
    (e.notes ?? "") === x.notes && e.expense_date === x.date && e.split_type === x.splitType && e.repeat_interval === x.repeat && shares(e.splits) === shares(x.shares);
}

// Names of people who left, for messages. handOver: the database can hand their part to someone else (migration
// 20261225100000). Without that, former_members() (20261222100000) still knows the names; before it: "Someone…".
export async function formerPeople(db: Db, groupId: string, ids: string[]): Promise<{ people: { id: string; name: string }[]; handOver: boolean }> {
  const now = await db.rpc("people_who_left", { gid: groupId });
  const data = now.error ? (await db.rpc("former_members", { gid: groupId })).data : now.data;
  return { people: (data ?? []).filter((p) => ids.includes(p.id)).map((p) => ({ id: p.id, name: p.name })), handOver: !now.error };
}
// Who of these people isn't in the group any more: null when everyone is (or when it can't be read, then the database decides).
export async function whoLeft(db: Db, groupId: string, ids: string[]): Promise<{ names?: string; handOver: boolean } | null> {
  const { data: here } = await db.from("group_members").select("user_id").eq("group_id", groupId);
  const gone = here?.length ? [...new Set(ids)].filter((id) => !here.some((m) => m.user_id === id)) : [];
  if (gone.length === 0) return null;
  const { people, handOver } = await formerPeople(db, groupId, gone);
  return { names: people.length === gone.length ? joinAnd(people.map((p) => p.name)) : undefined, handOver };
}

export async function saveExpenseCore(
  db: Db,
  // base: the updated_at the edit started from. clientId: the phone's own id for a new expense, so the same one sent twice
  // is stored once. userId: who added it offline (only their own session may send it). again: a new expense that was sent
  // before, so it may be stored already.
  opts: { groupId: string; expenseId: string | null; base: string | null; clientId: string | null; userId?: string; again?: boolean },
  fields: Map<string, string>,
  now = new Date(),
): Promise<SaveResult> {
  const { groupId } = opts;
  const clientId = opts.clientId && UUID.test(opts.clientId) ? opts.clientId : null;
  let { expenseId, base } = opts;
  const get = (k: string) => fields.get(k) ?? "";
  const { data: claims } = await db.auth.getClaims();
  const me = claims?.claims?.sub;
  if (!me || (opts.userId && opts.userId !== me)) return { later: true };

  const { data: rows, error: membersError } = await db.from("group_members").select("user_id, profiles(display_name)").eq("group_id", groupId).order("joined_at").order("user_id");
  if (membersError) return isTemporary(membersError) ? { later: true } : { error: membersError.message };
  const memberIds = (rows ?? []).map((m) => m.user_id);
  if (memberIds.length === 0) return { error: "You're not a member of this group." };

  const input = readExpense(get, fields.keys(), memberIds, now);
  const names = new Map((rows ?? []).map((m) => [m.user_id, m.profiles?.display_name]));
  const clash = (e: StoredExpense): SaveResult => ({
    conflict: { ...version(e), ...(input.ok ? { diff: versionDiff(e, input.expense, me, (id) => names.get(id) || undefined) } : {}) },
  });
  // Sent before and stored, but the answer was an error: what comes now may be a correction (30 changed to 35). The database
  // would keep the first one and say "saved", so treat it as an edit of that one (2026-12-23). Nobody touched it since: the
  // correction goes on top. Someone did: both versions come back.
  let resent = false;
  if (!expenseId && opts.again && clientId) {
    const { data: first, error } = await db.from("expenses").select("id, created_at, updated_at").eq("client_id", clientId).eq("group_id", groupId).maybeSingle();
    if (error && isTemporary(error)) return { later: true };
    if (first) {
      resent = true;
      expenseId = first.id;
      if (!base && first.updated_at === first.created_at) base = first.updated_at;
    }
  }
  let stored: StoredExpense | null = null;
  if (expenseId) {
    const r = await readStored(db, groupId, expenseId);
    if ("failed" in r) return isTemporary(r.failed) ? { later: true } : { error: r.failed.message ?? "Couldn't read this expense." };
    if (!r.stored) return { gone: true };
    stored = r.stored;
    // H9 (Brian's rule: never overwrite silently). No version means a page from before this check existed.
    if (!base && !resent) return { error: "This page is from before an update. Reload it, then make your change again." };
    const changed = !base || new Date(stored.updated_at).getTime() !== new Date(base).getTime();
    if ((changed || resent) && input.ok && already(stored, input.expense)) return { savedId: expenseId };
    if (changed) return clash(stored);

    // H2: someone in it left. Their share (or what they paid) stays; only the parts that aren't money can change.
    const left = [...new Set([stored.paid_by, ...stored.splits.map((s) => s.user_id)])].filter((id) => !memberIds.includes(id));
    if (left.length > 0) return saveDetailsOnly(db, groupId, expenseId, stored, left, memberIds, get, now);
  }
  if (!input.ok) return { error: input.error };
  const x = input.expense;

  const args = {
    p_expense_id: expenseId,
    p_group_id: groupId,
    p_description: x.description,
    p_amount_cents: x.amount,
    p_currency: x.currency,
    p_paid_by: x.paidBy,
    p_category: x.category,
    p_notes: x.notes || null,
    p_expense_date: x.date,
    p_split_type: x.splitType,
    p_splits: x.shares,
    p_split_details: x.details as Json,
    p_repeat_interval: x.repeat,
  };
  let { data: savedId, error } = await db.rpc("save_expense", {
    ...args,
    p_client_id: clientId,
    p_base: stored?.updated_at ?? null,
  });
  // The database without migration 20261222100000 doesn't know the last two yet.
  if (error?.code === "PGRST202") ({ data: savedId, error } = await db.rpc("save_expense", args));
  if (error) {
    if (expenseId && (error.code === "ST409" || /Expense not found/.test(error.message))) return changedMeanwhile(db, groupId, expenseId, clash);
    if (isTemporary(error)) return { later: true };
    return { error: error.code === "42501" ? "Everyone in the split must be a group member." : error.message };
  }
  return { savedId: String(savedId) };
}

async function changedMeanwhile(db: Db, groupId: string, expenseId: string, clash = (e: StoredExpense): SaveResult => ({ conflict: version(e) })): Promise<SaveResult> {
  const r = await readStored(db, groupId, expenseId);
  if ("failed" in r) return { later: true };
  return r.stored ? clash(r.stored) : { gone: true };
}

async function saveDetailsOnly(
  db: Db, groupId: string, expenseId: string, stored: StoredExpense, left: string[], memberIds: string[], get: (k: string) => string, now: Date,
): Promise<SaveResult> {
  // The database's own rule: an expense can't be changed while its payer isn't in the group.
  const { people, handOver } = await formerPeople(db, groupId, left);
  if (left.includes(stored.paid_by)) return { error: payerLeftMessage(people.find((p) => p.id === stored.paid_by)?.name, handOver) };
  const names = people.map((p) => p.name);
  const who = names.length === left.length ? joinAnd(names) : undefined;
  if (!sameMoney(get, editDefaults(stored, memberIds), memberIds)) return { error: moneyLockedMessage(who) };
  const head = readDetails(get, now);
  if (!head.ok) return { error: head.error };
  const d = head.details;
  if (d.repeat !== "none" && d.repeat !== stored.repeat_interval) return { error: cantRepeatMessage(who) };
  const { data, error } = await db
    .from("expenses")
    .update({
      description: d.description, category: d.category, notes: d.notes || null, expense_date: d.date, repeat_interval: d.repeat, updated_at: now.toISOString(),
    })
    .eq("id", expenseId)
    .eq("group_id", groupId)
    .eq("updated_at", stored.updated_at)
    .select("id");
  if (error) return isTemporary(error) ? { later: true } : { error: error.message };
  if (!data?.length) return changedMeanwhile(db, groupId, expenseId);
  return { savedId: expenseId };
}
