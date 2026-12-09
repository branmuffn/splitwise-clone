"use client";

import { useEffect } from "react";

// ST-11 (2026-12-08): Esc hides the chart tooltip that's showing (under the mouse, or on a tapped row), without moving
// the mouse (WCAG 1.4.13, dismissible). It comes back once the pointer or focus moves to something else. The hiding rule
// is `[data-tip-off]` in globals.css. Renders nothing.
export function TipEscape() {
  useEffect(() => {
    let off: HTMLElement[] = [];
    const reset = () => {
      off.forEach((el) => delete el.dataset.tipOff);
      off = [];
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      reset();
      off = [...document.querySelectorAll<HTMLElement>(":is(:hover, :focus):has(> [role=tooltip])")];
      off.forEach((el) => (el.dataset.tipOff = ""));
    };
    const onMove = (e: Event) => {
      if (off.length && !off.some((el) => el.contains(e.target as Node))) reset();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerover", onMove);
    document.addEventListener("focusin", onMove);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerover", onMove);
      document.removeEventListener("focusin", onMove);
      reset();
    };
  }, []);
  return null;
}
