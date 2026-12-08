"use client";

import { useEffect, useState } from "react";

// ST-09 (2026-12-08): screen readers read a live region only when its text changes, so a message that is already on the
// page when it loads (a notice after a redirect) or that appears together with its region is often skipped. This hidden
// region starts empty, fills in `delay` ms later (also a pause while someone is still typing), and empties again after
// a few seconds so browse mode doesn't read the message twice.
// Nothing shows: it's sr-only (absolutely positioned). Don't make it the last child of a space-y / divide-y parent,
// though: those style every child but the last, so the sibling before it would gain a margin or border.
export function Announce({ text, alert = false, delay = 300 }: { text?: string | null; alert?: boolean; delay?: number }) {
  const [said, setSaid] = useState("");
  useEffect(() => {
    const show = setTimeout(() => setSaid(text ?? ""), text ? delay : 0);
    const clear = text ? setTimeout(() => setSaid(""), delay + 7000) : undefined;
    return () => {
      clearTimeout(show);
      clearTimeout(clear);
    };
  }, [text, delay]);
  return (
    <span className="sr-only" role={alert ? "alert" : "status"}>
      {said}
    </span>
  );
}
