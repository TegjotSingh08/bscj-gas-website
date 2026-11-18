import { test } from "node:test";
import assert from "node:assert/strict";

import { budgetAllows, readLimit, sendBudget } from "./send-budget";

test("unset means no limit, so the pilot is unchanged", () => {
  assert.deepEqual(sendBudget({}), { maxAttempts: null, maxDelivered: null });
  assert.equal(budgetAllows(sendBudget({}), { attempts: 1_000_000, delivered: 1_000_000 }), true);
});

test("a number is the limit; reaching it stops further attempts", () => {
  const budget = sendBudget({ BSCJ_EMAIL_MAX_SEND_ATTEMPTS: "24", BSCJ_EMAIL_MAX_DELIVERED: "12" });
  assert.deepEqual(budget, { maxAttempts: 24, maxDelivered: 12 });
  assert.equal(budgetAllows(budget, { attempts: 23, delivered: 11 }), true);
  assert.equal(budgetAllows(budget, { attempts: 24, delivered: 5 }), false);
  assert.equal(budgetAllows(budget, { attempts: 5, delivered: 12 }), false);
});

test("anything unreadable fails closed to zero, and never widens the limit", () => {
  for (const bad of ["", " ", "abc", "-1", "1.5", "24 emails", "1e3", "9999999"]) {
    assert.equal(readLimit("X", { X: bad }), 0, JSON.stringify(bad));
  }
  assert.equal(budgetAllows(sendBudget({ BSCJ_EMAIL_MAX_SEND_ATTEMPTS: "twelve" }), { attempts: 0, delivered: 0 }), false);
});
