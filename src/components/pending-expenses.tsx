"use client";

import { useSyncExternalStore } from "react";
import { formatMoney, parseAmount } from "@/lib/money";
import { isMine, QUEUE_EVENT, readQueue, removeFromQueue, type QueuedExpense } from "@/lib/offline-queue";

// Expenses added or edited offline (Brian, 2026-12-20), shown on the group page until they're sent: "⏳ will send".
// One the server refused shows why, with Discard. Only the signed-in person's own (H6, 2026-12-22).
const subscribe = (fn: () => void) => {
  window.addEventListener(QUEUE_EVENT, fn);
  window.addEventListener("storage", fn);
  return () => { window.removeEventListener(QUEUE_EVENT, fn); window.removeEventListener("storage", fn); };
};
let last = "", lastList: QueuedExpense[] = [];
const snapshot = () => {
  const raw = typeof localStorage === "undefined" ? "" : localStorage.getItem("st-off-queue") || "";
  if (raw !== last) { last = raw; lastList = readQueue(); }
  return lastList;
};
const empty: QueuedExpense[] = [];

export function PendingExpenses({ groupId, userId }: { groupId: string; userId: string }) {
  const all = useSyncExternalStore(subscribe, snapshot, () => empty);
  const mine = all.filter((x) => x.groupId === groupId && isMine(x, userId));
  if (!mine.length) return null;
  return (
    <div data-pending-expenses>
      <p className="mb-1 px-1 text-xs font-semibold uppercase tracking-wide text-amber-700">Saved on this phone</p>
      <div className="divide-y divide-amber-100 rounded-2xl border border-amber-300 bg-amber-50/60">
        {mine.map((x) => {
          const cents = parseAmount(x.summary.amount, x.summary.currency);
          return (
            <div key={x.id} className="flex items-center gap-3 px-4 py-3 text-sm">
              <span aria-hidden className="text-lg">⏳</span>
              <div className="min-w-0 flex-1">
                <p className="font-medium break-words">
                  {x.expenseId ? "Edit: " : ""}{x.summary.description || "Expense"}
                  {cents !== null && <> · {formatMoney(cents, x.summary.currency)}</>}
                </p>
                <p className={x.error ? "text-red-700" : "text-amber-800"}>
                  {x.error ? `Not sent: ${x.error}` : "Will send when you're back online"}
                </p>
                {x.photo && <p className="text-amber-800">The photo wasn&apos;t kept. Add it once you&apos;re online.</p>}
              </div>
              {x.error && (
                <button type="button" className="rounded-lg px-2 py-1 font-semibold text-red-700 underline" onClick={() => removeFromQueue(x.id)}>
                  Discard
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
