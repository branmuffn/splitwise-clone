"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { hasKeptCopy } from "@/lib/kept-pages";

// Pages one tap away are loaded ahead, so a tap shows them at once (2026-12-22). One loaded more than 30 seconds ago may be
// out of date: show it, and fetch the current one behind it. Not on the first page (it just came from the site, or it is the
// kept copy), and never offline.
let first = true;
export function FreshCheck({ at }: { at: number }) {
  const router = useRouter();
  useEffect(() => {
    const skip = first;
    first = false;
    if (skip || hasKeptCopy() || (window as unknown as { __stOffline?: boolean }).__stOffline || Date.now() - at < 30000) return;
    router.refresh();
  }, [at, router]);
  return null;
}
