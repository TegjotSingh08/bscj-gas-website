import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { validateAccess, type AccessInput } from "./model";

const NOW = new Date("2026-11-02T09:00:00Z");
const base = (extra: AccessInput): AccessInput => ({ occupancy: "vacant", ...extra });
const errorsOf = (input: AccessInput) => {
  const r = validateAccess(input, NOW);
  assert.equal(r.ok, false, "expected a refusal");
  return r.ok ? {} : r.errors;
};

describe("access: what each method needs, and only that", () => {
  test("occupancy and method are both required, and neither is guessed", () => {
    assert.deepEqual(Object.keys(errorsOf({})).sort(), ["method", "occupancy"]);
    assert.ok(errorsOf({ occupancy: "vacant" }).method);
    assert.ok(errorsOf({ method: "key_safe" }).occupancy);
    assert.ok(errorsOf({ occupancy: "maybe", method: "key_safe" }).occupancy);
  });

  test("arrange with a person: a name and a plausible phone number", () => {
    assert.deepEqual(Object.keys(errorsOf(base({ method: "arrange_with_person" }))).sort(), ["contactName", "contactPhone"]);
    assert.ok(errorsOf(base({ method: "arrange_with_person", contactName: "A", contactPhone: "123" })).contactPhone);
    const ok = validateAccess(base({ method: "arrange_with_person", contactName: "A Person", contactPhone: "07700 900123" }), NOW);
    assert.ok(ok.ok && ok.value.contactPhone === "07700 900123");
  });

  test("collect keys: address, holder phone, return instructions, and hours or a window", () => {
    const missing = errorsOf(base({ method: "collect_keys" }));
    assert.deepEqual(Object.keys(missing).sort(), ["collectionAddress", "collectionHours", "contactPhone", "returnInstructions"]);
    const withHours = validateAccess(
      base({
        method: "collect_keys",
        collectionAddress: "Agency office, 1 High St",
        contactPhone: "01902 000000",
        returnInstructions: "Back to the same desk",
        collectionHours: "Mon–Fri 9–5",
      }),
      NOW,
    );
    assert.ok(withHours.ok);
  });

  test("a requested collection window must be complete, ordered, future and near", () => {
    const common = { method: "collect_keys", collectionAddress: "x y z", contactPhone: "01902 000000", returnInstructions: "back" };
    assert.ok(errorsOf(base({ ...common, collectionWindowStart: "2026-11-03T09:00:00Z" })).collectionWindowStart);
    assert.ok(errorsOf(base({ ...common, collectionWindowStart: "2026-11-03T10:00:00Z", collectionWindowEnd: "2026-11-03T09:00:00Z" })).collectionWindowEnd);
    assert.ok(errorsOf(base({ ...common, collectionWindowStart: "2026-11-01T09:00:00Z", collectionWindowEnd: "2026-11-01T10:00:00Z" })).collectionWindowStart);
    assert.ok(errorsOf(base({ ...common, collectionWindowStart: "2027-06-01T09:00:00Z", collectionWindowEnd: "2027-06-01T10:00:00Z" })).collectionWindowStart);
    const ok = validateAccess(base({ ...common, collectionWindowStart: "2026-11-03T09:00:00Z", collectionWindowEnd: "2026-11-03T12:00:00Z" }), NOW);
    assert.ok(ok.ok && ok.value.collectionWindowStart?.toISOString() === "2026-11-03T09:00:00.000Z");
  });

  test("key safe: location and code are required; the instructions are optional", () => {
    assert.deepEqual(Object.keys(errorsOf(base({ method: "key_safe" }))).sort(), ["safeCode", "safeLocation"]);
    const ok = validateAccess(base({ method: "key_safe", safeLocation: "By the meter box", safeCode: "4821" }), NOW);
    assert.ok(ok.ok && ok.value.safe?.code === "4821" && ok.value.safe.instructions === null);
  });

  test("BSCJ-held keys need nothing further", () => {
    assert.ok(validateAccess(base({ method: "keys_held_by_bscj" }), NOW).ok);
  });

  test("fields belonging to another method are dropped, never stored", () => {
    const r = validateAccess(
      base({ method: "keys_held_by_bscj", safeCode: "9999", safeLocation: "x", collectionAddress: "y", contactPhone: "07700 900123" }),
      NOW,
    );
    assert.ok(r.ok);
    if (r.ok) {
      assert.equal(r.value.safe, null);
      assert.equal(r.value.collectionAddress, null);
      assert.equal(r.value.contactPhone, null);
    }
    const collect = validateAccess(
      base({ method: "collect_keys", collectionAddress: "a b c", contactPhone: "01902 000000", returnInstructions: "r", collectionHours: "h", safeCode: "1234" }),
      NOW,
    );
    assert.ok(collect.ok && collect.value.safe === null);
  });
});

describe("access: permission to enter is never implied", () => {
  const keySafe = { method: "key_safe", safeLocation: "meter box", safeCode: "1234" };

  test("vacant needs no confirmation", () => {
    assert.ok(validateAccess({ occupancy: "vacant", ...keySafe }, NOW).ok);
  });

  test("occupied or not-confirmed, without the occupier's agreement, is refused for keys and key safes", () => {
    for (const occupancy of ["occupied", "unconfirmed"]) {
      assert.ok(errorsOf({ occupancy, ...keySafe }).occupierEntryConfirmed, occupancy);
      assert.ok(errorsOf({ occupancy, method: "keys_held_by_bscj" }).occupierEntryConfirmed, occupancy);
    }
    const ok = validateAccess({ occupancy: "occupied", ...keySafe, occupierEntryConfirmed: "yes" }, NOW);
    assert.ok(ok.ok && ok.value.occupierEntryConfirmed);
  });

  test("arranging with a person is allowed for an occupied property without it", () => {
    assert.ok(
      validateAccess({ occupancy: "occupied", method: "arrange_with_person", contactName: "Tenant", contactPhone: "07700 900123" }, NOW).ok,
    );
  });
});
