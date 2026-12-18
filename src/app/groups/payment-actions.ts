"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { decimalsHint, isCurrency, parseAmount, shownCode } from "@/lib/money";
import type { FormState } from "@/app/auth/actions";

export async function recordPayment(groupId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const get = (k: string) => String(formData.get(k) ?? "").trim();
  const from = get("from_user");
  const to = get("to_user");
  const currency = get("currency");
  const note = get("note");
  const date = get("paid_on");

  if (!from || !to) return { error: "Choose who paid and who received." };
  if (from === to) return { error: "Payer and recipient must be different people." };
  if (!isCurrency(currency)) return { error: "Choose a currency." };
  const amount = parseAmount(get("amount"), currency);
  if (amount === null) return { error: `Enter a valid amount${decimalsHint(currency)}.` };
  if (note.length > 200) return { error: "Note is too long." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "Choose a date." };

  // Brian 12-18 (2b): a one-currency "Mark as paid" sends the pair's debts in their own currencies ("parts"), so each
  // currency settles to exactly zero and no cents come back when rates move. All parts go in one insert.
  let rows = [{ from_user: from, to_user: to, amount_cents: amount, currency, note: note || null }];
  const partsRaw = get("parts");
  if (partsRaw) {
    let parts: unknown;
    try {
      parts = JSON.parse(partsRaw);
    } catch {
      return { error: "Couldn't read this payment. Reload the page and try again." };
    }
    const ok = (p: unknown): p is { from: string; to: string; cents: number; currency: string } => {
      const q = p as Record<string, unknown>;
      return !!q && typeof q.from === "string" && typeof q.to === "string" && q.from !== q.to &&
        [from, to].includes(q.from) && [from, to].includes(q.to) && isCurrency(String(q.currency)) &&
        Number.isSafeInteger(q.cents) && (q.cents as number) > 0;
    };
    if (!Array.isArray(parts) || parts.length === 0 || parts.length > 20 || !parts.every(ok)) {
      return { error: "Couldn't read this payment. Reload the page and try again." };
    }
    const settledIn = `Part of settling up in ${shownCode(currency)}`;
    rows = parts.map((p) => ({ from_user: p.from, to_user: p.to, amount_cents: p.cents, currency: p.currency, note: note || settledIn }));
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("payments")
    .insert(rows.map((r) => ({ ...r, group_id: groupId, paid_on: date })));
  if (error) {
    return { error: error.code === "42501" ? "Both people must be members of this group." : error.message };
  }
  redirect(`/groups/${groupId}?paid=1`);
}

export async function deletePayment(groupId: string, paymentId: string): Promise<FormState> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("payments").delete().eq("id", paymentId).eq("group_id", groupId).select("id");
  if (error) return { error: error.message };
  if (!data?.length) return { error: "Payment not found." };
  redirect(`/groups/${groupId}?deleted=payment`);
}
