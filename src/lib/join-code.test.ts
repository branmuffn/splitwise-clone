import assert from "node:assert/strict";
import { test } from "node:test";
import { isJoinCode } from "./join-code.ts";

test("invite codes: 10 characters now, the older 6 still work, anything else is refused", () => {
  for (const ok of ["ABC123", "K7M2QX9HPR"]) assert.equal(isJoinCode(ok), true, ok);
  for (const no of ["", "ABC12", "ABC1234", "K7M2QX9HP", "K7M2QX9HPRS", "abc123", "ABC 23", "ABC123\n"]) assert.equal(isJoinCode(no), false, no);
});
