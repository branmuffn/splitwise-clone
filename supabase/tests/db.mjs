// A throwaway in-memory Postgres (PGlite) with Supabase's stand-ins, shared by run-pglite.mjs and review-fixes.mjs.
// Install once, without changing package.json: npm install --no-save @electric-sql/pglite
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const root = fileURLToPath(new URL("../..", import.meta.url));
export const here = (...p) => path.join(root, ...p);

// schema.sql, then every migration in order (the order Brian ran them in).
export const defaultFiles = () => [
  here("supabase/schema.sql"),
  ...readdirSync(here("supabase/migrations")).filter((f) => f.endsWith(".sql")).sort().map((f) => here("supabase/migrations", f)),
];

// pg_cron only exists on Supabase; stub-supabase.sql has a small cron schema instead, so that one line is skipped here.
export const readSql = (file) => readFileSync(file, "utf8").replace(/^create extension if not exists pg_cron;$/m, "-- (pg_cron: stubbed)");

export async function newDb(onNotice = () => {}) {
  let PGlite;
  try {
    const spec = process.env.PGLITE_MODULE ? pathToFileURL(process.env.PGLITE_MODULE).href : "@electric-sql/pglite";
    ({ PGlite } = await import(spec));
  } catch {
    console.error("PGlite isn't installed. Run: npm install --no-save @electric-sql/pglite");
    process.exit(2);
  }
  const db = new PGlite();
  await db.exec(readFileSync(here("supabase/tests/stub-supabase.sql"), "utf8"), { onNotice });
  return db;
}

// One file, one transaction, like the Supabase SQL Editor.
export async function apply(db, file, onNotice = () => {}) {
  await db.exec(`begin;\n${readSql(file)}\n;commit;`, { onNotice });
}
