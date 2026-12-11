import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { businessDate, businessDateTime, printedIssueDate } from "./dates";
import { dueDateFrom } from "./model";
import { billingMonth, monthOfInstant } from "./monthly-model";

/** [instant, the London date it falls on] */
const INSTANTS: [string, string, string][] = [
  ["summer, 23:59 London", "2026-06-30T22:59:59Z", "2026-06-30"],
  ["summer, midnight London (still the day before in UTC)", "2026-06-30T23:00:00Z", "2026-07-01"],
  ["summer, 00:59 London", "2026-06-30T23:59:59Z", "2026-07-01"],
  ["winter, 23:59", "2026-11-30T23:59:59Z", "2026-11-30"],
  ["winter, midnight", "2026-12-01T00:00:00Z", "2026-12-01"],
  ["new year's eve", "2026-12-31T23:59:59Z", "2026-12-31"],
  ["new year", "2027-01-01T00:00:00Z", "2027-01-01"],
  ["leap day", "2028-02-29T23:59:59Z", "2028-02-29"],
  ["the night the clocks go forward, 00:59 GMT", "2027-03-28T00:59:59Z", "2027-03-28"],
  ["the night the clocks go forward, 02:00 BST", "2027-03-28T01:00:00Z", "2027-03-28"],
  ["the first BST midnight", "2027-03-28T23:00:00Z", "2027-03-29"],
  ["March ends in summer time", "2027-03-31T23:00:00Z", "2027-04-01"],
  ["the night the clocks go back, 01:30 BST", "2027-10-31T00:30:00Z", "2027-10-31"],
  ["the night the clocks go back, 01:30 GMT", "2027-10-31T01:30:00Z", "2027-10-31"],
  ["the last BST midnight", "2027-10-30T23:00:00Z", "2027-10-31"],
  ["first GMT midnight, 23:00Z is still that day", "2027-10-31T23:00:00Z", "2027-10-31"],
  ["October's last second", "2027-10-31T23:59:59Z", "2027-10-31"],
];

describe("the business date", () => {
  for (const [name, instant, date] of INSTANTS) {
    test(`${name}: ${instant} is ${date}`, () => {
      const at = new Date(instant);
      assert.equal(businessDate(at), date);
      // Monthly billing puts the same instant in the same month, inside that month's bounds.
      const month = monthOfInstant(at);
      assert.equal(month, date.slice(0, 7));
      const period = billingMonth(month)!;
      assert.ok(at >= period.start && at < period.end);
    });
  }

  test("does not depend on the server's time zone", () => {
    const original = process.env.TZ;
    try {
      for (const zone of ["UTC", "America/Los_Angeles", "Pacific/Auckland"]) {
        process.env.TZ = zone;
        assert.equal(businessDate(new Date("2026-06-30T23:30:00Z")), "2026-07-01", zone);
        assert.match(businessDateTime(new Date("2026-06-30T23:30:00Z")), /^1 Jul 2026.*00:30$/, zone);
      }
    } finally {
      if (original === undefined) delete process.env.TZ;
      else process.env.TZ = original;
    }
  });

  test("due dates count calendar days from it, unaffected by a clock change in between", () => {
    assert.equal(dueDateFrom(businessDate(new Date("2027-03-20T23:30:00Z")), 14), "2027-04-03");
    assert.equal(dueDateFrom(businessDate(new Date("2027-10-23T23:30:00Z")), 14), "2027-11-07");
    assert.equal(dueDateFrom(businessDate(new Date("2026-12-31T23:30:00Z")), 14), "2027-01-14");
  });
});

describe("the issue date printed on an issued invoice", () => {
  const at = new Date("2026-06-30T23:30:00Z");

  test("is the one recorded at issue", () => {
    assert.equal(printedIssueDate({ issuedAt: at, billingSnapshot: { issuedOn: "2026-07-01" }, periodStart: null }), "2026-07-01");
  });

  test("an invoice issued before it was recorded keeps the date its PDF shows", () => {
    // Single-job invoices were drawn with the UTC day; monthly ones always with the London day.
    assert.equal(printedIssueDate({ issuedAt: at, billingSnapshot: { payerName: "x" }, periodStart: null }), "2026-06-30");
    assert.equal(printedIssueDate({ issuedAt: at, billingSnapshot: null, periodStart: null }), "2026-06-30");
    assert.equal(printedIssueDate({ issuedAt: at, billingSnapshot: {}, periodStart: "2026-06-01" }), "2026-07-01");
  });

  test("a draft has none, and a damaged record is not printed", () => {
    assert.equal(printedIssueDate({ issuedAt: null, billingSnapshot: null, periodStart: null }), null);
    assert.equal(printedIssueDate({ issuedAt: at, billingSnapshot: { issuedOn: "1 July" }, periodStart: null }), "2026-06-30");
  });
});
