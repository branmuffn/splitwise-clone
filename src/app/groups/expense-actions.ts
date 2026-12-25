"use server";

import { createClient } from "@/lib/supabase/server";
import { formatMoney } from "@/lib/money";
import { saveExpenseCore, whoLeft, type ExpenseVersion, type SaveResult } from "@/lib/save-expense";
import { cantDeleteMessage } from "@/lib/expense-input";
import type { FormState } from "@/app/auth/actions";
import { go } from "@/lib/go";

const RECEIPT_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "application/pdf": "pdf",
};
const MAX_RECEIPT_BYTES = 4 * 1024 * 1024;

// The answer to a save that clashed carries the other version, for the two-version sheet (src/components/two-versions.tsx).
export type ExpenseFormState = (NonNullable<FormState> & { conflict?: ExpenseVersion }) | undefined;

export async function saveExpense(
  groupId: string,
  expenseId: string | null,
  _prev: ExpenseFormState,
  formData: FormData,
): Promise<ExpenseFormState> {
  const field = (k: string) => String(formData.get(k) ?? "").trim();
  const r = await saveCore(groupId, expenseId, formData, { base: field("base") || null, clientId: field("client_id") || null, again: field("again") === "1" });
  if ("error" in r) return { error: r.error };
  if ("later" in r) return { error: "Couldn't reach the database just now, so this may not be saved. Try again in a moment." };
  if ("gone" in r) return { error: "Someone deleted this expense, so there is nothing to change anymore." };
  if ("conflict" in r) {
    const c = r.conflict;
    return { error: `Not saved: it was changed since you opened it. It is now “${c.description}”, ${formatMoney(c.amount_cents, c.currency)}. Reload the page to start from that one.`, conflict: c };
  }
  const target = expenseId || r.receiptFailed ? `/groups/${groupId}/expenses/${r.savedId}` : `/groups/${groupId}`;
  go(r.receiptFailed ? `${target}?receipt=failed` : target);
}

// Offline (Brian, 2026-12-20): an expense added or edited with no connection is kept on the phone and sent here once
// it's back online. An edit carries the expense's updated_at from when it was opened: if someone else changed the
// expense since, nothing is saved and both versions come back so the person picks one (never overwritten on its own).
// "Keep mine" sends it again with the updated_at of the version that was shown, so a third change is never missed.
export type ReplayResult = { ok: true; id: string } | Exclude<SaveResult, { savedId: string }>;

export async function replayExpense(
  groupId: string,
  expenseId: string | null,
  base: string | null,
  entries: [string, string][],
  who: { clientId?: string; userId?: string } | boolean,
): Promise<ReplayResult> {
  const formData = new FormData();
  for (const [k, v] of entries) if (k !== "receipt") formData.append(k, v);
  const { clientId = null, userId } = typeof who === "object" && who ? who : {}; // a page from before 2026-12-22 sent true/false
  const r = await saveCore(groupId, expenseId, formData, { base, clientId, userId, again: true });
  return "savedId" in r ? { ok: true, id: r.savedId } : r;
}

