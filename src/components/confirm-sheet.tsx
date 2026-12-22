"use client";

import { useId } from "react";
import { Button } from "./ui";

// The app's own confirm (SP-02, 2026-11-27): the question, Cancel and the action's own label. Esc, a tap outside or Cancel
// closes it. Open it with ref.current.showModal(). ST-25: the question is its description, so it's read when it opens.
export function ConfirmSheet({ ref, question, yes, danger = false, onYes }: {
  ref: React.RefObject<HTMLDialogElement | null>;
  question: React.ReactNode;
  yes: React.ReactNode;
  danger?: boolean;
  onYes: () => void;
}) {
  const questionId = useId();
  const close = () => ref.current?.close();
  return (
    <dialog
      ref={ref}
      aria-label="Please confirm"
      aria-describedby={questionId}
      onClick={(e) => {
        if (e.target === e.currentTarget) close(); // a tap on the dimmed area outside
      }}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-0 text-[var(--app-text)] shadow-xl backdrop:bg-black/50"
    >
      <div className="p-5">
        <p id={questionId} className="text-base leading-relaxed">{question}</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={close} autoFocus>
            Cancel
          </Button>
          <Button type="button" variant={danger ? "danger" : "primary"} onClick={() => { close(); onYes(); }}>
            {yes}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
