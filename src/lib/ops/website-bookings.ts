import "server-only";

import { eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { jobs, properties } from "@/lib/db/schema";
import { fetchWebsiteBookingEvents, isCalendarConfigured } from "@/lib/google/calendar";
import { planWebsiteBookings, readWebsiteBooking, type JobIdentity, type PlannedBooking } from "./website-booking-plan";

/**
 * The read behind the "Website bookings" page and the dry-run command.
 *
 * Two reads, no writes: the calendar (GET) and the jobs table (SELECT). Each
 * failure is its own answer. If the jobs cannot be read, nothing is called
 * "not recorded", because that would be a guess.
 */

export type WebsiteBookings =
  | { status: "ok"; from: Date; to: Date; rows: PlannedBooking[] }
  | { status: "calendar_not_connected" }
  | { status: "calendar_unavailable" }
  | { status: "database_unavailable" };

const DAY = 86_400_000;

export async function readWebsiteBookings(now: Date = new Date()): Promise<WebsiteBookings> {
  if (!isCalendarConfigured()) return { status: "calendar_not_connected" };
  const db = getDb();
  if (!db) return { status: "database_unavailable" };

  const from = new Date(now.getTime() - 365 * DAY);
  const to = new Date(now.getTime() + 180 * DAY);

  let events;
  try {
    events = await fetchWebsiteBookingEvents(from, to);
  } catch {
    return { status: "calendar_unavailable" };
  }

  let recorded: JobIdentity[];
  try {
    recorded = await db
      .select({
        id: jobs.id,
        reference: jobs.reference,
        calendarEventId: jobs.calendarEventId,
        calendarPreviousEventId: jobs.calendarPreviousEventId,
        appointmentStart: jobs.appointmentStart,
        pricePence: jobs.priceTotalPence,
        productId: jobs.productId,
        postcode: properties.postcode,
      })
      .from(jobs)
      .leftJoin(properties, eq(properties.id, jobs.propertyId));
  } catch {
    return { status: "database_unavailable" };
  }

  return { status: "ok", from, to, rows: planWebsiteBookings(events.map(readWebsiteBooking), recorded) };
}
