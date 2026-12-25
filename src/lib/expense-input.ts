// Reads and checks the expense form, the same way on the phone (before an expense is kept offline) and on the server.
// Pure, so it is unit-tested. Review 2026-12-21: H2, L3, M8.
import { CATEGORIES } from "./categories.ts";
import { dateError } from "./dates.ts";
import { decimalsHint, isCurrency, parseAmount, toDecimalString } from "./money.ts";
import { computeItemized, computeSplit, SPLIT_TYPES, type BillItem, type Share, type SplitType } from "./splits.ts";

export const REPEATS = ["none", "weekly", "biweekly", "monthly", "yearly"] as const;
export type Repeat = (typeof REPEATS)[number];
export type Get = (field: string) => string;
export type SplitDetails = { values?: Record<string, string>; items?: BillItem[]; tax_cents?: number; tip_cents?: number };

export type ExpenseInput = {
  description: string;
  amount: number;
  currency: string;
  paidBy: string;
  category: string;
  notes: string;
  date: string;
  splitType: SplitType;
  repeat: Repeat;
  shares: Share[];
  details: SplitDetails | null;
};
export type DetailsInput = Pick<ExpenseInput, "description" | "category" | "notes" | "date" | "repeat">;
type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

const no = (error: string) => ({ ok: false as const, error });

// Everything that isn't money: title, category, date, notes, repeat.
export function readDetails(get: Get, now = new Date()): Result<{ details: DetailsInput }> {
  const t = (k: string) => get(k).trim();
  const description = t("description"), category = t("category") || "general", notes = t("notes"), date = t("expense_date");
  const repeat = (t("repeat_interval") || "none") as Repeat;
  if (!description) return no("What was this expense for?");
  if (description.length > 120) return no("Description is too long.");
  if (!CATEGORIES.some((c) => c.value === category)) return no("Choose a category.");
  if (notes.length > 1000) return no("Notes are too long.");
  const badDate = dateError(date, now);
  if (badDate) return no(badDate);
  if (!REPEATS.includes(repeat)) return no("Choose how often it repeats.");
  return { ok: true, details: { description, category, notes, date, repeat } };
}

// `fields` are the names the form sent. A person in it who isn't a member any more (left, or took over by "That's me")
// stops the save: dropping them would quietly change everyone else's share.
export function readExpense(get: Get, fields: Iterable<string>, memberIds: string[], now = new Date()): Result<{ expense: ExpenseInput }> {
  const t = (k: string) => get(k).trim();
  const head = readDetails(get, now);
  if (!head.ok) return head;
  const currency = t("currency"), paidBy = t("paid_by"), splitType = t("split_type") as SplitType;
  if (!isCurrency(currency)) return no("Choose a currency.");
  if (!paidBy) return no("Choose who paid.");
  if (!SPLIT_TYPES.some((x) => x.value === splitType)) return no("Choose how to split.");
  if (memberIds.length === 0) return no("You're not a member of this group.");
  if (!memberIds.includes(paidBy)) return no("The payer must be a group member.");

  const box = splitType === "equal" ? /^include_(.+)$/ : splitType === "itemized" ? /^item_\d+_who_(.+)$/ : /^value_(.+)$/;
  for (const f of fields) {
    const id = box.exec(f)?.[1];
    if (id && !memberIds.includes(id) && t(f)) return no("The group's members changed since you opened this. Reload the page and check the split.");
  }

  let amount: number, shares: Share[], details: SplitDetails | null = null;
  if (splitType === "itemized") {
    const count = Math.min(50, Number(t("item_count")) || 0);
    const items: BillItem[] = [];
    for (let i = 0; i < count; i++) {
      const name = t(`item_${i}_name`).slice(0, 80);
      const priceText = t(`item_${i}_price`);
      if (!name && !priceText) continue;
      const price = parseAmount(priceText, currency);
      if (price === null) return no(`Enter a valid price for “${name || `item ${i + 1}`}”.`);
      items.push({ name, price_cents: price, user_ids: memberIds.filter((id) => t(`item_${i}_who_${id}`) === "on") });
    }
    const tax = parseAmount(t("tax") || "0", currency, true);
    const tip = parseAmount(t("tip") || "0", currency, true);
    if (tax === null || tip === null) return no("Enter valid tax and tip amounts.");
    const result = computeItemized({ items, tax_cents: tax, tip_cents: tip }, memberIds);
    if (!result.ok) return no(result.error);
    amount = result.total;
    shares = result.shares;
    details = { items, tax_cents: tax, tip_cents: tip };
  } else {
    const parsed = parseAmount(t("amount"), currency);
    if (parsed === null) return no(`Enter a valid amount${decimalsHint(currency)}.`);
    amount = parsed;
    const included = new Set(memberIds.filter((id) => t(`include_${id}`) === "on"));
    const values = Object.fromEntries(memberIds.map((id) => [id, t(`value_${id}`)]));
    const split = computeSplit(splitType, amount, currency, memberIds, included, values);
    if (!split.ok) return no(split.error);
    shares = split.shares;
    if (splitType === "percent" || splitType === "shares") {
      details = { values: Object.fromEntries(Object.entries(values).filter(([, v]) => v)) };
    }
  }
  return { ok: true, expense: { ...head.details, amount, currency, paidBy, splitType, shares, details } };
}

