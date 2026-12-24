import type { Line } from "@/lib/friends";
import { formatMoney } from "@/lib/money";

// One amount at the right of a row. On phones its words stand small above it, so the column stays narrow and the row short
// (P3, 2026-12-24); on wider screens they share a line.
export function Owed({ cents, currency, label }: { cents: number; currency: string; label: string }) {
  return (
    <span className={`block leading-tight ${cents > 0 ? "text-brand-600" : "text-owe"} max-sm:[&+&]:mt-1`}>
      <span className="max-sm:block max-sm:text-xs">{label}</span> <b className="whitespace-nowrap">{formatMoney(Math.abs(cents), currency)}</b>
    </span>
  );
}

// "owes you $30.00" / "you owe €12.00" per currency, or "settled up" (Friends tab and friend page).
export function OwedLines({ lines }: { lines: Line[] }) {
  if (lines.length === 0) return <span className="text-gray-400">settled up</span>;
  return lines.map((l) => <Owed key={l.currency} cents={l.cents} currency={l.currency} label={l.cents > 0 ? "owes you" : "you owe"} />);
}
