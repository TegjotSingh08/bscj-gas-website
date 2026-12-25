import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { base32, codeForStep, groupKey, matchingStep, normaliseCode, otpauthUri, stepAt } from "./totp";

/** The shared secret of RFC 4226 appendix D and RFC 6238 appendix B (SHA-1). */
const RFC = Buffer.from("12345678901234567890");

describe("codes", () => {
  test("RFC 6238 appendix B, the SHA-1 rows", () => {
    for (const [seconds, expected] of [
      [59, "94287082"], [1111111109, "07081804"], [1111111111, "14050471"],
      [1234567890, "89005924"], [2000000000, "69279037"], [20000000000, "65353130"],
    ] as const) {
      const step = stepAt(new Date(seconds * 1000));
      assert.equal(codeForStep(RFC, step, 8), expected, String(seconds));
      assert.equal(codeForStep(RFC, step), expected.slice(2), "six digits are the last six of eight");
    }
  });

  test("RFC 4226 appendix D, counters 0 to 9", () => {
    const expected = ["755224", "287082", "359152", "969429", "338314", "254676", "287922", "162583", "399871", "520489"];
    assert.deepEqual(expected.map((_, i) => codeForStep(RFC, i)), expected);
  });

  test("base32 matches RFC 4648 without its padding", () => {
    for (const [plain, encoded] of [["", ""], ["f", "MY"], ["fo", "MZXQ"], ["foo", "MZXW6"], ["foob", "MZXW6YQ"], ["fooba", "MZXW6YTB"], ["foobar", "MZXW6YTBOI"]]) {
      assert.equal(base32(Buffer.from(plain)), encoded);
    }
    assert.equal(base32(RFC), "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  });
});

describe("matching", () => {
  const now = new Date("2026-12-25T03:00:10Z");
  const step = stepAt(now);

  test("the step before, this one and the next are accepted; two away is not", () => {
    for (const drift of [-1, 0, 1]) assert.equal(matchingStep(RFC, codeForStep(RFC, step + drift), now, -1), step + drift);
    for (const drift of [-2, 2]) assert.equal(matchingStep(RFC, codeForStep(RFC, step + drift), now, -1), null);
  });

  test("a code at or before the last one used never matches again, and a later one does", () => {
    assert.equal(matchingStep(RFC, codeForStep(RFC, step), now, step), null);
    assert.equal(matchingStep(RFC, codeForStep(RFC, step - 1), now, step), null);
    assert.equal(matchingStep(RFC, codeForStep(RFC, step + 1), now, step), step + 1);
  });

  test("a code of the wrong length is wrong, not an exception", () => {
    for (const bad of ["", "1", "1234567890"]) assert.equal(matchingStep(RFC, bad, now, -1), null);
  });
});

test("what a person types is tidied, and anything that is not six digits is refused", () => {
  assert.equal(normaliseCode(" 123 456 "), "123456");
  assert.equal(normaliseCode("123-456"), "123456");
  for (const bad of ["12345", "1234567", "12345a", "", "１２３４５６", null, undefined, 123456, "1".repeat(500)]) assert.equal(normaliseCode(bad), null);
});

test("the link and the typed key carry the same secret, escaped", () => {
  const uri = otpauthUri({ key: "GEZDGNBV", account: "a+b@example.invalid", issuer: "BSCJ Office" });
  const parsed = new URL(uri);
  assert.equal(parsed.protocol, "otpauth:");
  assert.ok(uri.startsWith("otpauth://totp/BSCJ%20Office:a%2Bb%40example.invalid?"));
  assert.deepEqual(Object.fromEntries(parsed.searchParams), { secret: "GEZDGNBV", issuer: "BSCJ Office", algorithm: "SHA1", digits: "6", period: "30" });
  assert.equal(groupKey("GEZDGNBVGY"), "GEZD GNBV GY");
});
