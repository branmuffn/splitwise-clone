"use client";

import { useSafeSubmit } from "./use-safe-action";

// A plain one-button form in a Server Component ("Not now" on Home): stays put with no connection instead of crashing.
export function SafeForm({ action, children, className }: { action: (formData: FormData) => Promise<void>; children: React.ReactNode; className?: string }) {
  const { answer, pending, submit } = useSafeSubmit<{ error?: string } | undefined>(action as (formData: FormData) => Promise<undefined>);
  return (
    <form action={action} onSubmit={submit} className={className}>
      <fieldset disabled={pending} className="contents">{children}</fieldset>
      {answer?.state?.error && <span role="alert" className="block text-xs text-red-600">{answer.state.error}</span>}
    </form>
  );
}
