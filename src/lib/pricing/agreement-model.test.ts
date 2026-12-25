import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  aboveListWarning,
  agreementState,
  bandField,
  commitmentMonths,
  describeDates,
  describeEffect,
  extraApplianceRule,
  isRealDate,
  parseAgreedPrice,
  parseDraft,
  parseJobs,
  priceField,
  pricesUnder,
  sameDraft,
} from "./agreement-model";
import { calculatePrice } from "@/lib/booking/pricing";
import { productList } from "@/lib/booking/products";
import { formatPence } from "@/lib/invoices/model";

/** Every figure here is made up for the test. None is a BSCJ price. */

const TODAY = "2026-12-15";
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [k, v] of Object.entries({ name: "Fixture", effectiveFrom: "2027-01-01", ...fields })) data.set(k, v);
  return data;
};
const band = (row: number, from: string, to: string, price: string, product = "cp12") => ({
  [bandField(product, row, "from")]: from,
  [bandField(product, row, "to")]: to,
  [bandField(product, row, "price")]: price,
});
const errorsOf = (fields: Record<string, string>) => {
  const r = parseDraft(form(fields), TODAY);
  return r.ok ? {} : r.errors;
};

describe("a price as typed", () => {
  test("pounds become whole pence", () => {
    for (const [typed, pence] of [["41.23", 4123], ["£41.23", 4123], [" 41 ", 4100], ["41.2", 4120], ["0.01", 1], ["19.99", 1999], ["1000", 100_000]] as const) {
      assert.deepEqual(parseAgreedPrice(typed), { ok: true, pence }, typed);
    }
  });

  test("nonsense is refused rather than read as something else", () => {
    for (const typed of ["", "0", "0.00", "-41", "41.234", "41,23", "1,000", "4 1", "41p", "1e3", "0x10", "Infinity", "£", "1000.01", "99999999999999999999", "٤١"]) {
      assert.equal(parseAgreedPrice(typed).ok, false, typed);
    }
  });

  test("above the list price is a warning, and is still accepted", () => {
    assert.match(aboveListWarning({ productId: "cp12", unitPricePence: 4501 })!, /£45\.01 is above the list price of £45\.00/);
    assert.equal(aboveListWarning({ productId: "cp12", unitPricePence: 4500 }), null);
    assert.equal(parseDraft(form({ [priceField("cp12")]: "200" }), TODAY).ok, true);
  });
});

describe("a draft as submitted", () => {
  test("one price is a line that covers every volume; a blank service has no line", () => {
    const r = parseDraft(form({ [priceField("cp12")]: "41.23" }), TODAY);
    assert.ok(r.ok);
    assert.deepEqual(r.value.lines, [{ productId: "cp12", tierMinJobs: 0, tierMaxJobs: null, unitPricePence: 4123 }]);
    assert.equal(r.value.effectiveTo, null);
    assert.equal(r.value.notes, null);
  });

  test("bands are kept in order of entry with their bounds", () => {
    const r = parseDraft(form({ ...band(0, "1", "9", "41"), ...band(1, "10", "", "40") }), TODAY);
    assert.ok(r.ok, JSON.stringify(r));
    assert.deepEqual(r.value.lines.map((l) => [l.tierMinJobs, l.tierMaxJobs, l.unitPricePence]), [[1, 9, 4100], [10, null, 4000]]);
  });

  test("overlapping, gapped and upside-down bands are refused, naming them", () => {
    const f = priceField("cp12");
    assert.match(errorsOf({ ...band(0, "1", "10", "41"), ...band(1, "10", "", "40") })[f], /"1–10 jobs" and "10\+ jobs" overlap/);
    assert.match(errorsOf({ ...band(0, "1", "", "41"), ...band(1, "10", "20", "40") })[f], /overlap/);
    assert.match(errorsOf({ ...band(0, "1", "9", "41"), ...band(1, "11", "", "40") })[f], /gap between "1–9 jobs" and "11\+ jobs"/);
    assert.match(errorsOf(band(0, "9", "1", "41"))[f], /below the lowest/);
    assert.match(errorsOf({ ...band(0, "1", "9", "41"), ...band(1, "1", "9", "40") })[f], /overlap/);
  });

  test("a single band covering everything is sent to the simple box, because as a band it would need a commitment", () => {
    assert.match(errorsOf(band(0, "1", "", "41"))[priceField("cp12")], /single price box/);
  });

  test("half-filled bands and both kinds of price are refused", () => {
    assert.ok(errorsOf(band(0, "", "9", "41"))["band:cp12:0"]);
    assert.ok(errorsOf(band(0, "1", "x", "41"))["band:cp12:0"]);
    assert.ok(errorsOf(band(0, "1", "9", ""))["band:cp12:0"]);
    assert.ok(errorsOf(band(0, "1.5", "9", "41"))["band:cp12:0"]);
    assert.match(errorsOf({ [priceField("cp12")]: "41", ...band(0, "1", "9", "40") })[priceField("cp12")], /not both/);
  });

  test("dates must exist, start today or later and run forwards", () => {
    const p = { [priceField("cp12")]: "41" };
    assert.deepEqual(errorsOf({ ...p, effectiveFrom: TODAY }), {});
    assert.deepEqual(errorsOf({ ...p, effectiveTo: "2027-01-01" }), {}, "one day is allowed");
    for (const bad of ["", "2026-12-14", "2027-02-31", "01/01/2027", "0027-01-01"]) assert.ok(errorsOf({ ...p, effectiveFrom: bad }).effectiveFrom, bad);
    assert.ok(errorsOf({ ...p, effectiveTo: "2026-12-31" }).effectiveTo);
    assert.ok(errorsOf({ ...p, effectiveTo: "2027-02-30" }).effectiveTo);
    assert.equal(isRealDate("2028-02-29"), true);
  });

  test("a name and at least one price are needed", () => {
    assert.ok(errorsOf({ name: " ", [priceField("cp12")]: "41" }).name);
    assert.match(errorsOf({}).form, /at least one service/);
    assert.match(errorsOf({ [priceField("not-a-service")]: "41" }).form, /at least one service/, "an unknown service is not read");
  });

  test("the same details are the same draft whatever order the lines come back in", () => {
    const r = parseDraft(form({ ...band(0, "1", "9", "41"), ...band(1, "10", "", "40") }), TODAY);
    assert.ok(r.ok);
    assert.equal(sameDraft(r.value, { ...r.value, lines: [...r.value.lines].reverse() }), true);
    assert.equal(sameDraft(r.value, { ...r.value, lines: [{ ...r.value.lines[0], unitPricePence: 1 }, r.value.lines[1]] }), false);
  });

  test("a commitment is a whole number, nought included, for this month or the next eleven", () => {
    assert.deepEqual(["0", "20", " 5 ", "", "-1", "2.5", "1e2", "100000"].map(parseJobs), [0, 20, 5, null, null, null, null, null]);
    const months = commitmentMonths(TODAY);
    assert.deepEqual([months[0], months[1], months.at(-1), months.length], ["2026-12-01", "2027-01-01", "2027-11-01", 12]);
  });
});

