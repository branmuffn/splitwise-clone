// Second look (Brian, 2026-12-16): the add-expense form keeps Description, Amount, Paid by and Split on top and folds
// Category, Date, Repeat, Notes and Receipt into one "More details" section. These helpers decide when that section
// opens by itself and what its one-line summary says. Pure, so they are unit-tested.

export type MoreDetails = {
  category: string;
  notes: string;
  repeat: string;
  hasReceipt: boolean;
};

// Open "More details" by itself only when editing an expense that already uses one of the folded fields, so nothing
// someone set earlier is hidden from them. A new expense always starts folded. The date is not counted: the summary line
// always shows it ("Today" or the day), so a changed date is never hidden.
export function moreDetailsInUse(editing: boolean, d: MoreDetails): boolean {
  if (!editing) return false;
  return d.category !== "general" || d.notes.trim() !== "" || d.repeat !== "none" || d.hasReceipt;
}

// "Today" for today's date (YYYY-MM-DD, the viewer's own day), otherwise a short date like "Dec 3, 2026".
export function dayLabel(date: string, today: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "No date";
  if (date === today) return "Today";
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}
