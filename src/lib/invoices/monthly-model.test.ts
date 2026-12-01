import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { buildPriceSnapshot } from "@/lib/pricing/snapshot";
import { dueDateFrom } from "./model";
import {
  billingMonth,
  isMonthClosed,
  MONTHLY_DUE_DAYS,
  MONTHLY_PAYMENT_TERMS,
  monthLabel,
  monthlyLineFor,
  monthOfInstant,
  periodLabel,
  snapshotAddress,
} from "./monthly-model";

describe("the billing month", () => {
  test("first and last day, including leap and December", () => {
    for (const [month, first, last] of [
      ["2026-11", "2026-11-01", "2026-11-30"],
      ["2026-12", "2026-12-01", "2026-12-31"],
      ["2027-02", "2027-02-01", "2027-02-28"],
      ["2028-02", "2028-02-01", "2028-02-29"],
    ]) {
      const period = billingMonth(month)!;
      assert.deepEqual([period.periodStart, period.periodEnd], [first, last], month);
    }
  });

  test("its instants are London midnights: summer time, winter time and the months the clocks change", () => {
    const bounds = (m: string) => [billingMonth(m)!.start.toISOString(), billingMonth(m)!.end.toISOString()];
    assert.deepEqual(bounds("2026-07"), ["2026-06-30T23:00:00.000Z", "2026-07-31T23:00:00.000Z"]);
    assert.deepEqual(bounds("2026-10"), ["2026-09-30T23:00:00.000Z", "2026-11-01T00:00:00.000Z"]);
    assert.deepEqual(bounds("2027-03"), ["2027-03-01T00:00:00.000Z", "2027-03-31T23:00:00.000Z"]);
    assert.deepEqual(bounds("2026-12"), ["2026-12-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z"]);
  });

  test("every instant belongs to exactly one month, the one London's calendar says", () => {
    assert.equal(monthOfInstant(new Date("2026-06-30T23:00:00Z")), "2026-07");
    assert.equal(monthOfInstant(new Date("2026-06-30T22:59:59Z")), "2026-06");
    for (const month of ["2026-10", "2026-12", "2027-03"]) {
      const { start, end } = billingMonth(month)!;
      assert.equal(monthOfInstant(start), month);
      assert.equal(monthOfInstant(new Date(end.getTime() - 1)), month);
      assert.notEqual(monthOfInstant(end), month);
      assert.notEqual(monthOfInstant(new Date(start.getTime() - 1)), month);
    }
  });

  test("closed only once the whole month is over", () => {
    const october = billingMonth("2026-10")!;
    assert.equal(isMonthClosed(october, new Date("2026-10-31T23:59:59Z")), false);
    assert.equal(isMonthClosed(october, new Date("2026-11-01T00:00:00Z")), true);
  });

  test("anything that is not a month is refused", () => {
    for (const value of ["2026-00", "2026-13", "2026-1", "1999-01", "October 2026", "", null, 202610, "2026-10-01"]) {
      assert.equal(billingMonth(value), null, String(value));
    }
  });

  test("it is named in words", () => {
    assert.equal(monthLabel("2026-11"), "November 2026");
    assert.equal(monthLabel("2026-11-01"), "November 2026");
    assert.equal(periodLabel("2026-11-01", "2026-11-30"), "November 2026 (01/11/2026 to 30/11/2026)");
  });
});

describe("the monthly terms", () => {
  test("fourteen calendar days from the issue date, across month, year and clock changes", () => {
    assert.equal(MONTHLY_DUE_DAYS, 14);
    assert.match(MONTHLY_PAYMENT_TERMS, /within 14 days of the invoice date/);
    assert.equal(dueDateFrom("2026-12-01", MONTHLY_DUE_DAYS), "2026-12-15");
    assert.equal(dueDateFrom("2026-12-25", MONTHLY_DUE_DAYS), "2027-01-08");
    assert.equal(dueDateFrom("2027-03-20", MONTHLY_DUE_DAYS), "2027-04-03");
    assert.equal(dueDateFrom("2028-02-20", MONTHLY_DUE_DAYS), "2028-03-05");
  });
});

