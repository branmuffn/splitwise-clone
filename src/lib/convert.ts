// Currency conversion for display. Rates are "units per 1 USD" (open.er-api.com format).
import type { Balances, Transfer } from "./balances.ts";
import { formatMoney, minorDigits } from "./money.ts";

export type Rates = Record<string, number>;

export function convertMinor(minor: number, from: string, to: string, rates: Rates): number | null {
  if (from === to) return minor;
  const rFrom = rates[from];
  const rTo = rates[to];
  if (!rFrom || !rTo) return null;
  const major = minor / 10 ** minorDigits(from);
  return Math.round((major / rFrom) * rTo * 10 ** minorDigits(to));
}

// Collapse per-currency balances into one currency. Rounding can leave the total a cent
// or two off zero; that residual goes to the largest balance so it still sums to zero.
export function convertBalances(
  balances: Map<string, Map<string, number>>,
  target: string,
  rates: Rates,
): { net: Map<string, number>; missing: string[] } {
  const net = new Map<string, number>();
  const missing: string[] = [];
  for (const [currency, inner] of balances) {
    for (const [user, cents] of inner) {
      const c = convertMinor(cents, currency, target, rates);
      if (c === null) {
        if (!missing.includes(currency)) missing.push(currency);
        continue;
      }
      net.set(user, (net.get(user) ?? 0) + c);
    }
  }
  const residual = [...net.values()].reduce((a, b) => a + b, 0);
  if (residual !== 0 && net.size > 0) {
    const [biggest] = [...net].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
    net.set(biggest, net.get(biggest)! - residual);
  }
  return { net, missing };
}

// Settle up in one currency (Brian, 2026-12-17, option A): does the group owe in more than one currency, or in one that
// isn't the target? Then the page offers "All in <target>" (the default) or "By currency".
export function needsOneCurrencyChoice(balances: Balances, target: string): boolean {
  const used = [...balances].filter(([, inner]) => [...inner.values()].some((c) => c !== 0)).map(([cur]) => cur);
  return used.length > 1 || (used.length === 1 && used[0] !== target);
}

// The suggested payments, all in the target currency. null when a currency has no rate: then the page settles by
// currency instead of silently leaving that money out.
// Brian 12-18 (2b): debts must settle fully, with no cents coming back when rates move. So each row is one PAIR of
// people: it adds up that pair's per-currency payments (converted, only for showing the total), and "Mark as paid"
// records those parts in their own currencies. Paying every row leaves every currency at exactly zero.
export type SettleRow = Transfer & { parts: Transfer[] };

// `transfers` is the group's own list (groupTransfers), so with "Simplify group debts" off every pair's debt is cleared too
// (review 2026-12-21, M1: simplifying here left a circle of debts behind).
export function oneCurrencyTransfers(transfers: Transfer[], target: string, rates: Rates): SettleRow[] | null {
  const byPair = new Map<string, { a: string; b: string; total: number; parts: Transfer[] }>();
  for (const t of transfers) {
    const c = convertMinor(t.cents, t.currency, target, rates);
    if (c === null) return null;
    const [a, b] = t.from < t.to ? [t.from, t.to] : [t.to, t.from];
    const key = `${a}|${b}`;
    const row = byPair.get(key) ?? { a, b, total: 0, parts: [] };
    row.total += t.from === a ? c : -c; // positive: a pays b
    row.parts.push(t);
    byPair.set(key, row);
  }
  return [...byPair.values()].map(({ a, b, total, parts }) => {
    const aPays = total > 0 || (total === 0 && parts[0].from === a);
    return { from: aPays ? a : b, to: aPays ? b : a, cents: Math.abs(total), currency: target, parts };
  });
}

// What a row shows: "≈$20.00", or the real amounts when that would round to zero ("₩3", M3).
export function rowAmount(row: SettleRow): string {
  if (row.cents > 0) return `≈${formatMoney(row.cents, row.currency)}`;
  return row.parts.map((p, i) => `${i === 0 ? "" : p.from === row.from ? " + " : " − "}${formatMoney(p.cents, p.currency)}`).join("");
}
