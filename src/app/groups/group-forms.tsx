"use client";

import { createGroup, joinGroup } from "./actions";
import { Button, Card, FormMessage, Input, Label, Select } from "@/components/ui";
import { useSafeAction } from "@/components/use-safe-action";
import { CURRENCIES, currencyLabel } from "@/lib/money";

export function CreateGroupForm({ defaultCurrency }: { defaultCurrency: string }) {
  const { state, formAction: action, pending, submit } = useSafeAction(createGroup);
  return (
    <Card>
      <h2 className="mb-3 font-semibold">Start a new group</h2>
      <form action={action} onSubmit={submit} className="space-y-3">
        <div>
          <Label htmlFor="group-name">Group name</Label>
          <Input id="group-name" name="name" placeholder="e.g. Beach trip" maxLength={80} required />
        </div>
        <div>
          <Label htmlFor="group-currency">Default currency</Label>
          <Select id="group-currency" name="currency" defaultValue={defaultCurrency}>
            {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{currencyLabel(c.code)}</option>)}
          </Select>
        </div>
        <FormMessage state={state} />
        <Button type="submit" disabled={pending} className="w-full">
          {pending ? "Creating…" : "Create group"}
        </Button>
      </form>
    </Card>
  );
}

export function JoinGroupForm() {
  const { state, formAction: action, pending, submit } = useSafeAction(joinGroup);
  return (
    <Card>
      <h2 className="mb-3 font-semibold">Join with a code</h2>
      <form action={action} onSubmit={submit} className="space-y-3">
        <div>
          <Label htmlFor="join-code">Invite code</Label>
          <Input
            id="join-code"
            name="code"
            placeholder="ABCDE12345"
            maxLength={200}
            autoCapitalize="characters"
            autoComplete="off"
            className="font-mono uppercase tracking-widest"
            required
          />
        </div>
        <FormMessage state={state} />
        <Button type="submit" variant="secondary" disabled={pending} className="w-full">
          {pending ? "Joining…" : "Join group"}
        </Button>
      </form>
    </Card>
  );
}
