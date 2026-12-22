"use client";

import { addEmail, changePassword, updateProfile } from "./actions";
import { Button, FormMessage, Input, Label, Select } from "@/components/ui";
import { useSafeAction } from "@/components/use-safe-action";
import { CURRENCIES, currencyLabel } from "@/lib/money";

export function ProfileForm({ name, currency }: { name: string; currency: string }) {
  const { state, formAction: action, pending, submit } = useSafeAction(updateProfile);
  return (
    <form action={action} onSubmit={submit} className="space-y-4">
      <div>
        <Label htmlFor="name">Display name</Label>
        <Input id="name" name="name" defaultValue={name} maxLength={60} autoComplete="nickname" required />
      </div>
      <div>
        <Label htmlFor="currency">Default currency for new groups</Label>
        <Select id="currency" name="currency" defaultValue={currency}>
          {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{currencyLabel(c.code)}</option>)}
        </Select>
      </div>
      <FormMessage state={state} />
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save profile"}</Button>
    </form>
  );
}

export function PasswordForm({ next = "" }: { next?: string }) {
  const { state, formAction: action, pending, submit } = useSafeAction(changePassword);
  return (
    <form action={action} onSubmit={submit} className="space-y-4">
      <input type="hidden" name="next" value={next} />
      <div>
        <Label htmlFor="password">New password</Label>
        <Input id="password" name="password" type="password" autoComplete="new-password" minLength={6} required />
      </div>
      <div>
        <Label htmlFor="confirm">Confirm new password</Label>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={6} required />
      </div>
      <FormMessage state={state} />
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Update password"}</Button>
    </form>
  );
}

// Name-only account -> email account (keeps every group and expense).
export function AddEmailForm() {
  const { state, formAction: action, pending, submit } = useSafeAction(addEmail);
  return (
    <form action={action} onSubmit={submit} className="space-y-4">
      <div>
        <Label htmlFor="add-email-input">Email</Label>
        <Input id="add-email-input" name="email" type="email" autoComplete="email" required />
      </div>
      <div>
        <Label htmlFor="add-email-password">Choose a password</Label>
        <Input id="add-email-password" name="password" type="password" autoComplete="new-password" minLength={6} required />
      </div>
      <FormMessage state={state} />
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Add email"}</Button>
    </form>
  );
}
