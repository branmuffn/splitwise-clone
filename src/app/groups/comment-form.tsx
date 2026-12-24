"use client";

import { useRef, useState } from "react";
import type { FormState } from "@/app/auth/actions";
import { Avatar, Button, FormMessage, Textarea } from "@/components/ui";
import { useSafeAction } from "@/components/use-safe-action";

// addComment is bound to (groupId, expenseId) in the Server Component. The comment stands in the list at once, marked
// "Sending…", instead of after the trip to the site (2026-12-24). When it isn't saved it goes back into the box, with the reason.
export function CommentForm({ action, me }: { action: (prev: FormState, formData: FormData) => Promise<FormState>; me: { id: string; name: string } }) {
  const { state, formAction, pending, submit } = useSafeAction(action);
  const box = useRef<HTMLTextAreaElement>(null);
  const [sent, setSent] = useState("");
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        const text = box.current?.value.trim() ?? "";
        submit(e);
        setSent(text);
      }}
      className="space-y-2"
    >
      {pending && sent && (
        <div className="flex gap-3 pb-2">
          <Avatar name={me.name} id={me.id} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="text-xs text-gray-500"><span className="font-semibold text-gray-700">You</span> · Sending…</p>
            <p className="whitespace-pre-wrap break-words text-sm">{sent}</p>
          </div>
        </div>
      )}
      {/* Hidden, not emptied, while it is sent: after an error the words are still in it. */}
      <Textarea ref={box} name="body" rows={2} maxLength={1000} placeholder="Add a comment…" aria-label="Comment" required readOnly={pending} className={pending && sent ? "text-transparent caret-transparent" : ""} />
      <FormMessage state={state} />
      <Button type="submit" disabled={pending}>{pending ? "Posting…" : "Post comment"}</Button>
    </form>
  );
}
