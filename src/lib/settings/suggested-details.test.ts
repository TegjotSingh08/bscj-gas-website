import assert from "node:assert/strict";
import { test } from "node:test";

import { EMPTY_BUSINESS_IDENTITY, EMPTY_INVOICE_TERMS, missingInvoiceIdentityFields } from "./business-identity";
import { suggestedDetails } from "./suggested-details";

test("an unsaved form starts with the confirmed details, and only how to pay is left", () => {
  const s = suggestedDetails(EMPTY_BUSINESS_IDENTITY, EMPTY_INVOICE_TERMS)!;
  assert.deepEqual(s.identity.addressLines, ["Suite Ra01, 195–197 Wood Street", "London", "United Kingdom"]);
  assert.equal(s.identity.postcode, "E17 3NU");
  assert.equal(s.identity.companyNumber, "17513104");
  assert.deepEqual([s.identity.displayName, s.identity.tradingName], ["BSCJ SOLUTIONS LTD", "BSCJ Gas & Heating"]);
  assert.deepEqual(missingInvoiceIdentityFields(s.identity, s.terms), ["paymentInstructions"]);
});

test("nothing unconfirmed is suggested", () => {
  const s = suggestedDetails(EMPTY_BUSINESS_IDENTITY, EMPTY_INVOICE_TERMS)!;
  assert.equal(s.terms.paymentInstructions, null);
  assert.equal(s.terms.paymentDueDays, null);
  assert.equal(s.identity.gasSafeNumber, null);
  assert.equal(s.identity.qualifications, null);
  assert.doesNotMatch(JSON.stringify(s), /VAT/i);
});

test("once anything is saved, nothing is suggested over it", () => {
  assert.equal(suggestedDetails({ ...EMPTY_BUSINESS_IDENTITY, displayName: "Saved" }, EMPTY_INVOICE_TERMS), null);
  assert.equal(suggestedDetails(EMPTY_BUSINESS_IDENTITY, { ...EMPTY_INVOICE_TERMS, paymentDueDays: 7 }), null);
});