const priced = (unitPricePence: number, extraAppliances = 0) =>
  buildPriceSnapshot({
    resolved: {
      productId: "cp12", listPricePence: 4500, unitPricePence, source: "list", agreementId: null,
      agreementLineId: null, tier: null, committedJobs: null, overrideReason: null,
    },
    applianceCount: 3 + extraAppliances,
    extraAppliances,
    extraAppliancePence: 1500,
  });

const base = {
  reference: "BSCJ-ABC123",
  productId: "cp12",
  priceTotalPence: 4500,
  priceSnapshot: priced(4500),
  propertySnapshot: { houseOrName: "12", street: "Linden Grove", town: "Wolverhampton", postcode: "WV4 5NK", accessNotes: "Key under mat", tenant: { name: "A Tenant" } },
  completedAt: new Date("2026-10-31T23:30:00Z"),
};

describe("one job as one item", () => {
  test("address, service, completion date, reference and the agreed price", () => {
    const line = monthlyLineFor(base);
    assert.ok(line.ok);
    assert.equal(line.pricePence, 4500);
    assert.equal(
      line.description,
      "12, Linden Grove, Wolverhampton, WV4 5NK\nGas Safety Certificate (CP12)\nCompleted 31/10/2026 · Job BSCJ-ABC123",
    );
    // Nothing else recorded about the property reaches the invoice.
    assert.doesNotMatch(line.description, /Key under mat|A Tenant/);
  });

  test("the completion date is London's: after midnight in summer it is the next day", () => {
    const line = monthlyLineFor({ ...base, completedAt: new Date("2026-06-30T23:30:00Z") });
    assert.ok(line.ok && line.description.includes("Completed 01/07/2026"));
  });

  test("additional appliances are named and priced, and the total is the job's", () => {
    const line = monthlyLineFor({ ...base, priceTotalPence: 7500, priceSnapshot: priced(4500, 2) });
    assert.ok(line.ok);
    assert.equal(line.pricePence, 7500);
    assert.match(line.description, /including 2 additional appliances \(£30\.00\)/);
    const one = monthlyLineFor({ ...base, priceTotalPence: 6000, priceSnapshot: priced(4500, 1) });
    assert.ok(one.ok && /including 1 additional appliance \(£15\.00\)/.test(one.description));
  });

  test("an agreed price is billed as agreed, not at today's list price", () => {
    const line = monthlyLineFor({ ...base, priceTotalPence: 3999, priceSnapshot: priced(3999) });
    assert.ok(line.ok && line.pricePence === 3999);
    // An unreadable price record does not stop the job's own agreed figure being used.
    const old = monthlyLineFor({ ...base, priceTotalPence: 3500, priceSnapshot: {} });
    assert.ok(old.ok && old.pricePence === 3500);
  });

  test("it is held back, with a reason, rather than billed wrongly", () => {
    for (const [job, reason] of [
      [{ ...base, priceTotalPence: 0 }, /no agreed price/],
      [{ ...base, priceTotalPence: 4500.5 }, /no agreed price/],
      [{ ...base, priceTotalPence: 9900 }, /disagree/],
      [{ ...base, propertySnapshot: {} }, /address/],
    ] as const) {
      const line = monthlyLineFor(job);
      assert.ok(!line.ok && reason.test(line.reason), JSON.stringify(line));
    }
  });

  test("an address needs a postcode and a house or street", () => {
    assert.equal(snapshotAddress({ postcode: "WV1 1AA" }), null);
    assert.equal(snapshotAddress({ houseOrName: "1", street: "High Street" }), null);
    assert.equal(snapshotAddress({ houseOrName: "Rose Cottage", postcode: "WV1 1AA" }), "Rose Cottage, WV1 1AA");
    assert.equal(snapshotAddress(null), null);
  });
});
