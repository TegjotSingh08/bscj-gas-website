import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { renderInvoicePdf, renderInvoiceSvg } from "./render";
import type { InvoiceDocumentData, InvoiceRenderInput } from "./layout";
import { EMPTY_BUSINESS_IDENTITY, NOT_VAT_REGISTERED } from "@/lib/settings/business-identity";

const identity = {
  ...EMPTY_BUSINESS_IDENTITY,
  displayName: "BSCJ SOLUTIONS LTD",
  tradingName: "BSCJ Gas & Heating",
  legalName: "BSCJ SOLUTIONS LTD",
  companyNumber: "17513104",
  addressLines: ["Suite Ra01, 195–197 Wood Street", "London", "United Kingdom"],
  postcode: "E17 3NU",
  phone: "07494 949648",
  email: "hello@example.invalid",
};
const terms = { paymentTerms: "Terms fixture.", paymentDueDays: null, paymentInstructions: "Bank fixture line one\nBank fixture line two" };

function data(over: Partial<InvoiceDocumentData> = {}): InvoiceDocumentData {
  return {
    number: "BSCJ-001001",
    date: "18/11/2026",
    dueDate: "02/12/2026",
    payerName: "Fixture Payer Ltd",
    billingAddressLines: ["1 Billing Road", "Billingtown", "WV1 1AA"],
    propertyLine: "9 Service Street, Serviceville, WV9 9ZZ",
    lines: [{ description: "Gas Safety Certificate (CP12)", quantity: 1, unitPricePence: 4500, totalPence: 4500 }],
    subtotalPence: 4500,
    vatPence: 0,
    totalPence: 4500,
    draft: false,
    voided: false,
    ...over,
  };
}
const input = (over: Partial<InvoiceRenderInput> = {}, d: Partial<InvoiceDocumentData> = {}): InvoiceRenderInput => ({
  identity,
  terms,
  vat: NOT_VAT_REGISTERED,
  data: data(d),
  ...over,
});
const text = (i: InvoiceRenderInput) => renderInvoiceSvg(i).svg.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const manyLines = (n: number) =>
  Array.from({ length: n }, (_, k) => ({ description: `Gas Safety Certificate (CP12) unit ${k + 1}`, quantity: 1, unitPricePence: 4500, totalPence: 4500 }));

