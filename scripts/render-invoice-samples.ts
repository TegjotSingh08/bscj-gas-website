/**
 * Renders the branded invoice samples: one blank, and populated **fictional** ones.
 *
 *     node --experimental-strip-types --import ./scripts/test-resolver.mjs scripts/render-invoice-samples.ts
 *
 * Writes PDFs to `docs/invoice-samples/`. The issuer lines are BSCJ SOLUTIONS LTD's confirmed company details;
 * payment terms and instructions are deliberately NOT payment details: they say they are to be confirmed, because the
 * bank account and terms of the new company have not been supplied. Customers, addresses and amounts are fictional.
 * Nothing here touches a database or a setting.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { renderInvoicePdf, renderInvoiceSvg } from "../src/lib/invoices/pdf/render";
import type { InvoiceRenderInput, InvoiceDocumentData } from "../src/lib/invoices/pdf/layout";
import { EMPTY_BUSINESS_IDENTITY, NOT_VAT_REGISTERED } from "../src/lib/settings/business-identity";

const OUT = path.resolve("docs/invoice-samples");
mkdirSync(OUT, { recursive: true });

const identity = {
  ...EMPTY_BUSINESS_IDENTITY,
  displayName: "BSCJ SOLUTIONS LTD",
  tradingName: "BSCJ Gas & Heating",
  legalName: "BSCJ SOLUTIONS LTD",
  companyNumber: "17513104",
  addressLines: ["Suite Ra01, 195–197 Wood Street", "London", "United Kingdom"],
  postcode: "E17 3NU",
  phone: "07494 949648",
  email: "hello@bscj-solutions.com",
  website: "www.bscj-solutions.com",
  serviceLines: ["Gas Safety Certificates (CP12)  |  Annual Boiler Service"],
};
const terms = {
  paymentTerms: "SAMPLE ONLY — payment terms are to be confirmed by BSCJ SOLUTIONS LTD before real use.",
  paymentDueDays: null,
  paymentInstructions: "SAMPLE ONLY — bank details are to be confirmed by BSCJ SOLUTIONS LTD.\nDo not pay anything against this sample.",
};

const empty: InvoiceDocumentData = {
  number: null, date: null, dueDate: null, payerName: "", billingAddressLines: [], propertyLine: null,
  lines: [], subtotalPence: 0, vatPence: 0, totalPence: 0, draft: false, voided: false,
};

const line = (description: string, quantity: number, unit: number) => ({ description, quantity, unitPricePence: unit, totalPence: quantity * unit });
const withTotal = (lines: ReturnType<typeof line>[], over: Partial<InvoiceDocumentData>): InvoiceDocumentData => {
  const total = lines.reduce((t, l) => t + l.totalPence, 0);
  return { ...empty, lines, subtotalPence: total, totalPence: total, ...over };
};

const samples: Record<string, InvoiceRenderInput> = {
  "blank-branded": { identity, terms, vat: NOT_VAT_REGISTERED, data: empty },
  "landlord-paid": {
    identity, terms, vat: NOT_VAT_REGISTERED,
    data: withTotal([line("Gas Safety Certificate (CP12)", 1, 4500)], {
      number: "BSCJ-001001", date: "18/11/2026", dueDate: "02/12/2026", payerName: "Ada Sample (SAMPLE LANDLORD)",
      billingAddressLines: ["12 Sample Gardens", "Wolverhampton", "WV6 8ZZ"], propertyLine: "16, Linden Grove, Wolverhampton, WV4 5NK",
    }),
  },
  "agency-paid-long": {
    identity, terms, vat: NOT_VAT_REGISTERED,
    data: withTotal([line("CP12 + Annual Boiler Service — with one additional appliance beyond the three covered by the fixed price, at the agreed rate", 1, 10500), line("Gas Safety Certificate (CP12)", 2, 4500)], {
      number: "BSCJ-001002", date: "18/11/2026", dueDate: "02/12/2026",
      payerName: "Westfield Lettings & Property Management (Wolverhampton and the Black Country) Limited (SAMPLE AGENCY)",
      billingAddressLines: ["The Old Corn Exchange, Suite 4B, 117–119 Extraordinarily Long Street Name Road", "Wolverhampton", "West Midlands", "WV1 1AA"],
      propertyLine: "Flat 3, Willow Court Apartments, 28 Another Very Long Residential Street Name, Wolverhampton, WV3 7DA",
    }),
  },
  "multi-page": {
    identity, terms, vat: NOT_VAT_REGISTERED,
    data: withTotal(
      Array.from({ length: 26 }, (_, i) => line(i % 5 === 0 ? `Gas Safety Certificate (CP12) — unit ${i + 1}, including the second appliance and the fixed-price allowance as agreed` : `Gas Safety Certificate (CP12) — unit ${i + 1}`, 1, 4500)),
      { number: "BSCJ-001003", date: "18/11/2026", dueDate: "02/12/2026", payerName: "Northgate Lettings (SAMPLE AGENCY)",
        billingAddressLines: ["1 Example Road", "Wolverhampton", "WV1 1AA"], propertyLine: "Portfolio visits, 26 properties, Wolverhampton" },
    ),
  },
  "vat-registered-illustration": {
    identity, terms, vat: { registered: true, number: "GB 000 0000 00 (ILLUSTRATION)", ratePercentBasisPoints: 2000, registeredFrom: null },
    data: { ...withTotal([line("Gas Safety Certificate (CP12)", 1, 4500)], { number: "BSCJ-001004", date: "18/11/2026", dueDate: "02/12/2026", payerName: "Ada Sample (SAMPLE LANDLORD)",
      billingAddressLines: ["12 Sample Gardens", "Wolverhampton", "WV6 8ZZ"], propertyLine: "16, Linden Grove, Wolverhampton, WV4 5NK" }), vatPence: 900, totalPence: 5400 },
  },
};

for (const [name, input] of Object.entries(samples)) {
  const { bytes, warnings } = renderInvoicePdf(input);
  writeFileSync(path.join(OUT, `${name}.pdf`), bytes);
  // Optional: every page of the preview as one HTML file, for a screenshot of pages a PDF thumbnailer does not draw.
  if (process.env.SAMPLE_HTML_DIR) {
    writeFileSync(path.join(process.env.SAMPLE_HTML_DIR, `${name}.html`), `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#888">${renderInvoiceSvg(input).svg}`);
  }
  console.log(name, `${bytes.length} bytes`, warnings.length ? `WARNINGS: ${warnings.join(" | ")}` : "no warnings");
}
