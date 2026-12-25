import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { openSecret } from "@/lib/access/secret";
import { openSetup, openStored, sealSetup, sealStored, secondStepAvailable } from "./second-step-secret";

const original = { ...process.env };
beforeEach(() => {
  process.env.AUTH_SECRET = "a-long-enough-test-secret-value-for-hkdf";
  delete process.env.ACCESS_SECRET_KEY;
});
afterEach(() => {
  process.env = { ...original };
});

const secret = randomBytes(20);

describe("the sealed authenticator secret", () => {
  test("round-trips, is different every time, and shows nothing of the secret", () => {
    const sealed = sealStored("account-a", { secret, lastStep: 7 })!;
    assert.deepEqual(openStored("account-a", sealed), { secret, lastStep: 7 });
    assert.notEqual(sealed, sealStored("account-a", { secret, lastStep: 7 }));
    assert.ok(!sealed.includes(secret.toString("base64url")));
  });

  test("it opens only for its own account and its own purpose", () => {
    const stored = sealStored("account-a", { secret, lastStep: 7 })!;
    const setup = sealSetup("account-a", { secret, sessionVersion: 0, expiresAt: 1 })!;
    assert.equal(openStored("account-b", stored), null, "copied to another row");
    assert.equal(openStored("account-a", setup), null, "a set-up value is not a stored one");
    assert.equal(openSetup("account-a", stored), null);
    assert.equal(openSecret(stored), null, "nor a key-safe");
  });

  test("a changed server secret, tampering and rubbish read as nothing", () => {
    const sealed = sealStored("account-a", { secret, lastStep: 7 })!;
    const parts = sealed.split(".");
    assert.equal(openStored("account-a", [...parts.slice(0, 2), parts[2].slice(0, 6), parts[3]].join(".")), null, "a shortened tag");
    assert.equal(openStored("account-a", `${sealed}.x`), null);
    for (const bad of ["", "v1", "v2.a.b.c", "rubbish"]) assert.equal(openStored("account-a", bad), null);
    process.env.AUTH_SECRET = "a-different-long-enough-secret-value-123";
    assert.equal(openStored("account-a", sealed), null);
  });

  test("with no usable server secret nothing is sealed", () => {
    for (const value of ["", "short"]) {
      process.env.AUTH_SECRET = value;
      assert.equal(secondStepAvailable(), false);
      assert.equal(sealStored("account-a", { secret, lastStep: 0 }), null);
      assert.equal(sealSetup("account-a", { secret, sessionVersion: 0, expiresAt: 0 }), null);
    }
  });
});