async function saveCore(
  groupId: string,
  expenseId: string | null,
  formData: FormData,
  opts: { base: string | null; clientId: string | null; userId?: string; again: boolean },
): Promise<Exclude<SaveResult, { savedId: string }> | { savedId: string; receiptFailed: boolean }> {
  const receipt = formData.get("receipt");
  const file = receipt instanceof File && receipt.size > 0 ? receipt : null;
  if (file && !RECEIPT_TYPES[file.type]) return { error: "Receipts must be a JPG, PNG, WebP, GIF, or PDF." };
  if (file && file.size > MAX_RECEIPT_BYTES) return { error: "Receipt is too large (4 MB max)." };

  const supabase = await createClient();
  const fields = new Map([...formData].filter((e): e is [string, string] => typeof e[1] === "string"));
  const saved = await saveExpenseCore(supabase, { groupId, expenseId, ...opts }, fields);
  if (!("savedId" in saved)) return saved;
  const { savedId } = saved;

  // Receipt changes happen after the expense is saved, so a storage hiccup never loses the expense.
  let receiptFailed = false;
  if (file || formData.get("remove_receipt") === "on") {
    const { data: row } = await supabase.from("expenses").select("receipt_path").eq("id", savedId).single();
    let newPath: string | null = null;
    if (file) {
      newPath = `${groupId}/${savedId}/${crypto.randomUUID()}.${RECEIPT_TYPES[file.type]}`;
      const { error: upErr } = await supabase.storage.from("receipts").upload(newPath, file, { contentType: file.type });
      if (upErr) {
        receiptFailed = true;
        newPath = null;
      }
    }
    if (!receiptFailed) {
      const { error: linkErr } = await supabase.from("expenses").update({ receipt_path: newPath }).eq("id", savedId);
      // Not linked: the old photo is still the expense's, so it stays, and the new one goes.
      if (linkErr) receiptFailed = true;
      const unused = linkErr ? newPath : row?.receipt_path;
      if (unused) await supabase.storage.from("receipts").remove([unused]);
    }
  }

  return { savedId, receiptFailed };
}

export async function deleteExpense(groupId: string, expenseId: string): Promise<FormState> {
  const supabase = await createClient();
  const { data: row } = await supabase.from("expenses").select("receipt_path, paid_by, expense_splits(user_id)").eq("id", expenseId).maybeSingle();
  const left = row && (await whoLeft(supabase, groupId, [row.paid_by, ...row.expense_splits.map((s) => s.user_id)]));
  if (left) return { error: cantDeleteMessage("expense", left.names, left.handOver), left: left.handOver };
  const { data, error } = await supabase.from("expenses").delete().eq("id", expenseId).eq("group_id", groupId).select("id");
  if (error) return { error: error.message };
  if (!data?.length) return { error: "Expense not found." };
  if (row?.receipt_path) await supabase.storage.from("receipts").remove([row.receipt_path]);
  go(`/groups/${groupId}?deleted=expense`);
}

export async function stopRepeating(groupId: string, expenseId: string): Promise<FormState> {
  const supabase = await createClient();
  // stop_repeating (migration 20261222100000) also works when the payer already left the group; without it, the direct way.
  const rpc = await supabase.rpc("stop_repeating", { eid: expenseId });
  if (rpc.error?.code === "PGRST202") {
    const { data, error } = await supabase
      .from("expenses")
      .update({ repeat_interval: "none", repeat_anchor: null, updated_at: new Date().toISOString() })
      .eq("id", expenseId)
      .eq("group_id", groupId)
      .select("id");
    if (error?.code === "42501") return { error: "The person who paid for this left the group, so it can't be stopped here. Delete it to stop the copies." };
    if (error) return { error: error.message };
    if (!data?.length) return { error: "Expense not found." };
  } else if (rpc.error) {
    return { error: rpc.error.message };
  } else if (!rpc.data) {
    return { error: "Expense not found." };
  }
  go(`/groups/${groupId}/expenses/${expenseId}?stopped=1`);
}

export async function addComment(groupId: string, expenseId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const body = String(formData.get("body") ?? "").trim();
  if (!body) return { error: "Write a comment first." };
  if (body.length > 1000) return { error: "Comment is too long." };
  const supabase = await createClient();
  const { error } = await supabase.from("expense_comments").insert({ expense_id: expenseId, group_id: groupId, body });
  if (error) return { error: error.code === "42501" ? "You can't comment in this group." : error.message };
  go(`/groups/${groupId}/expenses/${expenseId}#comments`);
}

export async function deleteComment(groupId: string, expenseId: string, commentId: string): Promise<FormState> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("expense_comments").delete().eq("id", commentId).select("id");
  if (error) return { error: error.message };
  if (!data?.length) return { error: "You can only delete your own comments." };
  go(`/groups/${groupId}/expenses/${expenseId}#comments`);
}
