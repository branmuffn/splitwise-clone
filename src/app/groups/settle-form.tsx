"use client";

import { useEffect, useState } from "react";
import type { FormState } from "@/app/auth/actions";
import { Button, FoldCard, FormMessage, Input, Label, Select } from "@/components/ui";
import { useSafeAction } from "@/components/use-safe-action";
import { CURRENCIES, currencyLabel } from "@/lib/money";

type Member = { id: string; name: string };

// Computers start with the form open. Before the page is drawn, so it never jumps open. It stands inside the form: the server may
// send the form a moment after the rest of the page, and a script in the page itself then found nothing to open (2026-12-24).
const OPEN_WIDE = `if(matchMedia("(min-width:64rem)").matches)document.querySelectorAll("[data-settle-form] details").forEach(function(d){d.open=true})`;

export function SettleForm({
  action: recordAction,
  members,
  currentUserId,
  defaults,
  open: startOpen,
}: {
  // recordPayment bound to the group id in the Server Component (see ExpenseForm).
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  members: Member[];
  currentUserId: string;
  defaults: { from: string; to: string; amount: string; currency: string; date: string };
  open: boolean;
}) {
  const { state, formAction: action, pending, submit } = useSafeAction(recordAction);
  // Folded until it is needed (P4, 2026-12-24): most payments are one tap in the list above. With an error it stays open.
  // Computers have room for it beside the list, so there it starts open (P8; the script below opens it before it is drawn).
  const [open, setOpen] = useState(() => startOpen || Boolean(state?.error) || (typeof window !== "undefined" && window.matchMedia("(min-width: 64rem)").matches));
  const [date, setDate] = useState(defaults.date);
  useEffect(() => {
    const d = new Date();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- needs the browser's timezone
    setDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
  }, []);
  const label = (m: Member) => (m.id === currentUserId ? `${m.name} (you)` : m.name);

  return (
    <form action={action} onSubmit={submit} data-settle-form>
      <FoldCard title="Record a different payment" open={open} onOpen={setOpen}>
        {/* Stacked on phones so a long name ("Alex (you)") is never cut off by the dropdown arrow (Brian, 2026-12-18). */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_auto_1fr] sm:items-end sm:gap-2">
          <div>
            <Label htmlFor="from_user">Who paid</Label>
            <Select id="from_user" name="from_user" defaultValue={defaults.from}>
              {members.map((m) => <option key={m.id} value={m.id}>{label(m)}</option>)}
            </Select>
          </div>
          <span aria-hidden className="hidden pb-3 text-gray-400 sm:block">→</span>
          <div>
            <Label htmlFor="to_user">Paid to</Label>
            <Select id="to_user" name="to_user" defaultValue={defaults.to}>
              {members.map((m) => <option key={m.id} value={m.id}>{label(m)}</option>)}
            </Select>
          </div>
        </div>
        <div className="grid grid-cols-[1fr_auto] gap-3">
          <div>
            <Label htmlFor="amount">Amount</Label>
            <Input id="amount" name="amount" inputMode="decimal" placeholder="0.00" defaultValue={defaults.amount} required />
          </div>
          <div>
            <Label htmlFor="currency">Currency</Label>
            <Select id="currency" name="currency" defaultValue={defaults.currency} className="w-28">
              {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{currencyLabel(c.code, "short")}</option>)}
            </Select>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="paid_on">Date</Label>
            <Input id="paid_on" name="paid_on" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </div>
          <div>
            <Label htmlFor="note">Note (optional)</Label>
            <Input id="note" name="note" placeholder="e.g. Venmo" maxLength={200} />
          </div>
        </div>
        <p className="text-xs text-gray-500">
          This only records that money changed hands outside the app. No real payment is made.
        </p>
        <FormMessage state={state} />
        <Button type="submit" disabled={pending} className="w-full">
          {pending ? "Saving…" : "Record payment"}
        </Button>
      </FoldCard>
      <script dangerouslySetInnerHTML={{ __html: OPEN_WIDE }} />
    </form>
  );
}

// Second look point 4 (2026-12-16): one tap records a suggested payment ("You pay Sam $20.00" -> Mark as paid). It posts
// the same fields as the form above to the same recordPayment action, dated today in the viewer's own timezone.
export function MarkPaidButton({
  action: recordAction,
  payment,
  label,
  parts,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  payment: { from: string; to: string; amount: string; currency: string; date: string };
  label: string;
  // One-currency settle (Brian 12-18, 2b): the pair's debts in their own currencies, recorded together.
  parts?: { from: string; to: string; cents: number; currency: string }[];
}) {
  const { state, formAction: action, pending, submit } = useSafeAction(recordAction);
  const [date, setDate] = useState(payment.date);
  useEffect(() => {
    const d = new Date();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- needs the browser's timezone
    setDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
  }, []);
  return (
    <form action={action} onSubmit={submit} className="inline-flex flex-col items-end gap-1">
      <input type="hidden" name="from_user" value={payment.from} />
      <input type="hidden" name="to_user" value={payment.to} />
      <input type="hidden" name="amount" value={payment.amount} />
      <input type="hidden" name="currency" value={payment.currency} />
      <input type="hidden" name="paid_on" value={date} />
      <input type="hidden" name="note" value="" />
      <input type="hidden" name="suggested" value="1" />
      {parts && <input type="hidden" name="parts" value={JSON.stringify(parts)} />}
      <Button type="submit" variant="secondary" disabled={pending} aria-label={pending ? undefined : label} className="max-sm:px-3.5">
        {pending ? "Saving…" : "Mark as paid"}
      </Button>
      {state?.error && <span role="alert" className="max-w-56 text-right text-xs text-red-600">{state.error}</span>}
    </form>
  );
}
