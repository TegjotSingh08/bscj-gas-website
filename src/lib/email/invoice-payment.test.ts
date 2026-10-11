import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { renderInvoiceEmail } from "./invoice-issue";
import { renderReceiptEmail, renderReminderEmail } from "./invoice-payment";

const base = {
  number: "BSCJ-001234",
  address: "14 Fixture Street",
  postcode: "WV1 1AA",
  issuedOn: "2026-10-12",
  dueDate: "2026-10-26",
  totalFormatted: "£45.00",
  reference: "BSCJ-FIXT01",
  portalLink: null,
  timeZone: "Europe/London",
};

describe("the invoice email", () => {
  test("carries the Pay invoice link only when one is given", () => {
    const withLink = renderInvoiceEmail({ ...base, payLink: "https://app.example/pay/abc.def" });
    assert.match(withLink.html, /Pay invoice/);
    assert.match(withLink.html, /https:\/\/app\.example\/pay\/abc\.def/);
    assert.match(withLink.text, /https:\/\/app\.example\/pay\/abc\.def/);

    const without = renderInvoiceEmail({ ...base, payLink: null });
    assert.doesNotMatch(without.html, /Pay invoice/);
    assert.match(without.text, /How to pay is printed on the invoice/);
    assert.deepEqual(
      renderInvoiceEmail({ ...base }).html,
      without.html,
      "an absent link and a null link are the same email",
    );
  });
});

describe("the receipt", () => {
  test("states only what was confirmed, and no bank or payout claim", () => {
    const mail = renderReceiptEmail({
      number: "BSCJ-001234",
      totalFormatted: "£45.00",
      paidOn: "2026-10-12",
      reference: "BSCJ-FIXT01",
      timeZone: "Europe/London",
    });
    assert.match(mail.subject, /Payment received/);
    assert.match(mail.html, /£45\.00/);
    assert.match(mail.html, /nothing more to pay/i);
    assert.doesNotMatch(mail.html + mail.text, /payout|bank|refund|fee|late/i);
  });
});

describe("the reminder", () => {
  const facts = {
    number: "BSCJ-001234",
    outstandingFormatted: "£45.00",
    dueDate: "2026-10-26",
    payLink: "https://app.example/pay/abc.def",
    reference: "BSCJ-FIXT01",
    timeZone: "Europe/London",
  };

  test("says what is true, never threatens, and always allows 'already paid'", () => {
    const overdue = renderReminderEmail({ ...facts, overdue: true });
    const early = renderReminderEmail({ ...facts, overdue: false });
    assert.match(overdue.subject, /unpaid/);
    assert.match(early.subject, /due soon/);
    for (const mail of [overdue, early]) {
      assert.match(mail.html, /already paid, thank you/i);
      assert.doesNotMatch(mail.html + mail.text, /legal|court|interest|fee|penalt|debt|collection/i);
      assert.match(mail.html, /Pay invoice/);
    }
  });

  test("with no payment link it says so plainly rather than inviting a click", () => {
    const mail = renderReminderEmail({ ...facts, overdue: true, payLink: null });
    assert.doesNotMatch(mail.html, /Pay invoice/);
    assert.match(mail.text, /printed on the invoice/);
  });
});
