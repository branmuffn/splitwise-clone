"use client";

import { useEffect, useRef } from "react";

// The bar with the Save button of a long form, always in sight (P5, 2026-12-24). Phones: fixed to the bottom of the screen.
// Larger screens: a card that sticks to the bottom until its own place at the end of the form is reached.
// With the phone keyboard open it stands right above it: Chrome and Firefox shrink the page (interactiveWidget in
// app/layout.tsx); iPhones draw the keyboard over the page, so there it is lifted by the part that is covered. And a field
// in use never stays under the bar: the page scrolls it free. The room under the form follows the bar's height (an error or
// a second line makes it taller), so the end of the form can always be scrolled out from under it.
export function SaveBar({ children }: { children: React.ReactNode }) {
  const bar = useRef<HTMLDivElement>(null), room = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = bar.current, form = el?.closest("form"), view = window.visualViewport;
    if (!el || !form) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const free = () => {
      const f = document.activeElement;
      if (!f || !form.contains(f) || el.contains(f) || !f.matches("input:not(.sr-only), select, textarea")) return;
      const under = f.getBoundingClientRect().bottom + 12 - el.getBoundingClientRect().top;
      if (under > 0) window.scrollBy({ top: under });
    };
    const soon = () => { clearTimeout(timer); timer = setTimeout(free, 150); }; // after the browser's own scrolling
    const lift = () => {
      const covered = view && view.scale < 1.05 ? window.innerHeight - view.height - view.offsetTop : 0;
      el.style.transform = covered > 80 && getComputedStyle(el).position === "fixed" ? `translateY(-${Math.round(covered)}px)` : "";
    };
    const resized = () => { lift(); soon(); };
    const size = new ResizeObserver(() => {
      if (room.current) room.current.style.height = `${el.offsetHeight}px`;
      soon();
    });
    size.observe(el);
    form.addEventListener("focusin", soon);
    view?.addEventListener("resize", resized);
    view?.addEventListener("scroll", lift);
    return () => {
      clearTimeout(timer);
      size.disconnect();
      form.removeEventListener("focusin", soon);
      view?.removeEventListener("resize", resized);
      view?.removeEventListener("scroll", lift);
    };
  }, []);
  return (
    <>
      <div
        ref={bar}
        data-save-bar
        className="z-[5] space-y-2 border-line bg-surface px-4 max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:mb-0 max-sm:border-t max-sm:pt-2 max-sm:pb-[calc(0.5rem+env(safe-area-inset-bottom))] max-sm:shadow-[0_-4px_14px_rgb(0_0_0/0.06)] sm:sticky sm:bottom-4 sm:rounded-2xl sm:border sm:px-5 sm:py-3 sm:shadow-lg"
      >
        {children}
      </div>
      <div ref={room} aria-hidden className="h-16 sm:hidden" />
    </>
  );
}
