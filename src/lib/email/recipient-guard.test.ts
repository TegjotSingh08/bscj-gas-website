import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { allowedRecipients, isRecipientAllowed, RECIPIENT_ALLOWLIST_VARIABLE } from "./recipient-guard";

const V = RECIPIENT_ALLOWLIST_VARIABLE;

describe("the recipient allowlist", () => {
  test("unset means no restriction (the pilot and ordinary deployments)", () => {
    assert.equal(allowedRecipients({}), null);
    assert.equal(isRecipientAllowed("anyone@example.com", {}), true);
  });

  test("set: only the listed addresses, compared case-insensitively and trimmed", () => {
    const env = { [V]: "Owner@Example.com, second@example.org;  third@example.net" };
    assert.equal(isRecipientAllowed("owner@example.com", env), true);
    assert.equal(isRecipientAllowed("  SECOND@EXAMPLE.ORG ", env), true);
    assert.equal(isRecipientAllowed("third@example.net", env), true);
    assert.equal(isRecipientAllowed("stranger@example.com", env), false);
  });

  test("exact addresses only: no domain, no wildcard, no sub-address trick", () => {
    const env = { [V]: "owner@example.com" };
    assert.equal(isRecipientAllowed("owner@example.com.evil.test", env), false);
    assert.equal(isRecipientAllowed("x.owner@example.com", env), false);
    assert.equal(isRecipientAllowed("owner+tag@example.com", env), false);
    const wild = { [V]: "*@example.com, example.com" };
    assert.equal(isRecipientAllowed("owner@example.com", wild), false, "a wildcard matches nothing but itself");
    assert.equal(isRecipientAllowed("example.com", wild), false);
  });

  test("set but empty, or nothing valid, fails closed: nothing is allowed", () => {
    for (const value of ["", "   ", "not-an-address", ",;"]) {
      assert.equal(allowedRecipients({ [V]: value })?.size, 0, JSON.stringify(value));
      assert.equal(isRecipientAllowed("owner@example.com", { [V]: value }), false);
    }
  });
});