describe("the branded invoice (layout 2)", () => {
  test("carries the configured legal identity, and nothing from the previous company", () => {
    const t = text(input());
    assert.match(t, /BSCJ SOLUTIONS LTD/);
    assert.match(t, /Trading as BSCJ Gas & Heating/);
    assert.match(t, /Company number 17513104/);
    assert.match(t, /Registered office: Suite Ra01, 195–197 Wood Street, London, United Kingdom, E17 3NU/);
    assert.doesNotMatch(t, /Supreme/i);
  });

  test("prints no claim that nobody configured: no experience, qualification or free-reminder wording", () => {
    const t = text(input());
    for (const claim of [/years/i, /experience/i, /qualified/i, /reminder/i, /Gas Safe\b/i, /insured/i]) assert.doesNotMatch(t, claim);
  });

  test("the billing address and the service address are separate, labelled things", () => {
    const t = text(input());
    assert.match(t, /BILL TO.*Fixture Payer Ltd.*1 Billing Road.*SERVICE ADDRESS.*9 Service Street/);
    const billing = t.indexOf("1 Billing Road");
    const service = t.indexOf("9 Service Street");
    assert.ok(billing > 0 && service > billing);
    assert.equal(t.includes("9 Service Street") && t.slice(0, service).includes("SERVICE ADDRESS"), true);
  });

  test("a configured qualifications line is printed, never silently dropped", () => {
    const t = text(input({ identity: { ...identity, serviceLines: ["Services one"], qualifications: "Configured qualification wording" } }));
    assert.match(t, /Services one.*Configured qualification wording/);
  });

  test("not VAT registered: no VAT wording at all; registered: subtotal, VAT and the number appear", () => {
    assert.doesNotMatch(text(input()), /VAT/);
    const registered = text(
      input({ vat: { registered: true, number: "GB000000000", ratePercentBasisPoints: 2000, registeredFrom: null } }, { vatPence: 900, totalPence: 5400 }),
    );
    assert.match(registered, /Subtotal/);
    assert.match(registered, /VAT \(£\)/);
    assert.match(registered, /VAT registration number: GB000000000/);
    assert.match(registered, /£54\.00/);
  });

  test("payment details are printed from configuration only, and the panel is absent when none is set", () => {
    assert.match(text(input()), /Details for Payment.*Bank fixture line one.*Bank fixture line two/);
    assert.doesNotMatch(text(input({ terms: { paymentTerms: null, paymentDueDays: null, paymentInstructions: null } })), /Details for Payment/);
  });

  test("a long business name and address wrap and stay whole; four lines of name are refused, not shrunk", () => {
    const longName = "Westfield Lettings & Property Management (Wolverhampton and the Black Country) Limited";
    const ok = renderInvoiceSvg(input({}, { payerName: longName, billingAddressLines: ["The Old Corn Exchange, Suite 4B, 117–119 Extraordinarily Long Street Name Road", "Wolverhampton", "WV1 1AA"] }));
    assert.deepEqual(ok.warnings, []);
    assert.match(ok.svg.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "), /Property Management/);
    const tooLong = renderInvoiceSvg(input({}, { payerName: "Word ".repeat(60) }));
    assert.ok(tooLong.warnings.some((w) => /payer's name/.test(w)));
  });

  test("lines that do not fit one page continue on another: one total, on the last page, nothing dropped", () => {
    const lines = manyLines(30);
    const total = lines.reduce((t, l) => t + l.totalPence, 0);
    const i = input({}, { lines, subtotalPence: total, totalPence: total });
    const svg = renderInvoiceSvg(i);
    assert.deepEqual(svg.warnings, []);
    const pages = svg.svg.split("<svg").length - 1;
    assert.equal(pages, 2);
    const t = text(i);
    for (let k = 1; k <= 30; k += 1) assert.ok(t.includes(`unit ${k} `) || t.endsWith(`unit ${k}`) || t.includes(`unit ${k}`), `line ${k}`);
    assert.equal((t.match(/Total \(£\):/g) ?? []).length, 1);
    assert.match(t, /Page 1 of 2/);
    assert.match(t, /Page 2 of 2/);
    assert.match(t, /continued/);
    assert.match(t, /£1,350\.00/);
    const pdf = Buffer.from(renderInvoicePdf(i).bytes).toString("latin1");
    assert.match(pdf, /\/Count 2/);
  });

  test("the total is never stranded alone: if it does not fit under the last row, that row moves with it", () => {
    // Find a line count where the rows fill page one so closely that the totals block cannot follow.
    let found = false;
    for (let n = 8; n <= 16 && !found; n += 1) {
      const lines = manyLines(n);
      const total = lines.reduce((t, l) => t + l.totalPence, 0);
      const svg = renderInvoiceSvg(input({}, { lines, subtotalPence: total, totalPence: total })).svg;
      const pages = svg.split("<svg").length - 1;
      if (pages === 2) {
        const second = svg.split("<svg")[2]!.replace(/<[^>]+>/g, " ");
        assert.match(second, /unit \d+/, `page two carries at least one line with the total (n=${n})`);
        found = true;
      }
    }
    assert.ok(found, "a boundary case exists in the range");
  });

  test("the preview and the PDF come from the same instructions, and the PDF is deterministic and carries real text", () => {
    const i = input({}, { lines: manyLines(30), subtotalPence: 135000, totalPence: 135000 });
    assert.deepEqual(renderInvoiceSvg(i).warnings, renderInvoicePdf(i).warnings);
    const a = renderInvoicePdf(i).bytes;
    assert.deepEqual(Buffer.from(a), Buffer.from(renderInvoicePdf(i).bytes));
    const pdf = Buffer.from(a).toString("latin1");
    assert.match(pdf, /\/FontFile2/, "fonts are embedded");
    assert.match(pdf, /\(Gas Safety Certificate \\\(CP12\\\) unit 1\) Tj/, "text is real text, so it is selectable");
  });

  test("a due date is printed when there is one, and no empty Due line or invented deadline when there is not", () => {
    assert.match(text(input()), /Due: 02\/12\/2026/);
    for (const layout of [1, 2] as const) {
      for (const over of [{}, { draft: true }, { voided: true }]) {
        const i = input({ layout }, { ...over, dueDate: null });
        const t = text(i);
        assert.doesNotMatch(t, /\bDue\b/i, `layout ${layout}`);
        assert.match(t, /BSCJ-001001/);
        assert.match(t, /18\/11\/2026/);
        assert.equal((t.match(/\d{2}\/\d{2}\/\d{4}/g) ?? []).length, 1, "the invoice date is the only date");
        assert.doesNotMatch(Buffer.from(renderInvoicePdf(i).bytes).toString("latin1"), /\(Due/);
      }
    }
  });

  test("a monthly invoice shows its billing period in place of a single service address", () => {
    const t = text(input({}, { billingPeriod: "November 2026 (01/11/2026 to 30/11/2026)", propertyLine: null }));
    assert.match(t, /BILLING PERIOD.*November 2026 \(01\/11\/2026 to 30\/11\/2026\)/);
    assert.doesNotMatch(t, /SERVICE ADDRESS/);
    assert.doesNotMatch(text(input()), /BILLING PERIOD/);
  });

  test("draft and void are stamped in a light tint and the original layout is still available", () => {
    assert.match(text(input({}, { draft: true })), /DRAFT/);
    assert.match(text(input({}, { voided: true })), /VOID/);
    assert.match(renderInvoiceSvg(input({ layout: 1 })).svg, /Invoice no:/);
    assert.doesNotMatch(renderInvoiceSvg(input({ layout: 1 })).svg, /BILL TO/);
  });
});
