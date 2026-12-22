"use client";

import { startDemo } from "./actions";
import { Button, FormMessage } from "@/components/ui";
import { useSafeAction } from "@/components/use-safe-action";

// "Try the demo": one click creates a private sample account and signs you in.
export function DemoButton({ label = "✨ Try the demo (no sign-up)", caption = true }: { label?: string; caption?: boolean }) {
  const { state, formAction: action, pending, submit } = useSafeAction(startDemo);
  return (
    <form action={action} onSubmit={submit} className="space-y-2">
      <Button type="submit" variant="secondary" disabled={pending} className="w-full border-brand-500 text-brand-700 hover:bg-brand-50">
        {pending ? "Setting up your demo…" : label}
      </Button>
      {caption && (
        <p className="text-center text-xs text-gray-500">
          One click opens a private sample account with groups and expenses already filled in.
        </p>
      )}
      <FormMessage state={state} />
    </form>
  );
}
