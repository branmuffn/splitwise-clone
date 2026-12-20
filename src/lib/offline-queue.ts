// Offline saving (Brian, 2026-12-20). An expense added or edited with no connection is kept on this phone and sent
// when it's back online (src/components/offline-bar.tsx). Edits carry the expense's updated_at from when the form was
// opened, so a clash with someone else's change is shown to the person instead of overwriting it.

export type QueuedExpense = {
  id: string;
  groupId: string;
  expenseId: string | null; // null = a new expense
  base: string | null; // the expense's updated_at when the edit form was opened
  entries: [string, string][];
  summary: { description: string; amount: string; currency: string };
  at: number;
  error?: string; // the server refused it (shown on the waiting row, which can be discarded)
};

const KEY = "st-off-queue";
export const QUEUE_EVENT = "st-offline-queue";
export const OFFLINE_EVENT = "st-offline-change";

export function readQueue(): QueuedExpense[] {
  try {
    const q = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(q) ? q : [];
  } catch {
    return [];
  }
}

export function writeQueue(q: QueuedExpense[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(q));
  } catch {}
  window.dispatchEvent(new Event(QUEUE_EVENT));
}

export function addToQueue(item: Omit<QueuedExpense, "id" | "at">) {
  // A second offline edit of the same expense replaces the first (still based on the version first opened).
  const q = readQueue();
  const same = item.expenseId ? q.find((x) => x.expenseId === item.expenseId) : undefined;
  const rest = q.filter((x) => x !== same);
  rest.push({ ...item, base: same ? same.base : item.base, id: crypto.randomUUID(), at: Date.now() });
  writeQueue(rest);
}

export function removeFromQueue(id: string) {
  writeQueue(readQueue().filter((x) => x.id !== id));
}

export function updateQueued(id: string, patch: Partial<QueuedExpense>) {
  writeQueue(readQueue().map((x) => (x.id === id ? { ...x, ...patch } : x)));
}

// The offline bar keeps this up to date (it also asks the site itself, since a phone can be "online" with nothing
// getting through). Before it has checked, the browser's own guess is used.
export function isOffline(): boolean {
  const w = window as unknown as { __stOffline?: boolean };
  return typeof w.__stOffline === "boolean" ? w.__stOffline : !navigator.onLine;
}
