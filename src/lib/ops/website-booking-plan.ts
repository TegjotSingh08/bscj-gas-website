/**
 * Website bookings, read back and compared with the jobs recorded here. Pure.
 *
 * The public website that is live today has no database. When somebody books,
 * it writes one calendar entry (the only complete record), sends two emails,
 * and keeps a short-lived reservation. This module reads that entry's text,
 * matches it to a job **by identifier only**, and says what an import would
 * and would not know.
 *
 * It only compares: no function here, or in the command that prints it,
 * writes a job, a customer, an invoice, a payment, a certificate or a message.
 * Adding one reviewed booking is `website-booking-add.ts`.
 *
 * **Never matched on price, service or date.** Two customers pay £45 on the
 * same day; only the calendar entry's own id, and the booking reference that
 * is a one-way digest of it, say which booking is which. A resemblance is
 * reported as a question for a person.
 */

import { createHash } from "node:crypto";

import { products, type ProductId } from "../booking/products";
import { bookingReference } from "../booking/reference";

export type CalendarText = {
  id: string;
  status: string;
  description: string;
  start: Date | null;
  end: Date | null;
  createdAt: Date | null;
};

/** Changes when anything about the entry does. Compared, never trusted. */
export function entryVersion(event: Pick<CalendarText, "id" | "status" | "description" | "start" | "end">): string {
  return createHash("sha256")
    .update(JSON.stringify([event.id, event.status, event.description, event.start, event.end]))
    .digest("hex");
}

export type WebsiteBooking = {
  eventId: string;
  reference: string;
  cancelled: boolean;
  start: Date | null;
  end: Date | null;
  bookedAt: Date | null;
  serviceText: string | null;
  productId: ProductId | null;
  customerName: string | null;
  phone: string | null;
  email: string | null;
  customerType: "landlord" | "letting_agent" | "tenant" | "homeowner" | null;
  address: string | null;
  postcode: string | null;
  tenant: string | null;
  accessNotes: string | null;
  applianceCount: number | null;
  pricePence: number | null;
  termsVersion: string | null;
  /** Fields the entry should have carried and did not, by name. */
  missing: string[];
};

/** The value after `Label: `, from the first line that starts with it. The customer's own words are always on one line. */
function line(text: string, label: string): string | null {
  const start = `${label}: `;
  for (const row of text.split(/\r?\n/)) {
    if (row.startsWith(start)) return row.slice(start.length).trim() || null;
  }
  return null;
}

const TYPES: Record<string, WebsiteBooking["customerType"]> = {
  Landlord: "landlord",
  "Letting agent": "letting_agent",
  Tenant: "tenant",
  Homeowner: "homeowner",
};
const POSTCODE = /\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/i;

export function readWebsiteBooking(event: CalendarText): WebsiteBooking {
  const text = event.description;
  const serviceText = line(text, "Service");
  const product = Object.values(products).find((p) => p.name === serviceText) ?? null;
  const address = line(text, "Property");
  const postcode = address?.match(POSTCODE);
  const price = /^£(\d+)(?:\.(\d{2}))? total\b/.exec(line(text, "Price") ?? "");
  const appliances = /^\d{1,2}$/.exec(line(text, "Appliances") ?? "");
  const type = line(text, "Customer type");

  const booking = {
    eventId: event.id,
    reference: bookingReference(event.id),
    cancelled: event.status === "cancelled",
    start: event.start,
    end: event.end,
    bookedAt: event.createdAt,
    serviceText,
    productId: product?.id ?? null,
    customerName: line(text, "Customer"),
    phone: line(text, "Phone"),
    email: line(text, "Email"),
    customerType: type ? (TYPES[type] ?? null) : null,
    address,
    postcode: postcode ? `${postcode[1]} ${postcode[2]}`.toUpperCase() : null,
    tenant: line(text, "Tenant") === "not applicable" ? null : line(text, "Tenant"),
    accessNotes: line(text, "Access notes") === "none given" ? null : line(text, "Access notes"),
    applianceCount: appliances ? Number(appliances[0]) : null,
    pricePence: price ? Number(price[1]) * 100 + Number(price[2] ?? 0) : null,
    termsVersion: line(text, "Terms accepted"),
  };
  const required: [keyof typeof booking, string][] = [
    ["start", "appointment time"], ["productId", "service"], ["customerName", "customer name"], ["phone", "phone"], ["email", "email"],
    ["customerType", "customer type"], ["address", "address"], ["postcode", "postcode"], ["pricePence", "price"],
  ];
  return { ...booking, missing: required.filter(([key]) => booking[key] === null).map(([, name]) => name) };
}

/** What a recorded job needs to be recognised. No personal details. */
export type JobIdentity = {
  id: string;
  reference: string;
  calendarEventId: string | null;
  calendarPreviousEventId: string | null;
  appointmentStart: Date | null;
  pricePence: number;
  productId: string;
  postcode: string | null;
};

