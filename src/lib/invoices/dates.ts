/**
 * Invoice dates are **Europe/London calendar dates**.
 *
 * The date printed on an invoice, the day it falls due and the month a job belongs to all follow the business's own
 * calendar. A server clock in UTC is an hour behind it all summer, so an invoice issued at 00:30 on 1 July would
 * otherwise be dated 30 June.
 *
 * Invoices issued before the printed date was recorded keep the date their stored PDF shows. Nothing historical is
 * recalculated or redrawn.
 */

import { bookingConfig } from "@/lib/booking/config";
import { isoDateInZone } from "@/lib/booking/time";

/** The business's calendar date at an instant, `YYYY-MM-DD`. */
export function businessDate(instant: Date): string {
  return isoDateInZone(instant, bookingConfig.timeZone);
}

/** "1 Jul 2026, 00:30", in the business's time. */
export function businessDateTime(instant: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: bookingConfig.timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(instant);
}

/**
 * The issue date printed on an issued invoice.
 *
 * Recorded on the invoice at issue (`billing_snapshot.issuedOn`). Where it was not recorded, the invoice was drawn
 * under the earlier rule, which is reproduced so screens agree with the PDF: the London day for a monthly invoice,
 * the UTC day for a single-job one.
 */
export function printedIssueDate(invoice: {
  issuedAt: Date | null;
  billingSnapshot: unknown;
  periodStart: string | null;
}): string | null {
  const recorded =
    typeof invoice.billingSnapshot === "object" && invoice.billingSnapshot !== null
      ? (invoice.billingSnapshot as { issuedOn?: unknown }).issuedOn
      : null;
  if (typeof recorded === "string" && /^\d{4}-\d{2}-\d{2}$/.test(recorded)) return recorded;
  if (!invoice.issuedAt) return null;
  return invoice.periodStart ? businessDate(invoice.issuedAt) : invoice.issuedAt.toISOString().slice(0, 10);
}
