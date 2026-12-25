// Words for "Hand over" (2026-12-25).
export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

const count = (n: number, one: string) => (n > 0 ? `${n} ${one}${n === 1 ? "" : "s"}` : "");

// "7 expenses and 1 payment move to this person."
export function moving(p: { expenses: number; payments: number }) {
  const parts = [count(p.expenses, "expense"), count(p.payments, "payment")].filter(Boolean);
  return `${parts.join(" and ")} ${p.expenses + p.payments === 1 ? "moves" : "move"} to this person.`;
}
