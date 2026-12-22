import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanJoinCode, isJoinCode } from "./join-code.ts";

test("invite codes: 10 characters now, the older 6 still work, anything else is refused", () => {
  for (const ok of ["ABC123", "K7M2QX9HPR"]) assert.equal(isJoinCode(ok), true, ok);
  for (const no of ["", "ABC12", "ABC1234", "K7M2QX9HP", "K7M2QX9HPRS", "abc123", "ABC 23", "ABC123\n"]) assert.equal(isJoinCode(no), false, no);
});

test("invite codes of 10 and the older 6 are accepted, however they are typed", () => {
  for (const t of ["AB12CD34EF", " ab12c d34ef ", "AB12C-D34EF", "https://split-tea.vercel.app/join/ab12cd34ef?x=1"]) assert.equal(cleanJoinCode(t), "AB12CD34EF");
  assert.ok(isJoinCode("AB12CD34EF") && isJoinCode("AB12CD"));
  for (const t of ["", "AB12C", "AB12CD3", "AB12CD34EFG", "AB12_D"]) assert.ok(!isJoinCode(t), t);
});

test("the form on the home page uses that same rule (it still wanted 6 after codes grew to 10, 2026-12-22)", () => {
  const src = readFileSync(new URL("../app/groups/actions.ts", import.meta.url), "utf8");
  assert.match(src, /isJoinCode\(code\)/);
  assert.doesNotMatch(src, /\{6\}/);
});
