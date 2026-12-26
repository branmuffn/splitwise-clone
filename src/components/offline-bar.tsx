"use client";

import { unstable_isUnrecognizedActionError, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { replayExpense } from "@/app/groups/expense-actions";
import { hasKeptCopy, keepPage, keptSince, markChanged, nowFresh, saveAhead } from "@/lib/kept-pages";
import { isNetworkError } from "@/lib/net-errors";
import { myQueue, OFFLINE_EVENT, QUEUE_EVENT, removeFromQueue, SEND_EVENT, updateQueued, type QueuedExpense } from "@/lib/offline-queue";
import type { ExpenseVersion } from "@/lib/save-expense";
import { BAR } from "./page-frame";
import { TwoVersions, when } from "./two-versions";
import { Chevron } from "./ui";

// The offline strip (Brian, 2026-12-20): the bottom of the sticky green header, so it never covers anything. Open, it
// says what's going on; a tap folds it to a thin "📴 Offline" band (remembered) that's still easy to see at a glance.
// Back online it turns green for 3 s and sends what was saved on this phone. When an edit clashes with someone else's
// change, both versions are shown and the person picks one (never overwritten on its own).
// 2026-12-22: a page the service worker answered with its kept copy (no connection, or the site took over 0.8 s) shows this
// strip with the time of that copy until fresh data has replaced it, so an old balance never looks current.
const FOLD = "st-off-fold";
const RELOADED = "st-reloaded"; // when this window last reloaded itself for an app update
const local = () => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
let moved = false; // false until the first page of this window was handled: that one is a real page load

// One window at a time sends (the installed app and a browser tab share the waiting list).
async function onlyHere(wait: boolean, fn: () => Promise<void>) {
  if (!navigator.locks) return fn();
  await navigator.locks.request("st-queue", { ifAvailable: !wait }, async (lock) => { if (lock) await fn(); });
}
const tellWorker = (down: boolean) => { if ("serviceWorker" in navigator) navigator.serviceWorker.controller?.postMessage({ type: "down", down }); }; // so taps get the saved copy at once
const send = (x: QueuedExpense, base = x.base) => replayExpense(x.groupId, x.expenseId, base, x.entries, { clientId: x.expenseId ? undefined : x.id, userId: x.userId });

export function OfflineBar() {
  const router = useRouter();
  const [down, setDownState] = useState(false);
  const [slow, setSlowState] = useState(false); // T4 A: a kept copy while the phone is online: the site is only slow
  const [back, setBack] = useState(false);
  const [sent, setSent] = useState(0);
  const [folded, setFolded] = useState(false);
  const [queue, setQueue] = useState<QueuedExpense[]>([]);
  const [clash, setClash] = useState<{ item: QueuedExpense; theirs: ExpenseVersion } | null>(null);
  const [note, setNote] = useState("");
  const [savedAt, setSavedAt] = useState(0);
  const [refreshing, startRefresh] = useTransition();
  const downRef = useRef(false), flushing = useRef(false), backTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const asked = useRef(false), typed = useRef(false);
  // Something was typed in a form that saves. A refresh doesn't help there, and one that fails loads the whole page anew and
  // wipes the form, so none is started (2026-12-23). Search boxes (method="get") don't count.
  const writing = useRef(false);
  const later = useRef(new Map<string, number>()); // clashes put off with a tap outside: asked again after 10 min

  const setSlow = useCallback((v: boolean) => {
    (window as unknown as { __stSlow?: boolean }).__stSlow = v; // the dot beside the group says Updating… (live-refresh.tsx)
    setSlowState(v);
  }, []);
  const setDown = useCallback((v: boolean) => {
    (window as unknown as { __stOffline?: boolean }).__stOffline = v;
    window.dispatchEvent(new Event(OFFLINE_EVENT));
    tellWorker(v);
    downRef.current = v;
    setDownState(v);
  }, []);
  const showBack = useCallback(() => {
    setBack(true);
    if (backTimer.current) clearTimeout(backTimer.current);
    backTimer.current = setTimeout(() => { setBack(false); setSent(0); }, 3000);
  }, []);

  // The answer for one item. true: this item is done with.
  const settle = useCallback((item: QueuedExpense, r: Awaited<ReturnType<typeof replayExpense>>): boolean => {
    const what = `“${item.summary.description}”`;
    if ("ok" in r) { removeFromQueue(item.id); markChanged(`/groups/${item.groupId}`); return true; }
    if ("conflict" in r) setClash({ item, theirs: r.conflict });
    else if ("gone" in r) { removeFromQueue(item.id); setNote(`${what} was deleted by someone else, so your change wasn't saved.`); }
    else if ("error" in r) { updateQueued(item.id, { error: r.error }); setNote(`${what} wasn't sent: ${r.error}`); }
    // "later": the site couldn't check or save just now, so it stays as it is and is tried again
    return false;
  }, []);

  const lost = useCallback((e: unknown) => {
    if (isNetworkError(e)) return setDown(true); // still can't reach the site: keep the rest for later
    // This page is from before an update, so the site doesn't know its save anymore. Load the new version, once, and not
    // while someone is typing here (moving to another page also brings the new version).
    if (unstable_isUnrecognizedActionError(e) && !typed.current) {
      try {
        if (Date.now() - Number(sessionStorage.getItem(RELOADED) || 0) < 600000) return;
        sessionStorage.setItem(RELOADED, String(Date.now()));
      } catch { return; }
      location.reload();
    }
  }, [setDown]);

  const flush = useCallback(async () => {
    if (flushing.current || downRef.current || !myQueue().some((x) => !x.error)) return;
    flushing.current = true;
    let n = 0;
    try {
      await onlyHere(false, async () => {
        for (const item of myQueue()) { // read again here: another window may have sent some meanwhile
          if (item.error || (later.current.get(item.id) ?? 0) > Date.now()) continue;
          let r;
          try { r = await send(item); }
          catch (e) {
            if (isNetworkError(e) || unstable_isUnrecognizedActionError(e)) throw e;
            continue; // the site stumbled over this one: it stays and is tried again, and the ones after it still go (2026-12-24)
          }
          if (settle(item, r)) n++;
          if ("conflict" in r) break;
        }
      });
    } catch (e) {
      lost(e);
    } finally {
      flushing.current = false;
    }
    if (n) { setSent(n); showBack(); if (!writing.current) router.refresh(); }
  }, [router, settle, lost, showBack]);

  // The site answered. A kept copy stays marked (strip up) until its fresh data is on the page.
  const reached = useCallback((fresh = false) => {
    tellWorker(false); // first: it must not cut the refresh below short as if there were still no connection (2026-12-23)
    if (hasKeptCopy() && writing.current) nowFresh();
    if (hasKeptCopy()) {
      if (!asked.current) { asked.current = true; startRefresh(() => router.refresh()); }
      if (keptSince() !== null) return;
    }
    if (downRef.current) {
      showBack();
      // Live updates don't repeat what was missed while offline, so get the page again (unless that just happened).
      if (!fresh && !writing.current) router.refresh();
    }
    setDown(false);
    flush();
  }, [router, setDown, showBack, flush]);
  useEffect(() => {
    if (!asked.current || refreshing) return;
    asked.current = false;
    nowFresh();
     
    setSavedAt(Date.now());
    reached(true);
  }, [refreshing, reached]);

  const probe = useCallback(() => {
    // HEAD: the kept copy (public/sw.js) only answers GET, so this always reaches the site
    const c = new AbortController(), t = setTimeout(() => c.abort(), 6000);
    fetch("/manifest.webmanifest", { method: "HEAD", cache: "no-store", signal: c.signal })
      .then((r) => (r.ok ? reached() : (setSlow(false), setDown(true))), () => { setSlow(false); setDown(true); })
      .finally(() => clearTimeout(t));
  }, [setDown, setSlow, reached]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads this phone's saved choice (not known on the server)
    try { setFolded(localStorage.getItem(FOLD) === "1"); localStorage.removeItem("st-off-saved"); } catch {}
    const sync = () => setQueue(myQueue());
    sync();
    const kept = keptSince();
    setSavedAt(kept ?? Date.now()); // a kept copy: when it was kept. Otherwise this page just came from the site
    const off = () => { setSlow(false); setDown(true); }, typing = (e: Event) => {
      typed.current = true;
      const form = (e.target as Element | null)?.closest?.("form");
      if (form && form.getAttribute("method") !== "get") writing.current = true;
    };
    window.addEventListener("offline", off);
    window.addEventListener("online", probe);
    window.addEventListener("input", typing);
    window.addEventListener(QUEUE_EVENT, sync);
    window.addEventListener("storage", sync);
    window.addEventListener(SEND_EVENT, flush);
    setSlow(kept !== null && navigator.onLine);
    if (kept !== null || !navigator.onLine) setDown(true);
    if (navigator.onLine) probe();
    const every = setInterval(() => { if (downRef.current) probe(); else flush(); }, 20000);
    // keep pages on this phone (not on local test servers unless the address had ?sw=1 once)
    try { if (/[?&]sw=1/.test(location.search)) localStorage.setItem("st-sw", "1"); } catch {}
    const allow = !local() || (() => { try { return localStorage.getItem("st-sw") === "1"; } catch { return false; } })();
    let keep: ReturnType<typeof setTimeout> | undefined, near: ReturnType<typeof setTimeout> | undefined;
    if ("serviceWorker" in navigator && allow) {
      // A page load is kept by the service worker itself. A tap inside the app isn't one (and on the very first visit the
      // worker wasn't there yet), so ask for it once the person has stayed a moment.
      const alreadyKept = !moved && Boolean(navigator.serviceWorker.controller);
      navigator.serviceWorker.register("/sw.js").catch(() => {});
      if (!alreadyKept) keep = setTimeout(() => { navigator.serviceWorker.ready.then(() => { if (!downRef.current) keepPage(location.pathname + location.search); }); }, 1500);
    }
    if ("serviceWorker" in navigator && allow) near = setTimeout(() => { navigator.serviceWorker.ready.then(() => { if (!downRef.current && kept === null) saveAhead(() => Boolean((window as unknown as { __stOffline?: boolean }).__stOffline)); }); }, 6000); // after the pages one tap away are loaded, not beside them
    moved = true;
    return () => {
      window.removeEventListener("offline", off);
      window.removeEventListener("online", probe);
      window.removeEventListener("input", typing);
      window.removeEventListener(QUEUE_EVENT, sync);
      window.removeEventListener("storage", sync);
      window.removeEventListener(SEND_EVENT, flush);
      clearInterval(every);
      clearTimeout(keep); clearTimeout(near);
    };
  }, [probe, setDown, setSlow, flush]);

  const pick = async (mine: boolean) => {
    if (!clash) return;
    const { item, theirs } = clash;
    setClash(null);
    if (!mine) { removeFromQueue(item.id); router.refresh(); flush(); return; }
    // "Keep mine" goes on top of the version that was shown. If someone changed it once more since, both are shown again.
    updateQueued(item.id, { base: theirs.updated_at });
    try {
      let done = false;
      await onlyHere(true, async () => { done = settle(item, await send(item, theirs.updated_at)); });
      if (done) { setSent((s) => s + 1); showBack(); router.refresh(); flush(); }
    } catch (e) { lost(e); }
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
          title={folded ? `${slow ? "Slow connection" : "Offline"}. Tap for details` : "Tap to make this smaller"}
          data-offline-strip
          className={`flex w-full items-center gap-2 border-b-2 border-amber-400 bg-amber-50 text-left font-semibold text-amber-900 ${folded ? "min-h-[22px] py-0.5 text-xs" : "py-2 text-sm"}`}
        >
          <span className={`${BAR} flex items-center gap-2`}>
            <span className="min-w-0 flex-1">
              {folded
                ? <>{slow ? "⏳ Slow connection" : "📴 Offline"}{waiting ? ` · ${waiting} waiting` : ""}</>
                : slow
                ? <>⏳ Slow connection. Showing your copy{savedAt ? ` from ${when(savedAt)}` : ""} until the new one arrives.</>
                : <>📴 Offline · {savedAt ? `Showing what was saved ${when(savedAt)}` : "Showing the copy saved on this phone"}.
                    {waiting ? ` ${waiting} ${waiting === 1 ? "change waits" : "changes wait"} to send.` : " New expenses are kept and sent later."}</>}
            </span>
            <Chevron dir="down" className={`text-xs opacity-80 ${folded ? "" : "rotate-180"}`} />
          </span>
        </button>
      ) : back || note ? (
        <div role="status" data-offline-strip className={`border-b-2 py-2 text-sm font-semibold ${note && !back ? "border-amber-400 bg-amber-50 text-amber-900" : "border-green-600 bg-green-50 text-green-900"}`}>
          <div className={`${BAR} flex items-center gap-2`}>
            <span className="flex-1">{back ? `✓ Back online${sent ? ` · ${sent} ${sent === 1 ? "change" : "changes"} sent` : ""}` : note}</span>
            {note && !back && <button type="button" className="underline" onClick={() => setNote("")}>OK</button>}
          </div>
        </div>
      ) : null}
      {clash && (
        <TwoVersions
          offline
          mine={{ ...clash.item.summary, at: clash.item.at }}
          theirs={clash.theirs}
          onPick={pick}
          onLater={() => { later.current.set(clash.item.id, Date.now() + 600000); setClash(null); }}
        />
      )}
    </>
  );
}
