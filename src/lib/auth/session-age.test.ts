import { test } from "node:test";
import assert from "node:assert/strict";

import { outlived, SESSION_MAX_AGE_SECONDS, signedInAt } from "./session-age";

test("a session ends eight hours after sign-in however often it is refreshed", () => {
  const start = 1_800_000_000;
  // Refreshed a minute ago: `iat` is new, the stamp is not.
  const refreshed = (now: number) => signedInAt({ signedInAt: start, iat: now - 60 }, now);
  assert.equal(outlived(refreshed(start + SESSION_MAX_AGE_SECONDS - 1), start + SESSION_MAX_AGE_SECONDS - 1), false);
  assert.equal(outlived(refreshed(start + SESSION_MAX_AGE_SECONDS), start + SESSION_MAX_AGE_SECONDS), true);
});

test("a token from before the stamp counts from when it was issued", () => {
  assert.equal(signedInAt({ iat: 100 }, 500), 100);
  assert.equal(signedInAt({}, 500), 500);
});
