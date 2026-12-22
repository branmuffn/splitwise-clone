"use client";

import { unstable_isUnrecognizedActionError, unstable_rethrow } from "next/navigation";
import { startTransition, useActionState, useCallback, useRef, useState, useTransition } from "react";
import { requestFormReset } from "react-dom";
import type { FormState } from "@/app/auth/actions";
import { markChanged } from "@/lib/kept-pages";
import { isNetworkError } from "@/lib/net-errors";
import { isOffline } from "@/lib/offline-queue";

// Every form that saves something uses this (review 2026-12-21, H8). Before, a save that couldn't reach the site replaced
// the whole page with "This page couldn't load" and what was typed was gone. Now the form stays as it is and says what
// happened, in words that are true: a request that got lost on the way back may have been saved.
//
//   const { state, formAction, submit, pending } = useSafeAction(action);
//   <form action={formAction} onSubmit={submit}>
//
// `action` stays on the form, so it still works without JavaScript (never .bind() or wrap the server action, see CLAUDE.md).
export const LOST = {
  offline: "No connection. Nothing was saved. Try again when you're back online.",
  dropped: "The connection dropped. Check if this was saved before you try again.",
  old: "Split Tea was updated. Reload the page, then try again.",
  other: "Something went wrong. Check if this was saved before you try again.",
};

type Options = {
  // Nothing got through, or this page is from before an update. Return true when it's taken care of (kept on the phone).
  onLost?: (formData: FormData) => boolean;
  // It worked (also when the action moves to another page).
  onDone?: () => void;
};

export function useSafeSubmit<S extends FormState>(call: (formData: FormData) => Promise<S>, { onLost, onDone }: Options = {}) {
  const [answer, setAnswer] = useState<{ state: S } | null>(null);
  const [pending, start] = useTransition();
  const busy = useRef(false);

  const run = useCallback((formData: FormData, form?: HTMLFormElement) => {
    if (busy.current) return; // a second tap before the button turned grey
    busy.current = true;
    const known = isOffline();
    start(async () => {
      let state: S;
      try {
        state = await call(formData);
      } catch (e) {
        try {
          unstable_rethrow(e); // a redirect: it worked, and Next takes over from here
        } catch (redirect) {
          markChanged();
          onDone?.();
          throw redirect;
        }
        const lost = isNetworkError(e), old = unstable_isUnrecognizedActionError(e);
        busy.current = false;
        if ((lost || old) && onLost?.(formData)) return;
        if (!lost && !old) console.error(e);
        state = { error: old ? LOST.old : lost ? (known ? LOST.offline : LOST.dropped) : LOST.other } as S;
        startTransition(() => setAnswer({ state }));
        return;
      }
      busy.current = false;
      startTransition(() => {
        setAnswer({ state });
        // As React does after a form action, but only when it worked: after an error, what was typed stays.
        if (form && !state?.error) requestFormReset(form);
      });
      if (!state?.error) { markChanged(); onDone?.(); }
    });
  }, [call, onLost, onDone]);

  const submit = useCallback((ev: React.FormEvent<HTMLFormElement>) => {
    if (ev.defaultPrevented) return;
    ev.preventDefault();
    run(new FormData(ev.currentTarget), ev.currentTarget);
  }, [run]);

  return { answer, pending, submit, run, setAnswer };
}

export function useSafeAction<S extends FormState>(action: (prev: S, formData: FormData) => Promise<S>, options?: Options) {
  // For a post without JavaScript, or before the page has loaded it.
  const [posted, formAction, posting] = useActionState(action as (prev: Awaited<S>, formData: FormData) => Promise<S>, undefined as Awaited<S>);
  const call = useCallback((formData: FormData) => action(undefined as S, formData), [action]);
  const { answer, pending, submit, run, setAnswer } = useSafeSubmit<S>(call, options);
  return { state: (answer ? answer.state : posted) as S, formAction, pending: pending || posting, submit, run, setAnswer };
}
