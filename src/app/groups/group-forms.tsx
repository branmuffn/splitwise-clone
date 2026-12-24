"use client";

import { useRef, useState } from "react";
import { createGroup, joinGroup } from "./actions";
import { Sheet } from "@/components/sheet";
import { Button, Card, FormMessage, Input, Label, Select } from "@/components/ui";
import { useSafeAction } from "@/components/use-safe-action";
import { CURRENCIES, currencyLabel } from "@/lib/money";

export function CreateGroupForm({ defaultCurrency }: { defaultCurrency: string }) {
  const { state, formAction: action, pending, submit } = useSafeAction(createGroup);
  return (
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
      <Button type="submit" disabled={pending} className="min-h-11 w-full">
        {pending ? "Creating…" : "Create group"}
      </Button>
    </form>
  );
}

export function JoinGroupForm({ variant }: { variant?: "primary" | "secondary" }) {
  const { state, formAction: action, pending, submit } = useSafeAction(joinGroup);
  return (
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
      <Button type="submit" variant={variant} disabled={pending} className="min-h-11 w-full">
        {pending ? "Joining…" : "Join group"}
      </Button>
    </form>
  );
}

// No groups yet: both ways to begin stand open on the page (Brian, 2026-12-16).
export function FirstGroup({ defaultCurrency }: { defaultCurrency: string }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 sm:items-start">
      <Card>
        <h2 className="mb-3 font-semibold">Start a new group</h2>
        <CreateGroupForm defaultCurrency={defaultCurrency} />
      </Card>
      <Card>
        <h2 className="mb-3 font-semibold">Join with a code</h2>
        <JoinGroupForm variant="secondary" />
      </Card>
    </div>
  );
}

// After that they are rare, so both sit in one pop-up behind one button beside the greeting (P3, 2026-12-24).
export function NewGroupButton({ defaultCurrency }: { defaultCurrency: string }) {
  const sheet = useRef<HTMLDialogElement>(null);
  const [joining, setJoining] = useState(false);
  // With a mouse and keyboard the first field is ready to type in. On a phone that would open the keyboard at once, so the
  // title gets the focus there (Firefox would pick the cross).
  const ready = (id: string) => {
    const fine = window.matchMedia("(pointer: fine)").matches;
    requestAnimationFrame(() => (fine ? document.getElementById(id) : sheet.current?.querySelector("h2"))?.focus());
  };
  return (
    <>
      <Button
        type="button"
        aria-haspopup="dialog"
        className="min-h-11 shrink-0"
        onClick={() => { setJoining(false); sheet.current?.showModal(); ready("group-name"); }}
      >
        + New group
      </Button>
      <Sheet ref={sheet} title={joining ? "Join with a code" : "New group"}>
        <div hidden={joining}><CreateGroupForm defaultCurrency={defaultCurrency} /></div>
        <div hidden={!joining}><JoinGroupForm /></div>
        <div className="-mx-5 mt-4 border-t border-gray-100 px-5 pt-2 text-center">
          <button
            type="button"
            className="min-h-11 rounded-lg px-3 text-sm font-semibold text-brand-600 hover:underline"
            onClick={() => { setJoining(!joining); ready(joining ? "group-name" : "join-code"); }}
          >
            {joining ? "Start a new group instead" : "Got a code? Join a group"}
          </button>
        </div>
      </Sheet>
    </>
  );
}
