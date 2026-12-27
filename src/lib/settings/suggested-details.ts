/**
 * What the business details form starts with before anybody has saved it.
 *
 * Every value is one BSCJ has already confirmed and publishes on its own site
 * (`src/lib/business.ts`, `docs/business-details.md`). They are only typed into
 * the boxes: nothing is stored, and no invoice carries them, until a person
 * reads them and presses Save.
 *
 * Left empty on purpose: how to pay, because bank details are never in the
 * code; and the Gas Safe number, because the one on record is not confirmed as
 * this company's.
 */

import { business, legal } from "../business";
import { EMPTY_BUSINESS_IDENTITY, EMPTY_INVOICE_TERMS, type BusinessIdentity, type InvoiceTerms } from "./business-identity";

export type SuggestedDetails = { identity: BusinessIdentity; terms: InvoiceTerms };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Null once anything has been saved, so a box somebody emptied stays empty. */
export function suggestedDetails(identity: BusinessIdentity, terms: InvoiceTerms): SuggestedDetails | null {
  if (!same(identity, EMPTY_BUSINESS_IDENTITY) || !same(terms, EMPTY_INVOICE_TERMS)) return null;

  const address = (legal.registeredAddress ?? "").match(/^(.*), ([^,]+), ([^,]+), ([A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2})$/);
  return {
    identity: {
      ...EMPTY_BUSINESS_IDENTITY,
      // The names and services line as on the approved invoice design.
      displayName: business.legalName,
      tradingName: business.name,
      legalName: business.legalName,
      companyNumber: legal.companyNumber,
      addressLines: address ? [address[1]!, address[2]!, address[3]!] : [],
      postcode: address ? address[4]! : null,
      phone: business.phoneDisplay,
      email: business.emailGeneral,
      website: business.domain,
      serviceLines: ["Gas Safety Certificates (CP12)  |  Annual Boiler Service"],
      footerText: `${business.name} is a trading name of ${business.legalName}, registered in England and Wales.`,
    },
    terms: { ...EMPTY_INVOICE_TERMS, paymentTerms: "Payment is due after completion of the work." },
  };
}
