"use client";

import type { FormState } from "@/app/auth/actions";
import { Button, FormMessage, Input, Label, Select } from "@/components/ui";
import { useSafeAction } from "@/components/use-safe-action";
import { CURRENCIES, currencyLabel } from "@/lib/money";

export function GroupSettingsForm({
  action: saveAction,
  name,
  currency,
  simplify,
}: {
  // updateGroupSettings bound to the group id in the Server Component (see ExpenseForm).
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  name: string;
  currency: string;
  simplify: boolean;
}) {
  const { state, formAction: action, pending, submit } = useSafeAction(saveAction);
  return (
    <form action={action} onSubmit={submit} className="space-y-4">
      <div>
        <Label htmlFor="name">Group name</Label>
        <Input id="name" name="name" defaultValue={name} maxLength={80} required />
      </div>
      <div>
        <Label htmlFor="currency">Default currency</Label>
        <Select id="currency" name="currency" defaultValue={currency}>
          {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{currencyLabel(c.code)}</option>)}
        </Select>
      </div>
      <label className="flex items-start gap-3">
        <input type="checkbox" name="simplify_debts" defaultChecked={simplify} className="mt-1 h-5 w-5 accent-brand-500" />
        <span>
          <span className="font-medium">Simplify group debts</span>
          <span className="block text-sm text-gray-500">
            Combine debts so the group needs fewer payments. For example, if Ann owes Ben and Ben owes Cal, Ann pays Cal directly.
          </span>
        </span>
      </label>
      <FormMessage state={state} />
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save settings"}</Button>
    </form>
  );
}

// "Add someone who isn't here yet" (stand-ins, 2026-11-15). addStandIn is bound to the group in the Server Component.
// Second look point 1 (2026-12-16): the same form sits in the group page's "Who are you splitting with?" card while the
// group is just you. There `back="group"` brings you back to the group page after adding someone.
export function AddStandInForm({
  action: addAction,
  back,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  back?: "group";
}) {
  const { state, formAction: action, pending, submit } = useSafeAction(addAction);
  return (
    <form action={action} onSubmit={submit} className="space-y-2" id="add-person">
      {back && <input type="hidden" name="back" value={back} />}
      <Label htmlFor="standin-name">{back ? "Add someone by name" : <>Add someone who isn&apos;t here yet</>}</Label>
      <div className="flex gap-2">
        <Input id="standin-name" name="name" placeholder="Their name, e.g. Sam" maxLength={60} required />
        <Button type="submit" variant="secondary" disabled={pending} className="shrink-0">{pending ? "Adding…" : "+ Add"}</Button>
      </div>
      <FormMessage state={state} />
      <p className="text-xs text-gray-500">
        {back
          ? "They don't need an account yet. When they open the invite link, they pick their name."
          : "They show up everywhere a member does: paid by, split between, settle up. When they open the invite link they pick their name and everything logged for them becomes theirs."}
      </p>
    </form>
  );
}