// ---- Editing ----

export type ItemRow = { name: string; price: string; who: string[] };
// What the form starts from.
export type ExpenseDefaults = {
  description: string;
  amount: string;
  currency: string;
  paidBy: string;
  category: string;
  notes: string;
  date: string;
  splitType: SplitType;
  included: string[];
  values: Record<string, string>;
  items: ItemRow[];
  tax: string;
  tip: string;
  repeat: string;
  hasReceipt: boolean;
};
export type StoredExpense = {
  description: string;
  amount_cents: number;
  currency: string;
  paid_by: string;
  category: string;
  notes: string | null;
  expense_date: string;
  split_type: SplitType;
  split_details: unknown;
  repeat_interval: Repeat;
  receipt_path: string | null;
  updated_at: string;
  splits: Share[];
};

// The form filled in again from an expense kept on this phone, so one that couldn't be sent can be corrected (T3 A, 2026-12-22).
export function queuedDefaults(entries: [string, string][], from: ExpenseDefaults, memberIds: string[]): ExpenseDefaults {
  const f = new Map(entries), get = (k: string, or = "") => f.get(k) ?? or;
  const splitType = SPLIT_TYPES.some((x) => x.value === get("split_type")) ? (get("split_type") as SplitType) : from.splitType;
  const count = Math.min(50, Number(get("item_count")) || 0);
  return {
    ...from,
    description: get("description"), amount: get("amount"), currency: get("currency", from.currency),
    paidBy: memberIds.includes(get("paid_by")) ? get("paid_by") : from.paidBy,
    category: get("category", from.category), notes: get("notes"), date: get("expense_date", from.date),
    repeat: get("repeat_interval", from.repeat), splitType,
    included: splitType === "equal" ? memberIds.filter((id) => get(`include_${id}`) === "on") : from.included,
    values: Object.fromEntries(memberIds.filter((id) => f.has(`value_${id}`)).map((id) => [id, get(`value_${id}`)])),
    items: count ? Array.from({ length: count }, (_, i) => ({ name: get(`item_${i}_name`), price: get(`item_${i}_price`), who: memberIds.filter((id) => get(`item_${i}_who_${id}`) === "on") })) : from.items,
    tax: get("tax"), tip: get("tip"),
  };
}

export function editDefaults(e: StoredExpense, memberIds: string[]): ExpenseDefaults {
  const details = (e.split_details ?? {}) as SplitDetails;
  const shareOf = (uid: string) => e.splits.find((s) => s.user_id === uid)?.share_cents ?? 0;
  const withShare = memberIds.filter(shareOf);
  const amounts = Object.fromEntries(withShare.map((id) => [id, toDecimalString(shareOf(id), e.currency)]));
  let values: Record<string, string> = {};
  if (e.split_type === "exact") {
    values = amounts;
  } else if (e.split_type === "percent" || e.split_type === "shares") {
    // Prefer the exact numbers that were typed; fall back to reconstructing from amounts.
    values = details.values ?? Object.fromEntries(withShare.map((id) => [
      id,
      e.split_type === "percent" ? String(Math.round((shareOf(id) / e.amount_cents) * 10000) / 100) : toDecimalString(shareOf(id), e.currency),
    ]));
  }
  const d: ExpenseDefaults = {
    description: e.description,
    amount: toDecimalString(e.amount_cents, e.currency),
    currency: e.currency,
    paidBy: e.paid_by,
    category: e.category,
    notes: e.notes ?? "",
    date: e.expense_date,
    splitType: e.split_type,
    included: e.splits.map((s) => s.user_id),
    values,
    items: details.items?.length
      ? details.items.map((i) => ({ name: i.name, price: toDecimalString(i.price_cents, e.currency), who: i.user_ids.filter((u) => memberIds.includes(u)) }))
      : [0, 1, 2].map(() => ({ name: "", price: "", who: memberIds })),
    tax: details.tax_cents ? toDecimalString(details.tax_cents, e.currency) : "",
    tip: details.tip_cents ? toDecimalString(details.tip_cents, e.currency) : "",
    repeat: e.repeat_interval,
    hasReceipt: Boolean(e.receipt_path),
  };
  // M4: "That's me" (before 2026-12-22) could leave shares that the split type no longer explains, e.g. "Equally" with 60 and
  // 30. Saving would then split it again, so it opens as By amount with the real shares. A leftover cent doesn't count.
  const everyoneHere = [e.paid_by, ...e.splits.map((s) => s.user_id)].every((id) => memberIds.includes(id));
  if (everyoneHere && e.split_type !== "exact" && !explains(d, details, e, memberIds)) return { ...d, splitType: "exact", values: amounts };
  return d;
}

