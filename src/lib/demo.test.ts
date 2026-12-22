import assert from "node:assert/strict";
import { test } from "node:test";
import { demoJoinError } from "./demo.ts";

// Review 2026-12-21, M10: a demo account that joined a real group would leave its expenses tied to a throwaway account.
test("demo accounts can't join real groups; everyone else can", () => {
  assert.match(demoJoinError("demo-1a2b3c@example.com")!, /demo/);
  for (const email of ["ann@mail.test", "", undefined, "demo-fan@mail.test"]) assert.equal(demoJoinError(email), null, String(email));
});
