"use client";

import { useEffect, useRef, useState } from "react";
import { signOut } from "@/app/auth/actions";
import { forgetPages } from "@/lib/kept-pages";
import { myQueue, removeFromQueue } from "@/lib/offline-queue";
import { ConfirmSheet } from "./confirm-sheet";
import { useSafeSubmit } from "./use-safe-action";

// Every Sign out button (review 2026-12-21, M5): deletes the pages this phone kept, and asks first when expenses are still
// waiting to send. `forever`: an account with no way back in (demo, name-only), so its waiting expenses go too.
export function SignOutForm({ children, next, className, forever = false }: { children: React.ReactNode; next?: "/signup"; className?: string; forever?: boolean }) {
  const [waiting, setWaiting] = useState(0);
  const form = useRef<HTMLFormElement>(null), ask = useRef<HTMLDialogElement>(null), sure = useRef(false);
  const { answer, pending, submit } = useSafeSubmit<{ error?: string } | undefined>(signOut as (formData: FormData) => Promise<undefined>, {
    onDone: () => {
      if (forever) for (const x of myQueue()) removeFromQueue(x.id);
      void forgetPages();
    },
  });
  const open = () => { if (ask.current && !ask.current.open) ask.current.showModal(); };
  useEffect(open, [waiting]); // the sheet is only on the page once something is waiting
  const many = waiting === 1 ? "1 change is" : `${waiting} changes are`;
  return (
    <form
      ref={form}
      action={signOut}
      className={className}
      onSubmit={(e) => {
        const n = sure.current ? 0 : myQueue().length;
        sure.current = false;
        if (!n) return submit(e);
        e.preventDefault();
        setWaiting(n);
        open();
      }}
    >
      {next && <input type="hidden" name="next" value={next} />}
      <fieldset disabled={pending} className="contents">{children}</fieldset>
      {answer?.state?.error && <span role="alert" className="block text-xs">{answer.state.error}</span>}
      {waiting > 0 && <ConfirmSheet
        ref={ask}
        question={forever
          ? `${many} still waiting to send from this phone. If you sign out now, ${waiting === 1 ? "it is" : "they are"} lost.`
          : `${many} still waiting to send from this phone. ${waiting === 1 ? "It stays" : "They stay"} here and ${waiting === 1 ? "is" : "are"} sent after you sign in again.`}
        yes="Sign out"
        danger={forever}
        onYes={() => {
          sure.current = true;
          form.current?.requestSubmit();
        }}
      />}
    </form>
  );
}
