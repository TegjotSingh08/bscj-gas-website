import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { monthlyLineFor } from "./monthly-model";
import { addressesDiffer, parseCorrection, snapshotAddress, validateCorrection } from "./service-address";

describe("comparing addresses", () => {
  test("case, spacing and punctuation are not a different place", () => {
    assert.equal(addressesDiffer("12, Linden Grove, WV4 5NK", "12 linden grove  wv45nk"), false);
    assert.equal(addressesDiffer("12, Linden Grove, WV4 5NK", "21, Linden Grove, WV4 5NK"), true);
    assert.equal(addressesDiffer("12, Linden Grove, WV4 5NK", "12, Linden Grove, WV4 5NJ"), true);
    assert.equal(addressesDiffer(null, null), false);
    assert.equal(addressesDiffer("12, Linden Grove, WV4 5NK", null), true);
  });
});

describe("a typed correction", () => {
  test("becomes one line and keeps its reason", () => {
    const result = validateCorrection("Flat 2,\n12 Linden Grove\r\nWolverhampton   WV4 5NK", "  Wrong flat number ");
    assert.deepEqual(result, { ok: true, address: "Flat 2, 12 Linden Grove, Wolverhampton WV4 5NK", reason: "Wrong flat number" });
  });

  test("needs an address with a full postcode, and a reason, within limits", () => {
    for (const [address, reason, field] of [
      ["", "Because", "address"],
      ["12 Linden Grove", "Because", "address"],
      ["12 Linden Grove WV4", "Because", "address"],
      [`${"Long ".repeat(50)}WV4 5NK`, "Because", "address"],
      ["12 Linden Grove WV4 5NK", "no", "reason"],
      ["12 Linden Grove WV4 5NK", "x".repeat(301), "reason"],
      [null, "Because", "address"],
    ] as const) {
      const result = validateCorrection(address, reason);
      assert.ok(!result.ok && result.errors[field], `${String(address).slice(0, 30)} / ${field}`);
    }
  });

  test("a stored correction without an address is no correction", () => {
    assert.equal(parseCorrection(null), null);
    assert.equal(parseCorrection({ reason: "x" }), null);
    assert.equal(parseCorrection({ address: " 1 A Road WV1 1AA ", reason: "x" })?.address, "1 A Road WV1 1AA");
  });
});

describe("what a monthly item prints", () => {
  const job = {
    reference: "BSCJ-ABC123", productId: "cp12", priceTotalPence: 4500, priceSnapshot: {},
    propertySnapshot: { houseOrName: "12", street: "Linden Grove", postcode: "WV4 5NK" },
    completedAt: new Date("2026-11-05T10:00:00Z"),
  };

  test("the booked address, unless the office has corrected it", () => {
    const plain = monthlyLineFor(job);
    assert.ok(plain.ok && plain.description.startsWith("12, Linden Grove, WV4 5NK\n"));
    const corrected = monthlyLineFor({ ...job, invoiceAddressCorrection: { address: "Flat 2, 12 Linden Grove, WV4 5NK", reason: "x" } });
    assert.ok(corrected.ok && corrected.description.startsWith("Flat 2, 12 Linden Grove, WV4 5NK\n"));
    assert.deepEqual(snapshotAddress(job.propertySnapshot), "12, Linden Grove, WV4 5NK", "what was booked is untouched");
  });

  test("a correction makes a job with no recorded address billable", () => {
    const missing = { ...job, propertySnapshot: {} };
    assert.equal(monthlyLineFor(missing).ok, false);
    assert.equal(monthlyLineFor({ ...missing, invoiceAddressCorrection: { address: "1 A Road WV1 1AA", reason: "x" } }).ok, true);
  });
});