export type Decision =
  /** Already a job here. Nothing to do. */
  | "recorded"
  /** A job here, but the two disagree about something. */
  | "recorded_differs"
  /** Not linked, but a job at the same postcode and time exists. A person must say whether they are the same. */
  | "possible_duplicate"
  /** Not here, readable in full, and waiting for a person's answers. */
  | "needs_review"
  /** Not here, and the entry is missing something it should have. */
  | "incomplete"
  /** Removed from the calendar. Never proposed for import. */
  | "cancelled"
  /** Not here, and a person has said it is a test. Never worked out from the entry. */
  | "marked_test";

/** What a person said when marking an entry as a test. */
export type TestMark = { reason: string; markedAt: Date; markedByName: string | null };

export type PlannedBooking = {
  booking: WebsiteBooking;
  decision: Decision;
  jobId: string | null;
  /** In words, for a person. Never contains a customer's details. */
  reasons: string[];
  mark?: TestMark;
};

export function planWebsiteBookings(bookings: readonly WebsiteBooking[], jobs: readonly JobIdentity[], marks: ReadonlyMap<string, TestMark> = new Map()): PlannedBooking[] {
  const seen = new Set<string>();
  return [...bookings]
    .sort((a, b) => (b.start?.getTime() ?? 0) - (a.start?.getTime() ?? 0))
    .filter((b) => !seen.has(b.eventId) && seen.add(b.eventId))
    .map((booking) => {
      const job =
        jobs.find((j) => j.calendarEventId === booking.eventId || j.calendarPreviousEventId === booking.eventId) ??
        jobs.find((j) => j.reference === booking.reference);
      if (job) {
        const reasons: string[] = [];
        if (booking.cancelled && job.calendarEventId === booking.eventId) reasons.push("The calendar entry has been cancelled, but the job is still recorded.");
        // A moved appointment leaves the old entry behind on purpose, so times are only compared for the current one.
        if (!booking.cancelled && job.calendarEventId === booking.eventId && booking.start && job.appointmentStart?.getTime() !== booking.start.getTime()) reasons.push("The appointment time differs.");
        if (booking.pricePence !== null && booking.pricePence !== job.pricePence) reasons.push("The price differs.");
        if (booking.productId !== null && booking.productId !== job.productId) reasons.push("The service differs.");
        return { booking, decision: reasons.length ? "recorded_differs" : "recorded", jobId: job.id, reasons };
      }
      const mark = marks.get(booking.eventId);
      if (mark) return { booking, decision: "marked_test", jobId: null, reasons: [], mark };
      if (booking.cancelled) return { booking, decision: "cancelled", jobId: null, reasons: ["Removed from the calendar."] };
      const similar = jobs.find((j) => j.postcode !== null && j.postcode.replace(/\s/g, "").toUpperCase() === booking.postcode?.replace(/\s/g, "") && j.appointmentStart?.getTime() === booking.start?.getTime() && booking.start !== null);
      if (similar) return { booking, decision: "possible_duplicate", jobId: similar.id, reasons: ["A job at the same postcode and time is recorded under another reference."] };
      if (booking.missing.length) return { booking, decision: "incomplete", jobId: null, reasons: [`The calendar entry does not give: ${booking.missing.join(", ")}.`] };
      return { booking, decision: "needs_review", jobId: null, reasons: [] };
    });
}

/** What the calendar entry can and cannot supply, field by field. Shown to the person reviewing it. */
export const FIELD_SOURCES: readonly { field: string; source: string }[] = [
  { field: "Reference", source: "Worked out from the calendar entry’s id, exactly as the customer’s confirmation email shows it" },
  { field: "Appointment, service and agreed price", source: "The calendar entry" },
  { field: "Customer, property and access notes", source: "The calendar entry. The address is one line, so house, street and town are confirmed by a person" },
  { field: "Booked at, terms version", source: "The calendar entry" },
];

/** Questions only a person can answer. None is guessed from a date or a price. */
export const UNKNOWN_FROM_CALENDAR: readonly string[] = [
  "Whether the visit happened, and when it finished",
  "Which engineer attended",
  "Whether a certificate was given, and its number and dates",
  "Whether an invoice was sent, and its number",
  "Whether, when and how the customer paid",
];

/**
 * Website visits in the next few days that no job here stands for, soonest first.
 *
 * They are the calendar's word and nothing more: not a job, not allocated to an
 * engineer, not known to be done or paid.
 */
export function upcomingUnrecorded(rows: readonly PlannedBooking[], from: Date, days: number): PlannedBooking[] {
  const until = from.getTime() + days * 86_400_000;
  return rows
    .filter((row) => ["needs_review", "incomplete", "possible_duplicate"].includes(row.decision))
    .filter(({ booking }) => booking.start !== null && booking.start.getTime() >= from.getTime() && booking.start.getTime() < until)
    .sort((a, b) => a.booking.start!.getTime() - b.booking.start!.getTime());
}
