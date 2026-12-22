// What a group's page listens to. A deleted row's message holds only its id (Supabase can't filter deletions), so with
// the group filter alone nobody else saw a deletion: their page kept the old balance until a reload (2026-12-22).
const TABLES = ["expenses", "expense_splits", "payments", "group_members", "expense_comments", "groups"] as const;
const DELETED = ["expenses", "payments", "expense_comments"] as const;

export type Listen = { event: "*" | "DELETE"; schema: "public"; table: string; filter?: string };

export function liveTables(groupId: string): Listen[] {
  return [
    ...TABLES.map((table): Listen => ({ event: "*", schema: "public", table, filter: table === "groups" ? `id=eq.${groupId}` : `group_id=eq.${groupId}` })),
    ...DELETED.map((table): Listen => ({ event: "DELETE", schema: "public", table })),
  ];
}
