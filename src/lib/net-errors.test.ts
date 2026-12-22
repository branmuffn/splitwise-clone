import assert from "node:assert/strict";
import { test } from "node:test";
import { isNetworkError } from "./net-errors.ts";

// Review 2026-12-21, H8 and M7: only a real "nothing got through" counts as no connection.
test("what Chrome, Firefox and Safari say when nothing gets through", () => {
  for (const m of ["Failed to fetch", "network error", "NetworkError when attempting to fetch resource.", "Error in input stream", "Load failed", "The network connection was lost.", "The Internet connection appears to be offline."])
    assert.equal(isNetworkError(new TypeError(m)), true, m);
  assert.equal(isNetworkError(new DOMException("The user aborted a request.", "AbortError")), true);
});
test("a bug, an old page or an odd answer from the site is not 'no connection'", () => {
  for (const e of [new TypeError("Cannot read properties of undefined (reading 'x')"), new Error("An unexpected response was received from the server."), new Error("Server Action \"x\" was not found on the server."), "Failed to fetch", null])
    assert.equal(isNetworkError(e), false, String(e));
});
