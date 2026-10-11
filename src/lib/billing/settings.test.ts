import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  categoryOf,
  EMPTY_BILLING_AUTOMATION,
  effectiveTerms,
  parseBillingAutomation,
  updateCategory,
  EMPTY_CATEGORY,
} from "./settings";

const T = (over: Partial<{ paymentTerms: string | null; paymentDueDays: number | null; paymentInstructions: string | null }> = {}) => ({
  paymentTerms: null,
  paymentDueDays: null,
  paymentInstructions: null,
  ...over,
});

describe("billing automation settings", () => {
  test("everything is off, and no term is a number nobody chose", () => {
    assert.equal(EMPTY_BILLING_AUTOMATION.direct.enabled, false);
    assert.equal(EMPTY_BILLING_AUTOMATION.agency.enabled, false);
    assert.equal(EMPTY_BILLING_AUTOMATION.direct.terms.paymentDueDays, null);
    assert.deepEqual(EMPTY_BILLING_AUTOMATION.direct.reminderOffsetsDays, []);
    assert.equal(EMPTY_BILLING_AUTOMATION.directUsePropertyAddress, false);
  });

  test("garbage parses to off", () => {
    for (const bad of [null, undefined, 5, "x", [], { direct: 3 }]) {
      assert.deepEqual(parseBillingAutomation(bad).direct, EMPTY_CATEGORY);
    }
  });

  test("a category is decided by the agency link alone", () => {
    assert.equal(categoryOf({ agentOrganisationId: null }), "direct");
    assert.equal(categoryOf({ agentOrganisationId: "org" }), "agency");
  });

  test("terms fall back field by field, and to null if neither side has them", () => {
    const global = T({ paymentTerms: "Due on receipt", paymentDueDays: 14, paymentInstructions: "Bank X" });
    const agency = parseBillingAutomation({ agency: { terms: { paymentDueDays: 30 } } }).agency;
    assert.deepEqual(effectiveTerms(global, agency), T({ paymentTerms: "Due on receipt", paymentDueDays: 30, paymentInstructions: "Bank X" }));
    assert.deepEqual(effectiveTerms(T(), EMPTY_CATEGORY), T());
  });

  test("reminder offsets are cleaned, bounded and sorted", () => {
    const parsed = parseBillingAutomation({
      direct: { reminderOffsetsDays: [21, 7, 7, 1.5, "x", 9999, -3, 1, 2, 3, 4, 5] },
    });
    assert.deepEqual(parsed.direct.reminderOffsetsDays, [-3, 1, 2, 3, 4]);
  });
});

describe("switching things on is stamped, saving again is not", () => {
  const now = new Date("2026-10-12T10:00:00Z");
  const later = new Date("2026-10-20T10:00:00Z");
  const base = { terms: T(), reminderOffsetsDays: [] as number[] };

  test("turning on sets the cut-off; saving again keeps it; turning off clears it", () => {
    const on = updateCategory(EMPTY_CATEGORY, { ...base, enabled: true }, now);
    assert.equal(on.enabledSince, now.toISOString());
    const again = updateCategory(on, { ...base, enabled: true }, later);
    assert.equal(again.enabledSince, now.toISOString(), "saving the form again must not move the cut-off");
    const off = updateCategory(again, { ...base, enabled: false }, later);
    assert.equal(off.enabledSince, null);
    const backOn = updateCategory(off, { ...base, enabled: true }, later);
    assert.equal(backOn.enabledSince, later.toISOString(), "re-enabling starts from now, not from history");
  });

  test("reminders have their own cut-off", () => {
    const first = updateCategory(EMPTY_CATEGORY, { ...base, enabled: false, reminderOffsetsDays: [7] }, now);
    assert.equal(first.remindersSince, now.toISOString());
    const edited = updateCategory(first, { ...base, enabled: false, reminderOffsetsDays: [7, 21] }, later);
    assert.equal(edited.remindersSince, now.toISOString());
    assert.equal(updateCategory(edited, { ...base, enabled: false, reminderOffsetsDays: [] }, later).remindersSince, null);
  });
});
