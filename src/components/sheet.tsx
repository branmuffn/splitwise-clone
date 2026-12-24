"use client";

import { useId } from "react";
import { Icon } from "./ui";

// A pop-up with a form in it: from the bottom on phones, in the middle on larger screens (P3, 2026-12-24). Closes with Esc,
// a tap outside or the cross. Open it with ref.current.showModal(). The title gets the focus first, so it is read out and
// the phone's keyboard stays down until a field is tapped.
export function Sheet({ ref, title, children }: { ref: React.RefObject<HTMLDialogElement | null>; title: string; children: React.ReactNode }) {
  const titleId = useId();
  const close = () => ref.current?.close();
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) close(); // a tap on the dimmed area outside
      }}
      className="m-auto max-h-[calc(100%-2rem)] w-[min(26rem,calc(100vw-2rem))] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-surface p-0 text-[var(--app-text)] shadow-xl backdrop:bg-black/50 max-sm:mx-0 max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0"
    >
      <div className="px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id={titleId} tabIndex={-1} className="text-lg font-semibold outline-none">{title}</h2>
          <button type="button" onClick={close} aria-label="Close" className="-mr-3 grid h-11 w-11 place-items-center rounded-lg text-gray-600 hover:bg-gray-100">
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
