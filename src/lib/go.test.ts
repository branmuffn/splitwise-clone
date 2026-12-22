import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

test("every action moves on with go(), so no page from before the save is shown", () => {
  const files = readdirSync("src/app", { recursive: true }).map((f) => `src/app/${f}`).filter((f) => /actions\.ts$/.test(f));
  assert.ok(files.length >= 6, String(files.length));
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    assert.match(src, /^"use server"/, f);
    assert.doesNotMatch(src, /\bredirect\(/, `${f}: use go() from "@/lib/go"`);
  }
});
