"use client";

import { useRef } from "react";
import type { FormState } from "@/app/auth/actions";
import { ConfirmSheet } from "./confirm-sheet";
import { Button } from "./ui";
import { useSafeAction } from "./use-safe-action";

// A one-button form for a server action, with optional confirm and inline error.
// SP-02 (2026-11-27): the confirm is the app's own small sheet (the question, Cancel and the action's own label), not
// the browser's "split-tea.vercel.app says… OK / Cancel" box. Esc, a tap outside or Cancel closes it; without
// JavaScript the form still posts as before.
// ST-15 (2026-12-08): `label` names the button for screen readers when the visible word alone ("Delete", "Remove") is
// ambiguous. It must start with the visible word. It's an aria-label, not hidden text, so the button's text (which the
// e2e tests match exactly) is unchanged.
export function ActionButton({
  action,
  children,
  label,
  pendingText = "Working…",
  confirmText,
  variant = "secondary",
  className = "",
  ifLeft,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  children: React.ReactNode;
  label?: string;
  pendingText?: string;
  confirmText?: string;
  variant?: "primary" | "secondary" | "danger" | "ghost";
  className?: string;
  // Shown when the action was refused because someone who left is on it ("Hand over", 2026-12-25).
  ifLeft?: React.ReactNode;
}) {
  const { state, formAction, pending, submit } = useSafeAction(action);
  const form = useRef<HTMLFormElement>(null);
  const ask = useRef<HTMLDialogElement>(null);
  const confirmed = useRef(false);
  return (
    <>
    <form
      ref={form}
      action={formAction}
      onSubmit={(e) => {
        if (confirmText && !confirmed.current) {
          e.preventDefault();
          return ask.current?.showModal();
        }
        confirmed.current = false;
        submit(e);
      }}
      className="inline-flex flex-col items-start gap-1"
    >
      <Button type="submit" variant={variant} disabled={pending} className={className} aria-label={pending ? undefined : label}>
        {pending ? pendingText : children}
      </Button>
      {state?.error && <span role="alert" className="text-xs text-red-600">{state.error}</span>}
      {confirmText && (
        <ConfirmSheet
          ref={ask}
          question={confirmText}
          yes={children}
          danger={variant === "danger"}
          onYes={() => {
            confirmed.current = true;
            form.current?.requestSubmit();
          }}
        />
      )}
    </form>
    {state?.left && ifLeft}
    </>
  );
}
