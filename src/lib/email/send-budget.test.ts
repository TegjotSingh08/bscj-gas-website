import { test } from "node:test";
import assert from "node:assert/strict";

import { isLimited, readLimit, sendBudget } from "./send-budget";

test("unset means no limit and nothing counted, so the pilot is unchanged", () => {
  assert.deepEqual(sendBudget({}), { maxAttempts: null, maxAccepted: null });
  assert.equal(isLimited(sendBudget({})), false);
});

test("either variable on its own switches counting on", () => {
  assert.deepEqual(sendBudget({ BSCJ_EMAIL_MAX_SEND_ATTEMPTS: "24", BSCJ_EMAIL_MAX_ACCEPTED: " 12 " }), { maxAttempts: 24, maxAccepted: 12 });
  assert.equal(isLimited(sendBudget({ BSCJ_EMAIL_MAX_ACCEPTED: "12" })), true);
});

test("anything unreadable fails closed to zero, and never widens a limit", () => {
  for (const bad of ["", " ", "abc", "-1", "1.5", "24 emails", "1e3", "9999999"]) {
    assert.equal(readLimit("X", { X: bad }), 0, JSON.stringify(bad));
  }
});
