import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  checkReturnReason,
  MAX_RETURN_REASON,
  MIN_RETURN_REASON,
} from "./release";

describe("the reason a record is sent back", () => {
  test("is required, and says so in words the office can act on", () => {
    for (const value of ["", "   ", "\n\t", "ab", null, undefined, 12, {}]) {
      const result = checkReturnReason(value);
      assert.equal(result.ok, false, JSON.stringify(value));
      assert.match((result as { error: string }).error, /Say what needs correcting/);
    }
  });

  test("is tidied: trimmed, with runs of whitespace made single spaces", () => {
    const result = checkReturnReason("  The flue   reading\n\nis wrong. ");
    assert.deepEqual(result, { ok: true, reason: "The flue reading is wrong." });
  });

  test("has a floor and a ceiling", () => {
    assert.equal(checkReturnReason("x".repeat(MIN_RETURN_REASON)).ok, true);
    assert.equal(checkReturnReason("x".repeat(MAX_RETURN_REASON)).ok, true);
    const over = checkReturnReason("x".repeat(MAX_RETURN_REASON + 1));
    assert.equal(over.ok, false);
    assert.match((over as { error: string }).error, /longer than/);
  });
});
