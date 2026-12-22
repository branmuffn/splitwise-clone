"use client";

import { useEffect } from "react";
import { getBrowserClient } from "@/lib/supabase/client";

// Repeating expenses are added when the day starts where the group's creator is (Brian, 2026-12-22). Shown only to the
// creator: it tells the database this device's time zone, once, and again after they travel. Shows nothing; if it fails
// (offline, or the migration isn't in yet) the next visit tries again.
export function GroupTimeZone({ groupId }: { groupId: string }) {
  useEffect(() => {
    const key = `st-tz-${groupId}`;
    let tz = "", saved: string | null = null;
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      saved = localStorage.getItem(key);
    } catch {}
    if (!tz || tz === saved) return;
    getBrowserClient().rpc("set_group_time_zone", { gid: groupId, tz }).then(({ data, error }) => {
      if (!error && data) try { localStorage.setItem(key, tz); } catch {}
    }, () => {});
  }, [groupId]);
  return null;
}
