import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { lastMonths, summariseMoney, type MoneyInvoice, type MoneyPayment } from "./money";

const TODAY = "2026-12-24";
let n = 0;
const invoice = (over: Partial<MoneyInvoice>): MoneyInvoice => ({ id: `i${++n}`, status: "issued", totalPence: 4500, issuedOn: "2026-12-01", dueDate: "2026-12-31", paidOn: null, paidVia: null, ...over });
const card = (invoiceId: string, over: Partial<MoneyPayment> = {}): MoneyPayment => ({ invoiceId, mode: "live", receivedOn: "2026-12-10", amountPence: 4500, refundedPence: 0, disputeState: null, disputedPence: 0, appliesToInvoice: true, ...over });
const run = (i: MoneyInvoice[], p: MoneyPayment[] = []) => summariseMoney(i, p, TODAY);

describe("what counts as received", () => {
  test("an issued invoice is not money received", () => {
    const m = run([invoice({})]);
    assert.deepEqual([m.issued.pence, m.outstanding.pence, m.received.pence], [4500, 4500, 0]);
  });

  test("a payment recorded by hand counts on the day the money arrived, not the day it was issued", () => {
    const m = run([invoice({ status: "paid", issuedOn: "2026-11-28", paidOn: "2026-12-02", paidVia: "manual", totalPence: 9000 })]);
    assert.equal(m.received.pence, 9000);
    assert.equal(m.issued.pence, 0);
    assert.equal(m.outstanding.pence, 0);
  });

  test("last month's payment is not this month's, and shows in its own month", () => {
    const m = run([invoice({ status: "paid", issuedOn: "2026-11-01", paidOn: "2026-11-30", paidVia: "manual" })]);
    assert.equal(m.received.pence, 0);
    assert.equal(m.receivedByMonth.at(-2)!.pence, 4500);
  });

  test("a card payment counts once, although the invoice is also marked paid", () => {
    const paid = invoice({ status: "paid", paidVia: "stripe", paidOn: "2026-12-10" });
    assert.equal(run([paid], [card(paid.id)]).received.pence, 4500);
  });

  test("part by card and the rest by hand add up to the invoice, never more", () => {
    const paid = invoice({ status: "paid", paidVia: "manual", paidOn: "2026-12-12" });
    assert.equal(run([paid], [card(paid.id, { amountPence: 1500 })]).received.pence, 4500);
  });

  test("a refund and a lost dispute come off; an open dispute does not", () => {
    const a = invoice({}), b = invoice({}), c = invoice({ status: "paid", paidVia: "stripe" });
    const m = run([a, b, c], [card(a.id, { refundedPence: 4500 }), card(b.id, { disputeState: "lost", disputedPence: 4500 }), card(c.id, { disputeState: "open", disputedPence: 4500 })]);
    assert.equal(m.received.pence, 4500);
    // Refunded and lost money is owed again.
    assert.equal(m.outstanding.pence, 9000);
  });

  test("a test-mode card payment is never money, and is reported as left out", () => {
    const paid = invoice({ status: "paid", paidVia: "stripe", paidOn: "2026-12-10" });
    const m = run([paid], [card(paid.id, { mode: "test" })]);
    assert.equal(m.received.pence, 0);
    assert.equal(m.leftOut.testModePayments, 1);
  });

  test("a payment that did not apply to its invoice is left out and said so", () => {
    const i = invoice({});
    const m = run([i], [card(i.id, { appliesToInvoice: false })]);
    assert.equal(m.received.pence, 0);
    assert.equal(m.outstanding.pence, 4500);
    assert.equal(m.leftOut.unappliedPayments, 1);
  });

  test("an invoice marked paid with no date is in no month, and said so", () => {
    const m = run([invoice({ status: "paid", paidVia: null, paidOn: null })]);
    assert.equal(m.received.pence, 0);
    assert.equal(m.leftOut.paidWithoutDate, 1);
  });
});

describe("what is asked for and what is owed", () => {
  test("a voided invoice and a draft count nowhere", () => {
    const m = run([invoice({ status: "void" }), invoice({ status: "draft", issuedOn: null })]);
    assert.deepEqual([m.issued.count, m.outstanding.count, m.overdue.count, m.received.count], [0, 0, 0, 0]);
  });

  test("due today is not overdue; due yesterday is", () => {
    const m = run([invoice({ dueDate: TODAY }), invoice({ dueDate: "2026-12-23", totalPence: 9000 }), invoice({ dueDate: null })]);
    assert.deepEqual(m.overdue, { count: 1, pence: 9000 });
    assert.equal(m.outstanding.count, 3);
  });

  test("a part payment lowers what is outstanding", () => {
    const i = invoice({ totalPence: 9000 });
    assert.equal(run([i], [card(i.id, { amountPence: 4000 })]).outstanding.pence, 5000);
  });
});

test("six months run across a year end", () => {
  assert.deepEqual(lastMonths("2027-02"), ["2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02"]);
});
