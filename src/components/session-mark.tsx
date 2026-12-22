"use client";

import { useEffect } from "react";
import { forgetPages } from "@/lib/kept-pages";
import { setCurrentUser } from "@/lib/offline-queue";

// Tells the offline parts who is signed in (review 2026-12-21, H6 + M5): only their own waiting expenses are shown and
// sent, and pages this phone kept for someone else are deleted. Shows nothing.
export function SessionMark({ id }: { id: string }) {
  useEffect(() => {
    setCurrentUser(id);
    try {
      const before = localStorage.getItem("st-user");
      if (before && before !== id) void forgetPages();
      localStorage.setItem("st-user", id);
    } catch {}
  }, [id]);
  return null;
}