function explains(d: ExpenseDefaults, details: SplitDetails, e: StoredExpense, memberIds: string[]): boolean {
  const items = details.items ?? [];
  const r = e.split_type === "itemized"
    ? computeItemized({ items, tax_cents: details.tax_cents ?? 0, tip_cents: details.tip_cents ?? 0 }, memberIds)
    : computeSplit(e.split_type, e.amount_cents, e.currency, memberIds, new Set(d.included), d.values);
  const slack = 1 + items.length; // each item (and the total) has its own leftover cent
  const of = (shares: Share[], id: string) => shares.find((s) => s.user_id === id)?.share_cents ?? 0;
  return r.ok && memberIds.every((id) => Math.abs(of(r.shares, id) - of(e.splits, id)) <= slack);
}

// H2: is everything about the money (amount, currency, payer, split) exactly as the Edit form opened it? Then an expense
// with someone who left can keep its stored payer and shares while the title, date, category or notes change.
export function sameMoney(get: Get, d: ExpenseDefaults, memberIds: string[]): boolean {
  const same = (k: string, v: string | undefined) => get(k).trim() === (v ?? "").trim();
  if (!same("currency", d.currency) || !same("paid_by", d.paidBy) || !same("split_type", d.splitType)) return false;
  if (d.splitType === "itemized") {
    return same("item_count", String(d.items.length)) && same("tax", d.tax) && same("tip", d.tip) && d.items.every((it, i) =>
      same(`item_${i}_name`, it.name) && same(`item_${i}_price`, it.price) && memberIds.every((id) => same(`item_${i}_who_${id}`, it.who.includes(id) ? "on" : "")));
  }
  if (!same("amount", d.amount)) return false;
  if (d.splitType === "equal") return memberIds.every((id) => same(`include_${id}`, d.included.includes(id) ? "on" : ""));
  return memberIds.every((id) => same(`value_${id}`, d.values[id]));
}

// Messages for an expense with someone who left. `who` is their name(s), or nothing when it isn't known.
// handOver: the database has "Hand over" (2026-12-25), so there is a way out without them.
export const payerLeftMessage = (who?: string, handOver = false) =>
  `${who ? `${who} paid for this and` : "The person who paid for this"} left the group, so it can't be changed unless they join again${handOver ? " or their part is handed over in Group settings" : ""}.`;
// The notice at the top of the form (T2 A): the first part is bold.
export const leftNotice = (payer: boolean, who?: string): [string, string] => payer
  ? [`${who || "The person who paid for this"} left the group.`, "They paid for this, so it can't be changed unless they join again."]
  : [`${who || "Someone in this expense"} left the group.`, "The amount, payer and split stay as they are. You can still change the title, category, date and notes."];
export const moneyLockedMessage = (who?: string) =>
  `${who || "Someone in this expense"} left this group, so the amount, payer and split can't be changed. You can still change the title, category, date and notes.`;
// They were settled up when they left. Without this expense or payment they no longer are, and nobody could pay them (Brian, 2026-12-24).
export const cantDeleteMessage = (what: "expense" | "payment", who?: string, handOver = false) =>
  `${who || `Someone in this ${what}`} left the group, so this ${what} can't be deleted: it would leave a debt nobody can settle.${
    !handOver ? " If they join again with the group's link, it can." : what === "payment" ? " Hand over their part in Group settings first, then it can." : ""}`;
export const cantRepeatMessage = (who?: string) => `${who || "Someone in this expense"} left this group, so this expense can't repeat.`;
