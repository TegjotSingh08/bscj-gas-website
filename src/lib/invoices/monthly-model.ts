/**
 * Monthly agency invoicing: the rules that need no database.
 *
 * The owner's terms (1 December 2026): eligible completed, unbilled jobs of an agency on agreed monthly billing are
 * consolidated by calendar month; the office reviews and issues after the month has ended; payment is due 14 calendar
 * days after the actual issue date, with that date shown; each item identifies the property, service, completion
 * date, job reference and agreed price.
 *
 * Every date here is a **Europe/London** calendar date. A job completed at 00:30 on 1 November British Summer Time is
 * a November job although the clock in UTC still says October.
 */

import { bookingConfig } from "@/lib/booking/config";
import { isProductId, productFor } from "@/lib/booking/products";
import { isoDateInZone, zonedTimeToUtc } from "@/lib/booking/time";
import { parsePriceSnapshot } from "@/lib/pricing/snapshot";
import { formatInvoiceDate, formatPence } from "./model";

/** Calendar days from the day a monthly invoice is issued to the day it is due. */
export const MONTHLY_DUE_DAYS = 14;

/** Printed on a monthly invoice, beside the exact due date. */
export const MONTHLY_PAYMENT_TERMS = "Payment due within 14 days of the invoice date.";

export type BillingMonth = {
  /** "2026-11" */
  month: string;
  /** First and last calendar day, `YYYY-MM-DD`. */
  periodStart: string;
  periodEnd: string;
  /** The instants the month begins (inclusive) and ends (exclusive) in London. */
  start: Date;
  end: Date;
};

const pad = (n: number) => String(n).padStart(2, "0");

export function billingMonth(value: unknown): BillingMonth | null {
  const match = typeof value === "string" ? /^(\d{4})-(\d{2})$/.exec(value) : null;
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (year < 2000 || month < 1 || month > 12) return null;

  const midnight = (y: number, m: number) =>
    zonedTimeToUtc({ year: y, month: m, day: 1, hour: 0, minute: 0 }, bookingConfig.timeZone);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();

  return {
    month: `${year}-${pad(month)}`,
    periodStart: `${year}-${pad(month)}-01`,
    periodEnd: `${year}-${pad(month)}-${pad(lastDay)}`,
    start: midnight(year, month),
    end: month === 12 ? midnight(year + 1, 1) : midnight(year, month + 1),
  };
}

/** The London calendar month an instant falls in. */
export function monthOfInstant(instant: Date): string {
  return isoDateInZone(instant, bookingConfig.timeZone).slice(0, 7);
}

/** True once the whole month is over in London. A month still running is never invoiced. */
export function isMonthClosed(period: BillingMonth, now: Date): boolean {
  return now.getTime() >= period.end.getTime();
}

/** "November 2026" */
export function monthLabel(month: string): string {
  const parsed = billingMonth(month.slice(0, 7));
  if (!parsed) return month;
  return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${parsed.periodStart}T12:00:00Z`),
  );
}

/** "November 2026 (01/11/2026 to 30/11/2026)" */
export function periodLabel(periodStart: string, periodEnd: string): string {
  return `${monthLabel(periodStart)} (${formatInvoiceDate(periodStart)} to ${formatInvoiceDate(periodEnd)})`;
}

/** The property as it was recorded on the job when the work was taken. Null when there is not enough of it. */
export function snapshotAddress(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return null;
  const raw = value as Record<string, unknown>;
  const part = (key: string) => (typeof raw[key] === "string" ? (raw[key] as string).trim() : "");
  const postcode = part("postcode");
  if (!postcode || (!part("houseOrName") && !part("street"))) return null;
  return [part("houseOrName"), part("street"), part("town"), postcode].filter(Boolean).join(", ");
}

export type MonthlyJobFacts = {
  reference: string;
  productId: string;
  priceTotalPence: number;
  priceSnapshot: unknown;
  propertySnapshot: unknown;
  completedAt: Date;
};

export type MonthlyLine =
  | { ok: true; description: string; address: string; pricePence: number }
  | { ok: false; reason: string };

/**
 * One job as one invoice item, at the price agreed when the job was taken. Nothing is re-priced: the figure is the
 * job's own, and where its price record disagrees with it the job is held back for a person to look at.
 */
export function monthlyLineFor(job: MonthlyJobFacts): MonthlyLine {
  if (!Number.isInteger(job.priceTotalPence) || job.priceTotalPence <= 0) {
    return { ok: false, reason: "The job has no agreed price." };
  }
  const snapshot = parsePriceSnapshot(job.priceSnapshot);
  if (snapshot && snapshot.totalPence !== job.priceTotalPence) {
    return { ok: false, reason: "The job's price and its price record disagree. Check the job before billing it." };
  }
  const address = snapshotAddress(job.propertySnapshot);
  if (!address) return { ok: false, reason: "The job has no complete property address recorded." };

  const name = isProductId(job.productId) ? productFor(job.productId).name : job.productId;
  const extras = snapshot && snapshot.extraAppliances > 0 && snapshot.extraAppliancePence > 0 ? snapshot : null;
  const service = extras
    ? `${name}, including ${extras.extraAppliances} additional appliance${extras.extraAppliances === 1 ? "" : "s"} (${formatPence(
        extras.extraAppliances * extras.extraAppliancePence,
      )})`
    : name;
  const completed = formatInvoiceDate(isoDateInZone(job.completedAt, bookingConfig.timeZone));

  return {
    ok: true,
    address,
    pricePence: job.priceTotalPence,
    description: `${address}\n${service}\nCompleted ${completed} · Job ${job.reference}`,
  };
}
