import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { billingState, certificateState } from "./list-facts";

const cert = (over: Partial<Parameters<typeof certificateState>[0]> = {}) =>
  certificateState({ productId: "cp12", lifecycleStatus: "completed", released: false, waiting: false, returned: false, ...over }).label;

describe("the certificate column", () => {
  test("a finished visit is not a certificate", () => {
    assert.equal(cert(), "Not sent in yet");
    assert.equal(cert({ waiting: true }), "To review");
    assert.equal(cert({ released: true }), "Released");
  });
  test("a returned record is the engineer's, and a correction is still something to review", () => {
    assert.equal(cert({ returned: true }), "Back with the engineer");
    assert.equal(cert({ released: true, waiting: true }), "Correction to review");
  });
  test("a boiler service has none to wait for", () => {
    assert.equal(cert({ productId: "boiler-service" }), "Not needed");
  });
});

const bill = (status: string | null, dueDate: string | null = "2026-12-31", lifecycleStatus = "completed") => {
  const s = billingState({ lifecycleStatus, invoice: status ? { status, dueDate } : null, today: "2026-12-24" });
  return [s.invoice.label, s.payment.label];
};

describe("the invoice and payment columns", () => {
  test("finished work is not an invoice, and an invoice is not a payment", () => {
    assert.deepEqual(bill(null), ["Not invoiced", "Nothing asked for yet"]);
    assert.deepEqual(bill("draft"), ["Draft", "Nothing asked for yet"]);
    assert.deepEqual(bill("issued"), ["Issued", "Unpaid"]);
    assert.deepEqual(bill("paid"), ["Issued", "Payment recorded"]);
  });
  test("overdue starts the day after the due date", () => {
    assert.equal(bill("issued", "2026-12-24")[1], "Unpaid");
    assert.equal(bill("issued", "2026-12-23")[1], "Overdue");
    assert.equal(bill("issued", null)[1], "Unpaid");
  });
  test("nothing is expected before the visit", () => {
    assert.deepEqual(bill(null, null, "scheduled"), ["After the visit", "None recorded"]);
  });
});
