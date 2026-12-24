// Small bugs from the look review (2026-12-24), checked in every page and component so the same kind can't come back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const src = fileURLToPath(new URL("..", import.meta.url));
const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => f.endsWith(".tsx")).map((f) => ({ f, s: readFileSync(src + f, "utf8").replace(/^\s*\/\/.*$/gm, "") }));
const where = (bad: RegExp) => files.filter(({ s }) => bad.test(s)).map(({ f }) => f);

test("no side-by-side dividers in a grid: they also draw a line after the last column when a full-width row follows", () => {
  assert.deepEqual(where(/className="[^"]*\bgrid\b[^"]*\bdivide-x\b/), []);
});

test("an avatar gets the real name, never 'You' (it showed a Y)", () => {
  assert.deepEqual(where(/<Avatar name=\{you/), []);
});

test("'you' is small in the middle of a sentence", () => {
  assert.deepEqual(where(/\b(?:by|to|removed|added|→) \{(?:youOr|who)\(/), []);
});

test("fold arrows are drawn (Chevron), never typed", () => {
  assert.deepEqual(where(/[▾▴▸▼▲▶]|>[‹›]</), []);
});

test("no form sends the same hidden field twice", () => {
  for (const { f, s } of files) for (const form of s.split(/<(?:form|SafeForm)\b/).slice(1)) {
    const names = [...form.split(/<\/(?:form|SafeForm)>/)[0].matchAll(/type="hidden" name="(\w+)"/g)].map((m) => m[1]);
    assert.equal(new Set(names).size, names.length, `${f}: ${names}`);
  }
});
