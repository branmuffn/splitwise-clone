// V2 phone-fit picks (2026-12-09): checked against the real class lists, so a later edit that brings back the old
// small-phone bugs fails here. The page-level look was checked in Firefox and Chromium at 320, 360, 412 and 640 px.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const form = read("../app/groups/expense-form.tsx");
const group = read("../app/groups/[id]/page.tsx");
const stats = read("../app/groups/[id]/stats/page.tsx");

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? tsxFiles(p) : p.endsWith(".tsx") ? [p] : [];
  });
}
const app = fileURLToPath(new URL("../app", import.meta.url));
const comps = fileURLToPath(new URL("../components", import.meta.url));
const all = [...tsxFiles(app), ...tsxFiles(comps)].map((p) => ({ p, s: readFileSync(p, "utf8") }));

test("V2-1: split rows give the name its own line on phones and a real 6rem box from sm up", () => {
  // The field's own w-full beat a plain w-24, so the box took the whole row and names showed one letter per line.
  assert.match(form, /className="py-1\.5 text-right sm:w-24!"/);
  assert.doesNotMatch(form, /className="w-24 py-1\.5/);
  assert.match(form, /max-sm:flex-wrap/);
  assert.match(form, /max-sm:basis-\[calc\(100%-2\.75rem\)\]/);
  assert.match(form, /max-sm:ml-11 max-sm:flex-1/);
});

test("V2-2: names wrap instead of ending in '...'", () => {
  const cut = all.filter(({ s }) => /className="[^"]*\btruncate\b/.test(s)).map(({ p }) => p);
  assert.deepEqual(cut, [], `still cut off with "...": ${cut.join(", ")}`);
  // Expense rows keep a 5.5rem name column so words wrap whole; the amount column may wrap instead.
  assert.equal((group.match(/min-w-\[5\.5rem\] flex-1/g) ?? []).length, 2);
  assert.match(group, /max-\[359px\]:sr-only/);
});

test("V2-3: the month chart fits the card and shows one letter per month on phones past 6 months", () => {
  assert.match(stats, /relative min-w-0 flex-1/);
  assert.match(stats, /cols\.length > 6 \? <><span className="max-sm:sr-only">\{c\.label\}<\/span><span aria-hidden className="sm:hidden">\{c\.label\.slice\(0, 1\)\}<\/span><\/>/);
  assert.match(stats, /whitespace-nowrap text-\[11px\]/);
});

test("V2-4: suggested payments let Remind / Mark paid drop under the name", () => {
  const row = read("../components/payment-row.tsx");
  assert.match(row, /<li className=\{`flex flex-wrap /);
  assert.match(row, /w-min min-w-0 grow break-words/); // as wide as the amount, so the buttons drop instead of touching it
  assert.match(row, /<b className="whitespace-nowrap/);
});

test("a plus or minus sign is never glued to an amount by hand (it could break onto its own line)", () => {
  const glued = all.filter(({ s }) => /"[+−-]"\s*:\s*"[+−-]"\s*\}\$\{/.test(s)).map(({ p }) => p);
  assert.deepEqual(glued, [], `use formatSignedMoney: ${glued.join(", ")}`);
});