describe("what the office reads", () => {
  const a = (status: string, effectiveFrom: string, effectiveTo: string | null = null) => ({ status, effectiveFrom, effectiveTo });

  test("each agreement is in one state, inclusive of its first and last day", () => {
    const states = [
      [a("draft", "2026-01-01"), "draft"], [a("active", TODAY), "current"], [a("active", "2026-01-01", TODAY), "current"],
      [a("active", "2026-12-16"), "future"], [a("active", "2026-01-01", "2026-12-14"), "ended"], [a("expired", "2026-01-01", TODAY), "ended"], [a("expired", "2027-01-01", TODAY), "cancelled"],
    ] as const;
    for (const [agreement, state] of states) assert.equal(agreementState(agreement, TODAY), state, JSON.stringify(agreement));
    assert.match(describeDates(a("expired", "2027-01-01", TODAY), TODAY), /never applied/);
    assert.match(describeDates(a("active", "2027-01-01"), TODAY), /Starts 1 January 2027, with no end date/);
  });

  const flat = { id: "l", productId: "cp12", tierMinJobs: 0, tierMaxJobs: null, unitPricePence: 4123 };
  const under = (lines: (typeof flat | { id: string; productId: string; tierMinJobs: number; tierMaxJobs: number | null; unitPricePence: number })[], committedJobs: number | null = null) =>
    pricesUnder({ agreementId: "a", lines, committedJobs }, "2027-01-01");

  test("the effect states the new price against the present one", () => {
    const [cp12, service] = under([flat]);
    assert.equal(describeEffect("2027-01-01", cp12, 4500, TODAY), "New jobs from 1 January 2027 will be £41.23 instead of £45.00.");
    assert.equal(describeEffect(TODAY, cp12, 4123, TODAY), "New jobs from today will stay at £41.23.");
    assert.equal(describeEffect("2027-01-01", service, 5000, TODAY), "New jobs from 1 January 2027 will be £60.00 instead of £50.00, the list price. No price for this service in the agreement.");
  });

  test("bands with no commitment, or one outside them, say plainly that list price is charged", () => {
    const line = { ...flat, tierMinJobs: 10, tierMaxJobs: 20 };
    assert.match(describeEffect("2027-01-01", under([line])[0], 4500, TODAY), /stay at £45\.00, the list price\. Priced by volume, and no commitment is recorded for January 2027/);
    assert.match(under([line], 5)[0].reason!, /5 jobs committed for January 2027 are outside every band/);
    assert.equal(describeEffect("2027-01-01", under([line], 12)[0], 4500, TODAY), "New jobs from 1 January 2027 will be £41.23 instead of £45.00, for the 12 jobs committed for January 2027.");
  });

  test("the appliance rule on screen is the arithmetic the job uses", () => {
    for (const product of productList) {
      const extra = calculatePrice(4, product.id).extraCharge;
      assert.equal(calculatePrice(3, product.id).extraCharge, 0);
      const rule = extraApplianceRule(product.id);
      if (extra === 0) assert.match(rule, /Same price however many/);
      else assert.ok(rule.includes("up to 3 appliances") && rule.includes(formatPence(extra * 100)), rule);
    }
  });
});

describe("no price is offered to the owner", () => {
  test("the form holds no figure and no default, and a new draft starts blank", () => {
    const dir = "src/app/admin/organisations/[id]/prices";
    const source = ["AgreementForm.tsx", "PriceControls.tsx", "new/page.tsx"].map((f) => readFileSync(`${dir}/${f}`, "utf8")).join("\n");
    assert.ok(!/placeholder|DEFAULT_VOLUME_TIERS|£\d/.test(source));
    assert.match(source, /serviceFields\(\[\]\)/);
  });
});
