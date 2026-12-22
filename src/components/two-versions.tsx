"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { formatMoney, parseAmount } from "@/lib/money";
import type { ExpenseVersion } from "@/lib/save-expense";

export function when(ms: number) {
  const d = new Date(ms), t = new Date();
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === t.toDateString() ? time : `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
}
function money(amount: string, currency: string) {
  const c = parseAmount(amount, currency);
  return c === null ? `${amount} ${currency}` : formatMoney(c, currency);
}

function Different({ what }: { what?: string[] }) {
  return what?.length ? <p className="mt-1.5 inline-block break-words rounded-md bg-brand-50 px-2 py-1 text-xs font-semibold text-brand-700">Different: {what.join(" · ")}</p> : null;
}

// Two versions of one expense: the person picks (Brian's rule, 2026-12-20: never overwritten on its own). Used by the
// offline strip and, since 2026-12-22, by a normal save that clashes. A tap outside or Esc leaves it undecided.
export function TwoVersions({ mine, theirs, offline, onPick, onLater }: {
  mine: { description: string; amount: string; currency: string; at: number };
  theirs: ExpenseVersion;
  offline: boolean;
  onPick: (mine: boolean) => void;
  onLater: () => void;
}) {
  const later = useRef(onLater);
  useEffect(() => { later.current = onLater; });
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") later.current(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);
  // Portal: inside the sticky header the sheet would sit under the round + button (the header is its own layer)
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={onLater} data-clash>
      <div role="dialog" aria-modal="true" aria-labelledby="clash-title" className="w-full max-w-md rounded-t-2xl bg-surface p-4 text-gray-900 shadow-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <h2 id="clash-title" className="text-lg font-semibold">Two versions of “{mine.description || theirs.description}”</h2>
        <p className="mt-1 text-sm text-gray-600">
          {offline ? "You changed it while offline, and it was changed somewhere else too." : "It was changed somewhere else while you had it open."} Pick the one to keep.
        </p>
        <div className="mt-3 space-y-2">
          <div className="rounded-xl border-2 border-gray-200 p-3">
            <p className="text-xs text-gray-500">Your change{offline ? " (offline)" : ""} · {when(mine.at)}</p>
            <p className="text-xl font-bold">{money(mine.amount, mine.currency)}</p>
            <p className="text-sm text-gray-700">{mine.description}</p>
            <Different what={theirs.diff?.mine} />
          </div>
          <div className="rounded-xl border-2 border-gray-200 p-3">
            <p className="text-xs text-gray-500">Saved version · {when(new Date(theirs.updated_at).getTime())}</p>
            <p className="text-xl font-bold">{formatMoney(theirs.amount_cents, theirs.currency)}</p>
            <p className="text-sm text-gray-700">{theirs.description}</p>
            <Different what={theirs.diff?.theirs} />
          </div>
        </div>
        <div className="mt-4 flex gap-2">
          <button type="button" className="flex-1 rounded-xl bg-brand-500 py-3 font-semibold text-white" onClick={() => onPick(true)}>Keep mine</button>
          <button type="button" className="flex-1 rounded-xl border-2 border-gray-300 py-3 font-semibold" onClick={() => onPick(false)}>Keep the saved one</button>
        </div>
        <p className="mt-2 text-center text-xs text-gray-500">
          {offline ? "Not sure yet? Tap outside; you'll be asked again in 10 minutes." : "Not sure yet? Tap outside; nothing is saved until you pick."}
        </p>
      </div>
    </div>,
    document.body,
  );
}
