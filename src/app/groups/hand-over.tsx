"use client";

import { useRef, useState } from "react";
import { Sheet } from "@/components/sheet";
import { Avatar, Button, FormMessage, Input } from "@/components/ui";
import { useSafeAction } from "@/components/use-safe-action";
import type { FormState } from "@/app/auth/actions";
import { firstName, moving } from "@/lib/hand-over";
import type { PersonWhoLeft } from "@/lib/group-data";

// "Hand over" (Brian, 2026-12-25): a button in Group settings and on an expense that can't be deleted. Both open the same
// sheet: choose someone in the group, or type a new name.
export function HandOver({ action, person, members, me, children, className }: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  person: PersonWhoLeft;
  members: { id: string; name: string }[];
  me: string;
  children: React.ReactNode;
  className?: string;
}) {
  const sheet = useRef<HTMLDialogElement>(null);
  const [to, setTo] = useState("");
  const [name, setName] = useState("");
  const { state, formAction, pending, submit } = useSafeAction(action, { onDone: () => sheet.current?.close() });
  const them = firstName(person.name);
  // Data from before 2026-12-24 can have someone who left with a debt: nobody can give that to someone else.
  const choices = person.settled ? members : members.filter((m) => m.id === me);
  const picked = to === "new" ? name.trim() : (choices.find((m) => m.id === to)?.name ?? "");
  const row = "flex min-h-14 cursor-pointer items-center gap-3 py-2";
  const radio = (value: string) => (
    <input type="radio" name="to" value={value} checked={to === value} onChange={() => setTo(value)} required className="h-6 w-6 shrink-0 accent-brand-600" />
  );
  return (
    <>
      <Button type="button" variant="secondary" className={className} aria-label={`Hand over: ${person.name}`} onClick={() => sheet.current?.showModal()}>
        {children}
      </Button>
      <Sheet ref={sheet} title={`Who takes over from ${them}?`}>
        <form action={formAction} onSubmit={submit}>
          <p className="mb-2 text-sm text-gray-600">
            {moving(person)} {person.settled ? `${them} was settled up, so nobody's balance changes.` : `${them} was not settled up, so only you can take this over. Their balance becomes yours.`}
          </p>
          <div className="divide-y divide-gray-100 border-t border-gray-100">
            {choices.map((m) => (
              <label key={m.id} className={row}>
                <Avatar name={m.name} id={m.id} />
                <span className="min-w-0 flex-1 break-words font-medium">{m.name}{m.id === me && <span className="text-gray-400"> (you)</span>}</span>
                {radio(m.id)}
              </label>
            ))}
            {person.settled && (
              <div>
                <label className={row}>
                  <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-600 text-sm font-semibold text-white">+</span>
                  <span className="flex-1 font-medium">Someone new</span>
                  {radio("new")}
                </label>
                {to === "new" && (
                  <div className="space-y-1.5 pb-3 pl-11">
                    <Input name="name" aria-label="Their name" placeholder="Their name, e.g. Taylor" maxLength={60} required value={name} onChange={(e) => setName(e.target.value)} />
                    <p className="text-xs text-gray-500">They don&apos;t need to have joined yet. When they open the invite link, they pick their name.</p>
                  </div>
                )}
              </div>
            )}
          </div>
          <FormMessage state={state} />
          <Button type="submit" disabled={pending || !picked} className="mt-3 w-full">
            <span className="min-w-0 break-words">{pending ? "Handing over…" : picked ? `Hand over to ${to === me ? "me" : picked}` : "Hand over"}</span>
          </Button>
          <p className="mt-2 text-center text-xs text-gray-500">This can&apos;t be undone.</p>
        </form>
      </Sheet>
    </>
  );
}
