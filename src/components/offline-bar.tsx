"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { replayExpense, type ExpenseVersion } from "@/app/groups/expense-actions";
import { formatMoney, parseAmount } from "@/lib/money";
import { OFFLINE_EVENT, QUEUE_EVENT, readQueue, removeFromQueue, updateQueued, type QueuedExpense } from "@/lib/offline-queue";

// The offline strip (Brian, 2026-12-20): the bottom of the sticky green header, so it never covers anything. Open, it
// says what's going on; a tap folds it to a thin "📴 Offline" band (remembered) that's still easy to see at a glance.
// Back online it turns green for 3 s and sends what was saved on this phone. When an edit clashes with someone else's
// change, both versions are shown and the person picks one (never overwritten on its own).
const FOLD = "st-off-fold";
const SAVED = "st-off-saved"; // path -> when this phone last saved that page

function savedTimes(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(SAVED) || "{}");
  } catch {
    return {};
  }
}
function when(ms: number) {
  const d = new Date(ms), t = new Date();
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === t.toDateString() ? time : `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
}
function money(amount: string, currency: string) {
  const c = parseAmount(amount, currency);
  return c === null ? `${amount} ${currency}` : formatMoney(c, currency);
}
const local = () => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

export function OfflineBar() {
  const router = useRouter();
  const [down, setDownState] = useState(false);
  const [back, setBack] = useState(false);
  const [sent, setSent] = useState(0);
  const [folded, setFolded] = useState(false);
  const [queue, setQueue] = useState<QueuedExpense[]>([]);
  const [clash, setClash] = useState<{ item: QueuedExpense; theirs: ExpenseVersion } | null>(null);
  const [note, setNote] = useState("");
  const [savedAt, setSavedAt] = useState(0);
  const downRef = useRef(false), flushing = useRef(false), backTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const later = useRef(new Map<string, number>()); // clashes put off with a tap outside: asked again after 10 min

  const flush = useCallback(async () => {
    if (flushing.current || downRef.current) return;
    flushing.current = true;
    let n = 0;
    try {
      for (const item of readQueue()) {
        if (item.error || (later.current.get(item.id) ?? 0) > Date.now()) continue;
        let r;
        try {
          r = await replayExpense(item.groupId, item.expenseId, item.base, item.entries, false);
        } catch {
          setDown(true); // still can't reach the site: keep the rest for later
          break;
        }
        if ("ok" in r) { removeFromQueue(item.id); n++; }
        else if ("conflict" in r) { setClash({ item, theirs: r.conflict }); break; }
        else if ("gone" in r) { removeFromQueue(item.id); setNote(`“${item.summary.description}” was deleted by someone else, so your change wasn't saved.`); }
        else updateQueued(item.id, { error: r.error });
      }
    } finally {
      flushing.current = false;
    }
    if (n) { setSent(n); router.refresh(); }
  }, [router]); // eslint-disable-line react-hooks/exhaustive-deps

  const setDown = useCallback((v: boolean) => {
    (window as unknown as { __stOffline?: boolean }).__stOffline = v;
    window.dispatchEvent(new Event(OFFLINE_EVENT));
    if (v === downRef.current) return;
    downRef.current = v;
    setDownState(v);
    if (!v) {
      setBack(true);
      if (backTimer.current) clearTimeout(backTimer.current);
      backTimer.current = setTimeout(() => { setBack(false); setSent(0); }, 3000);
      flush();
    }
  }, [flush]);

  const probe = useCallback(() => {
    // HEAD: the kept copy (public/sw.js) only answers GET, so this always reaches the site
    const c = new AbortController(), t = setTimeout(() => c.abort(), 6000);
    fetch("/manifest.webmanifest", { method: "HEAD", cache: "no-store", signal: c.signal })
      .then((r) => setDown(!r.ok), () => setDown(true))
      .finally(() => clearTimeout(t));
  }, [setDown]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads this phone's saved choice (not known on the server)
    try { setFolded(localStorage.getItem(FOLD) === "1"); } catch {}
    const sync = () => setQueue(readQueue());
    sync();
    const path = location.pathname + location.search;
    if (navigator.onLine) {
      // this page came from the site: note when (the kept copy shows this time when offline)
      const t = savedTimes(); t[path] = Date.now();
      try { localStorage.setItem(SAVED, JSON.stringify(t)); } catch {}
    }
    setSavedAt(savedTimes()[path] || 0);
    const off = () => setDown(true);
    window.addEventListener("offline", off);
    window.addEventListener("online", probe);
    window.addEventListener(QUEUE_EVENT, sync);
    window.addEventListener("storage", sync);
    if (!navigator.onLine) setDown(true); else probe();
    const every = setInterval(() => { if (downRef.current) probe(); else if (readQueue().some((x) => !x.error)) flush(); }, 20000);
    // keep pages on this phone (not on local test servers unless the address had ?sw=1 once)
    try { if (/[?&]sw=1/.test(location.search)) localStorage.setItem("st-sw", "1"); } catch {}
    const allow = !local() || (() => { try { return localStorage.getItem("st-sw") === "1"; } catch { return false; } })();
    if ("serviceWorker" in navigator && allow) navigator.serviceWorker.register("/sw.js").catch(() => {});
    return () => {
      window.removeEventListener("offline", off);
      window.removeEventListener("online", probe);
      window.removeEventListener(QUEUE_EVENT, sync);
      window.removeEventListener("storage", sync);
      clearInterval(every);
    };
  }, [probe, setDown, flush]);

  useEffect(() => {
    if (!clash) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { later.current.set(clash.item.id, Date.now() + 600000); setClash(null); } };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [clash]);

  const pick = async (mine: boolean) => {
    if (!clash) return;
    const { item } = clash;
    setClash(null);
    if (!mine) { removeFromQueue(item.id); router.refresh(); flush(); return; }
    try {
      const r = await replayExpense(item.groupId, item.expenseId, item.base, item.entries, true);
      if ("ok" in r) { removeFromQueue(item.id); setSent((s) => s + 1); router.refresh(); }
      else if ("gone" in r) { removeFromQueue(item.id); setNote(`“${item.summary.description}” was deleted by someone else.`); }
      else if ("error" in r) updateQueued(item.id, { error: r.error });
      flush();
    } catch { setDown(true); }
  };

  const waiting = queue.filter((x) => !x.error).length;
  const toggle = () => {
    if (!down) return;
    const f = !folded; setFolded(f);
    try { localStorage.setItem(FOLD, f ? "1" : "0"); } catch {}
  };

  return (
    <>
      {down ? (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={!folded}
          title={folded ? "Offline. Tap for details" : "Tap to make this smaller"}
          data-offline-strip
          className={`flex w-full items-center gap-2 border-b-2 border-amber-400 bg-amber-50 text-left font-semibold text-amber-900 ${folded ? "min-h-[22px] py-0.5 text-xs" : "py-2 text-sm"}`}
        >
          <span className="mx-auto flex w-full max-w-3xl items-center gap-2 px-4">
            <span className="min-w-0 flex-1">
              {folded
                ? <>📴 Offline{waiting ? ` · ${waiting} waiting` : ""}</>
                : <>📴 Offline · {savedAt ? `Showing what was saved ${when(savedAt)}` : "Showing the copy saved on this phone"}.
                    {waiting ? ` ${waiting} ${waiting === 1 ? "change waits" : "changes wait"} to send.` : " New expenses are kept and sent later."}</>}
            </span>
            <span aria-hidden className="text-xs opacity-80">{folded ? "▾" : "▴"}</span>
          </span>
        </button>
      ) : back || note ? (
        <div role="status" data-offline-strip className={`border-b-2 py-2 text-sm font-semibold ${note && !back ? "border-amber-400 bg-amber-50 text-amber-900" : "border-green-600 bg-green-50 text-green-900"}`}>
          <div className="mx-auto flex max-w-3xl items-center gap-2 px-4">
            <span className="flex-1">{back ? `✓ Back online${sent ? ` · ${sent} ${sent === 1 ? "change" : "changes"} sent` : ""}` : note}</span>
            {note && !back && <button type="button" className="underline" onClick={() => setNote("")}>OK</button>}
          </div>
        </div>
      ) : null}
      {/* Portal: inside the sticky header the sheet would sit under the round + button (the header is its own layer) */}
      {clash && createPortal(
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={() => { later.current.set(clash.item.id, Date.now() + 600000); setClash(null); }} data-clash>
          <div role="dialog" aria-modal="true" aria-labelledby="clash-title" className="w-full max-w-md rounded-t-2xl bg-white p-4 text-gray-900 shadow-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <h2 id="clash-title" className="text-lg font-semibold">Two versions of “{clash.item.summary.description || clash.theirs.description}”</h2>
            <p className="mt-1 text-sm text-gray-600">You changed it while offline, and it was changed somewhere else too. Pick the one to keep.</p>
            <div className="mt-3 space-y-2">
              <div className="rounded-xl border-2 border-gray-200 p-3">
                <p className="text-xs text-gray-500">Your change (offline) · {when(clash.item.at)}</p>
                <p className="text-xl font-bold">{money(clash.item.summary.amount, clash.item.summary.currency)}</p>
                <p className="text-sm text-gray-700">{clash.item.summary.description}</p>
              </div>
              <div className="rounded-xl border-2 border-gray-200 p-3">
                <p className="text-xs text-gray-500">Saved version · {when(new Date(clash.theirs.updated_at).getTime())}</p>
                <p className="text-xl font-bold">{formatMoney(clash.theirs.amount_cents, clash.theirs.currency)}</p>
                <p className="text-sm text-gray-700">{clash.theirs.description}</p>
              </div>
            </div>
            <div className="mt-4 flex gap-2">
              <button type="button" className="flex-1 rounded-xl bg-gray-900 py-3 font-semibold text-white" onClick={() => pick(true)}>Keep mine</button>
              <button type="button" className="flex-1 rounded-xl border-2 border-gray-900 py-3 font-semibold" onClick={() => pick(false)}>Keep the saved one</button>
            </div>
            <p className="mt-2 text-center text-xs text-gray-500">Not sure yet? Tap outside; you&apos;ll be asked again in 10 minutes.</p>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
