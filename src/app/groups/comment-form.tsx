"use client";

import type { FormState } from "@/app/auth/actions";
import { Button, FormMessage, Textarea } from "@/components/ui";
import { useSafeAction } from "@/components/use-safe-action";

// addComment is bound to (groupId, expenseId) in the Server Component.
export function CommentForm({ action }: { action: (prev: FormState, formData: FormData) => Promise<FormState> }) {
  const { state, formAction, pending, submit } = useSafeAction(action);
  return (
    <form action={formAction} onSubmit={submit} className="space-y-2">
      <Textarea name="body" rows={2} maxLength={1000} placeholder="Add a comment…" aria-label="Comment" required />
      <FormMessage state={state} />
      <Button type="submit" disabled={pending} className="px-3 py-2">{pending ? "Posting…" : "Post comment"}</Button>
    </form>
  );
}
