// What the bar at the bottom of the expense form says beside the button (P5, 2026-12-24): the result of the split in two
// short lines. Pure, so it is unit-tested.
import { formatMoney } from "./money.ts";
import { splitHeading, type Share, type SplitType } from "./splits.ts";

export function splitSummary({ type, amount, currency, shares, people, me, error }: {
  type: SplitType;
  amount: number;
  currency: string;
  shares: Share[];
  people: number; // ticked, for an equal split: with a tiny amount some pay nothing
  me: string;
  error: string;
}): { main: string; sub: string; wrong?: boolean } {
  if (!amount) return { main: formatMoney(0, currency), sub: type === "itemized" ? error || "Add the items" : "Type an amount" };
  if (error) return { main: "Not ready yet", sub: error, wrong: true };
  const how = splitHeading(type).replace("Split ", "");
  if (type === "equal") {
    const cents = shares.map((s) => s.share_cents), high = Math.max(...cents), low = cents.length < people ? 0 : Math.min(...cents);
    return {
      main: `${low === high ? "" : `${formatMoney(low, currency)} to `}${formatMoney(high, currency)}${people > 1 ? " each" : ""}`,
      sub: `${people} ${people === 1 ? "person" : "people"}, ${how}`,
    };
  }
  const mine = shares.find((s) => s.user_id === me)?.share_cents ?? 0;
  return { main: `Your part ${formatMoney(mine, currency)}`, sub: `of ${formatMoney(amount, currency)}, ${how}` };
}
