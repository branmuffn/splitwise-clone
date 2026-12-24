import Link from "next/link";
import type { ComponentProps } from "react";
import { Announce } from "./announce";

// The tea cup (Brian picked L2, 2026-12-17). Same drawing in the tab icon (app/icon.svg) and link previews (lib/og.tsx).
export function TeaCup({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M5 9h11v4a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z" />
      <path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16" />
      <path d="M9 3c-.6 1 .6 2 0 3M12.5 3c-.6 1 .6 2 0 3" />
    </svg>
  );
}

// ST-30 (2026-12-08): the badge is decoration (aria-hidden), so screen readers hear just "Split Tea".
// Brian 2026-12-17: the app is called Split Tea everywhere (was "Splitwise clone").
export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold tracking-tight ${className}`}>
      <span aria-hidden className="grid h-8 w-8 place-items-center rounded-lg bg-brand-500 text-white">
        <TeaCup className="h-5 w-5" />
      </span>
      Split Tea
    </span>
  );
}

// The inner edge is its own prop: a smaller padding in className loses to p-5 in the built CSS, so every list had a second
// edge of 20 px inside its card (P1, 2026-12-24). Lists use pad="p-0" and their rows bring their own edges.
export function Card({ pad = "p-5", className = "", ...props }: ComponentProps<"div"> & { pad?: string }) {
  return (
    <div
      className={`rounded-2xl border border-line bg-surface shadow-sm ${pad} ${className}`}
      {...props}
    />
  );
}

// ST-13 (2026-12-08): focus:outline-hidden is outline-none everywhere except Windows forced colours (High Contrast), where
// it draws a 2px outline on focus. There the ring (a box-shadow) is removed, so fields had no focus sign at all. It's on
// focus only, so fields at rest look the same in every mode. V1-2/V1-3 (2026-12-09): the line is 3:1 (border-field) and
// the focus line + ring are bright teal in dark mode (field-focus, field-halo in globals.css).
const fieldClass =
  "w-full rounded-lg border border-field bg-surface px-3 py-2.5 text-base outline-none focus:outline-hidden transition focus:border-field-focus focus:ring-2 focus:ring-field-halo disabled:bg-gray-50";

export function Input({ className = "", ...props }: ComponentProps<"input">) {
  return <input className={`${fieldClass} ${className}`} {...props} />;
}

export function Select({ className = "", ...props }: ComponentProps<"select">) {
  return <select className={`${fieldClass} st-select ${className}`} {...props} />;
}

export function Textarea({ className = "", ...props }: ComponentProps<"textarea">) {
  return <textarea className={`${fieldClass} ${className}`} {...props} />;
}

export function Label({ className = "", ...props }: ComponentProps<"label">) {
  return <label className={`mb-1 block text-sm font-medium text-gray-700 ${className}`} {...props} />;
}

const buttonVariants = {
  primary: "bg-brand-500 text-white hover:brightness-95 active:brightness-90",
  secondary: "border border-gray-300 bg-surface text-gray-800 hover:bg-gray-50",
  ghost: "text-gray-600 hover:bg-gray-100",
  danger: "border border-red-200 bg-surface text-red-600 hover:bg-red-50",
  owe: "bg-owe text-white hover:brightness-95",
};
type Variant = keyof typeof buttonVariants;
const buttonBase =
  "inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60";

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ComponentProps<"button"> & { variant?: Variant }) {
  return <button className={`${buttonBase} ${buttonVariants[variant]} ${className}`} {...props} />;
}

export function ButtonLink({
  variant = "primary",
  className = "",
  ...props
}: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link className={`${buttonBase} ${buttonVariants[variant]} ${className}`} {...props} />;
}

// ST-09 (2026-12-08): notices shown after a redirect ("Expense deleted.") were never read aloud, because they are there
// when the page loads. The hidden <Announce> inside the box reads them (and form errors) a moment later. It carries the
// alert/status role now, so the box itself has none (two live regions would read the message twice).
export function FormMessage({ state }: { state?: { error?: string; message?: string } }) {
  if (state?.error) {
    return <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}<Announce text={state.error} alert /></p>;
  }
  if (state?.message) {
    return <p className="rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-700">{state.message}<Announce text={state.message} /></p>;
  }
  return null;
}

export function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">{children}</h2>
      {action}
    </div>
  );
}

// V1-5 (2026-12-09): one shade darker (700) so the white initial reads (5:1 or more; the 500s were as low as 2.1:1).
const avatarColors = ["bg-brand-500", "bg-sky-700", "bg-violet-700", "bg-amber-700", "bg-rose-700", "bg-teal-700", "bg-indigo-700"];

export function Avatar({ name, id, size = "md" }: { name: string; id: string; size?: "sm" | "md" | "lg" }) {
  const color = avatarColors[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % avatarColors.length];
  const sizes = { sm: "h-6 w-6 text-xs", md: "h-8 w-8 text-sm", lg: "h-10 w-10 text-base" };
  // ST-10: the initial repeats the name shown next to it, so screen readers skip it.
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center rounded-full font-semibold text-white ${color} ${sizes[size]}`}>
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

