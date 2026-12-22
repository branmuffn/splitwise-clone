// Offline saving (Brian, 2026-12-20). An expense added or edited with no connection is kept on this phone and sent
// when it's back online (src/components/offline-bar.tsx). Edits carry the expense's updated_at from when the form was
// opened, so a clash with someone else's change is shown to the person instead of overwriting it.

export type QueuedExpense = {
  id: string; // a new expense's id also goes to the server, which stores the same one only once (H5)
  userId?: string; // who added it: only sent (and shown) while they are signed in (H6). Missing: kept before 2026-12-22
  groupId: string;
  expenseId: string | null; // null = a new expense
  base: string | null; // the expense's updated_at when the edit form was opened
  entries: [string, string][];
  summary: { description: string; amount: string; currency: string };
  at: number;
  photo?: boolean; // a receipt photo was picked; photos aren't kept offline, and the waiting row says so
  error?: string; // the server refused it (shown on the waiting row, which can be discarded)
};
export type NewItem = Omit<QueuedExpense, "at" | "error">;

const KEY = "st-off-queue";
export const QUEUE_EVENT = "st-offline-queue";
export const OFFLINE_EVENT = "st-offline-change";
export const SEND_EVENT = "st-send-now"; // "Try again" on an expense that couldn't be sent

export function readQueue(): QueuedExpense[] {
  try {
    const q = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(q) ? q : [];
  } catch {
    return [];
  }
}

// false: the phone's storage is full or blocked, so nothing was kept.
export function writeQueue(q: QueuedExpense[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(q));
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(QUEUE_EVENT));
  return true;
}

export function addToQueue(item: NewItem): boolean {
  // The same new expense again (a second tap) replaces itself. A second offline edit of the same expense replaces the
  // first (still based on the version first opened).
  const q = readQueue();
  const edit = item.expenseId ? q.find((x) => x.expenseId === item.expenseId && x.userId === item.userId) : undefined;
  const rest = q.filter((x) => x !== edit && x.id !== item.id);
  rest.push({ ...item, base: edit ? edit.base : item.base, at: Date.now() });
  return writeQueue(rest);
}

export function removeFromQueue(id: string) {
  writeQueue(readQueue().filter((x) => x.id !== id));
}

export function updateQueued(id: string, patch: Partial<QueuedExpense>) {
  writeQueue(readQueue().map((x) => (x.id === id ? { ...x, ...patch } : x)));
}

// Is this item from the person who is signed in? (When either isn't known, yes: the server checks again before saving.)
export function isMine(x: Pick<QueuedExpense, "userId">, me: string | undefined): boolean {
  return !x.userId || !me || x.userId === me;
}

// The offline bar keeps this up to date (it also asks the site itself, since a phone can be "online" with nothing
// getting through). Before it has checked, the browser's own guess is used.
export function isOffline(): boolean {
  const w = window as unknown as { __stOffline?: boolean };
  return typeof w.__stOffline === "boolean" ? w.__stOffline : !navigator.onLine;
}

// Who is signed in, as told by the page header (src/components/session-mark.tsx).
type Marked = { __stUser?: string };
export const currentUserId = () => (window as unknown as Marked).__stUser;
export function setCurrentUser(id: string) {
  (window as unknown as Marked).__stUser = id;
  window.dispatchEvent(new Event(QUEUE_EVENT));
}
export const myQueue = () => readQueue().filter((x) => isMine(x, currentUserId()));
