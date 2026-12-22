// The database hands out at most 1,000 rows per request (Supabase's default) and says nothing about the rest, so a group
// or a person with more expenses got a wrong balance (2026-12-22). This asks for the next 1,000 until there are no more.
export const PAGE = 1000;

type Answer<T> = { data: T[] | null; error: { message: string } | null };

// page(from, to): the same request with .range(from, to), in a fixed order that ends with the id.
// A failed request is an error, never "no expenses": a wrong balance would look like a right one.
export async function everyRow<T extends { id: string }>(page: (from: number, to: number) => PromiseLike<Answer<T>>): Promise<T[]> {
  const rows = new Map<string, T>(); // by id: a row added in between can push one onto the next page as well
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error || !data) throw new Error(`Could not load everything: ${error?.message ?? "no answer"}`);
    for (const row of data) rows.set(row.id, row);
    if (data.length < PAGE) return [...rows.values()];
  }
}
