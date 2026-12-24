import type { PaymentLine } from "@/lib/group-view";
import { Avatar } from "./ui";

const tones = { in: "text-brand-600", out: "text-owe", other: "text-gray-600" };

// One payment on one row (P2 and P4, 2026-12-24), the same on the group page and on Settle up: picture, the other person's
// name, "owes you $20.00" under it, the buttons at the right. The words keep the width of the amount; when the buttons don't
// fit beside that (a 360 px phone, large text), they go under it instead of touching it.
export function PaymentRow({ line, amount, picked, children }: { line: PaymentLine; amount: string; picked?: boolean; children: React.ReactNode }) {
  return (
    <li className={`flex flex-wrap items-center gap-x-2.5 gap-y-1.5 px-4 py-2.5 ${picked ? "bg-brand-50" : ""}`}>
      <Avatar name={line.name} id={line.id} />
      <span className="w-min min-w-0 grow break-words leading-snug">
        <span className="block font-medium">{line.name}</span>{" "}
        <span className={`block text-sm ${tones[line.tone]}`}>
          {line.words} <b className="whitespace-nowrap font-semibold">{amount}</b>
        </span>
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-1">{children}</span>
    </li>
  );
}

// A long list shows its first rows; the rest is one tap away. Your own payments come first (orderSuggestions).
export function PaymentList({ rows, first }: { rows: React.ReactNode[]; first: number }) {
  return (
    <>
      <ul className="divide-y divide-gray-100">{rows.slice(0, first)}</ul>
      {rows.length > first && (
        <details className="group/more border-t border-gray-100">
          <summary className="flex min-h-11 cursor-pointer list-none items-center px-4 text-sm font-semibold text-brand-600 hover:bg-gray-50 [&::-webkit-details-marker]:hidden">
            <span className="group-open/more:hidden">Show {rows.length - first} more</span>
            <span className="hidden group-open/more:inline">Hide</span>
          </summary>
          <ul className="divide-y divide-gray-100 border-t border-gray-100">{rows.slice(first)}</ul>
        </details>
      )}
    </>
  );
}