// A drawn chevron (SP-06, 2026-11-27: typed ‹ and the browser's ▶ looked different in every font). 1em, text color.
export function Chevron({ dir = "right", className = "" }: { dir?: "left" | "right" | "down"; className?: string }) {
  const d = { left: "M15 5l-7 7 7 7", right: "M9 5l7 7-7 7", down: "M5 9l7 7 7-7" }[dir];
  return (
    <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round"
      strokeLinejoin="round" aria-hidden className={`inline-block shrink-0 align-[-0.125em] ${className}`}>
      <path d={d} />
    </svg>
  );
}

function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} prefetch className="tap-pad inline-flex items-center gap-0.5 text-sm font-medium text-brand-600 hover:underline max-sm:-my-2.5 max-sm:py-2.5 max-sm:text-base">
      <Chevron dir="left" /> {children}
    </Link>
  );
}

// More drawn icons, the same line as the chevron. 1.25em, text color.
const icons = {
  search: "M20 20l-4-4M18 11a7 7 0 1 1-14 0a7 7 0 0 1 14 0z",
  download: "M12 4v11M7 11l5 5 5-5M5 20h14",
  close: "M6 6l12 12M18 6L6 18",
};
export function Icon({ name, className = "" }: { name: keyof typeof icons; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width="1.25em" height="1.25em" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"
      strokeLinejoin="round" aria-hidden className={`inline-block shrink-0 ${className}`}>
      <path d={icons[name]} />
    </svg>
  );
}

// A card that folds: "More details" on the expense form, "Record a different payment" on Settle up.
export function FoldCard({ title, sub, open, onOpen, children }: { title: string; sub?: React.ReactNode; open: boolean; onOpen: (open: boolean) => void; children: React.ReactNode }) {
  return (
    <details open={open} onToggle={(e) => onOpen(e.currentTarget.open)} className="group rounded-2xl border border-line bg-surface shadow-sm">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block font-semibold">{title}</span>
          {sub && <span className="block break-words text-sm text-gray-500">{sub}</span>}
        </span>
        <Chevron dir="down" className="text-gray-400 transition group-open:rotate-180" />
      </summary>
      <div className="space-y-4 border-t border-gray-100 px-5 py-4">{children}</div>
    </details>
  );
}

// The first line of every page: the back link, and what belongs at its right (the Live dot). The space to the title or card
// under it is the same everywhere (2026-12-24: it was tight on some pages and wide on others).
export function PageTop({ href, back, children }: { href: string; back: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-2.5 flex items-center justify-between gap-3">
      <BackLink href={href}>{back}</BackLink>
      {children}
    </div>
  );
}

// "Oct 16, 2026" from a YYYY-MM-DD date column (no timezone shifting).
export function formatDate(date: string, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" }) {
  return new Date(`${date.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
}
