"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { cameJustNow, isOld } from "@/lib/fresh";
import { hasKeptCopy } from "@/lib/kept-pages";

// Pages one tap away are loaded ahead, so a tap shows them at once (2026-12-22). One loaded more than 30 seconds ago may be
// out of date: show it, and fetch the current one behind it. Not on the first page (it just came from the site,
// or it is the kept copy), and never offline.
let first = true;
export function FreshCheck({ at }: { at: number }) {
  const router = useRouter(), path = usePathname();
  const asked = useRef(""); // the address being fetched again: what comes next is that answer, so it is never asked for in turn
  useEffect(() => {
    const now = first || asked.current === path;
    first = false;
    asked.current = "";
    if (hasKeptCopy() || (window as unknown as { __stOffline?: boolean }).__stOffline) return;
    if (now) return cameJustNow(at);
    if (!isOld(at)) return;
    asked.current = path;
    router.refresh();
  }, [at, path, router]);
  return null;
}
