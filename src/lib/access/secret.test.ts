import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import { openSecret, sealSecret, secretsAvailable } from "./secret";

const original = { ...process.env };
beforeEach(() => {
  process.env.AUTH_SECRET = "a-long-enough-test-secret-value-for-hkdf";
  delete process.env.ACCESS_SECRET_KEY;
});
afterEach(() => {
  process.env = { ...original };
});

const SECRET = { location: "Grey box by the gas meter", code: "4821", instructions: "Rotate then pull" };

describe("sealed key-safe details", () => {
  test("round-trips, and the stored form contains none of the plain text", () => {
    const sealed = sealSecret(SECRET)!;
    assert.ok(sealed.startsWith("v1."));
    for (const plain of ["4821", "gas meter", "Rotate"]) assert.ok(!sealed.includes(plain), plain);
    assert.deepEqual(openSecret(sealed), SECRET);
  });

  test("sealing twice gives different text (a fresh nonce each time)", () => {
    assert.notEqual(sealSecret(SECRET), sealSecret(SECRET));
  });

  test("a tampered value, a wrong secret and garbage all read as nothing, never as a guess", () => {
    const sealed = sealSecret(SECRET)!;
    const parts = sealed.split(".");
    assert.equal(openSecret([parts[0], parts[1], parts[2], (parts[3][0] === "A" ? "B" : "A") + parts[3].slice(1)].join(".")), null);
    process.env.AUTH_SECRET = "a-different-long-enough-secret-value-123";
    assert.equal(openSecret(sealed), null);
    assert.equal(openSecret("not a sealed value"), null);
    assert.equal(openSecret(null), null);
  });

  test("without a usable secret nothing is sealed, so nothing can be stored in clear", () => {
    delete process.env.AUTH_SECRET;
    assert.equal(secretsAvailable(), false);
    assert.equal(sealSecret(SECRET), null);
    process.env.AUTH_SECRET = "short";
    assert.equal(sealSecret(SECRET), null);
  });

  test("ACCESS_SECRET_KEY takes precedence over AUTH_SECRET", () => {
    process.env.ACCESS_SECRET_KEY = "a-dedicated-access-secret-value-1234567";
    const sealed = sealSecret(SECRET)!;
    delete process.env.ACCESS_SECRET_KEY;
    assert.equal(openSecret(sealed), null, "AUTH_SECRET alone cannot open it");
  });
});
