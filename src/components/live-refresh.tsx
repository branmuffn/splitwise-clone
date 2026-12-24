"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { liveTables } from "@/lib/live-tables";
import { OFFLINE_EVENT } from "@/lib/offline-queue";
import { Announce } from "./announce";

function onOfflineChange(changed: () => void) {
  window.addEventListener(OFFLINE_EVENT, changed);
  return () => window.removeEventListener(OFFLINE_EVENT, changed);
}

// Subscribes to Supabase Realtime for one group and re-renders the page when anything changes.
// Row level security decides which changes this user receives.
export function LiveRefresh({ groupId }: { groupId: string }) {
  const router = useRouter();
  const [status, setStatus] = useState<"connecting" | "live" | "offline">("connecting");
  // Offline (2026-12-20): follow the offline strip's check, so the dot says Offline at once instead of "Live" until
  // Realtime notices; back online it says Connecting… until Realtime is live again.
  // Read when this shows up as well: on a page kept from last time the strip already knows before this listens (2026-12-22).
  const noNet = useSyncExternalStore(onOfflineChange, () => Boolean((window as unknown as { __stOffline?: boolean }).__stOffline), () => false);
  // T4 A: showing a kept copy while the site is slow isn't "Offline".
  const slow = noNet && Boolean((window as unknown as { __stSlow?: boolean }).__stSlow);
  const shown = slow ? "updating" : noNet ? "offline" : status;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    // A page nobody looks at isn't fetched again for every change, but once, when it is looked at (2026-12-24).
    let missed = false, joined = false;
    const refresh = () => {
      if (document.hidden) { missed = true; return; }
      // Several rows change per save (expense + splits); refresh once.
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => router.refresh(), 300);
    };
    const looked = () => { if (missed && !document.hidden) { missed = false; refresh(); } };
    document.addEventListener("visibilitychange", looked);
    let cancelled = false, stop = () => {}, again: ReturnType<typeof setTimeout> | undefined;
    // The live-update library is a quarter of the page's code, so it loads after the page can be used (2026-12-22).
    const start = async () => {
      const supabase = (await import("@/lib/supabase/client")).getBrowserClient();
      // Realtime needs the user's access token to apply row level security.
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      if (data.session) supabase.realtime.setAuth(data.session.access_token);
      let channel = supabase.channel(`group-${groupId}`);
      for (const what of liveTables(groupId)) channel = channel.on("postgres_changes", what as { event: "*"; schema: string; table: string }, refresh);
      stop = () => { supabase.removeChannel(channel); };
      channel.subscribe((s) => {
        setStatus(s === "SUBSCRIBED" ? "live" : s === "CLOSED" || s === "CHANNEL_ERROR" || s === "TIMED_OUT" ? "offline" : "connecting");
        // Live again after a break (a phone that was asleep, a tunnel): what changed meanwhile is never sent again, so the page
        // said "Live" beside an old balance (2026-12-24). Get it now.
        if (s !== "SUBSCRIBED") return;
        if (joined) refresh();
        joined = true;
      });
    };
    const begin = () => { start().catch(() => { if (!cancelled) { setStatus("offline"); again = setTimeout(begin, 15000); } }); }; // no connection just now
    begin();
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", looked);
      clearTimeout(again);
      if (timer.current) clearTimeout(timer.current);
      stop();
    };
  }, [groupId, router]);

  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-gray-500" title="Updates appear automatically when others make changes">
      <span className={`h-2 w-2 rounded-full ${shown === "live" ? "bg-brand-500" : shown === "offline" ? "bg-gray-300" : "bg-amber-400"}`} />
      {shown === "live" ? "Live" : shown === "offline" ? "Offline" : shown === "updating" ? "Updating…" : "Connecting…"}
      {/* ST-09: speak up only when live updates stop, not "Live" on every page. Absolutely positioned, so the inline-flex
          gap ignores it. */}
      <Announce text={shown === "offline" ? "Live updates stopped. Reload the page to see new changes." : ""} />
    </span>
  );
}
