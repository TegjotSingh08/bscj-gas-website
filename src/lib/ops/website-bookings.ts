import "server-only";

import { eq, isNull } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { appUsers, jobs, properties, websiteBookingMarks } from "@/lib/db/schema";
import { officeCalendarId, websiteCalendarId } from "@/lib/google/calendar-identity";
import { fetchWebsiteBookingEvents, isCalendarConfigured } from "@/lib/google/calendar";
import { entryVersion, planWebsiteBookings, readWebsiteBooking, type CalendarText, type JobIdentity, type PlannedBooking, type TestMark } from "./website-booking-plan";

/**
 * The read behind the "Website bookings" pages and the dry-run command.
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

/** How the calendar is read. Tests pass their own; everything else reads Google. */
export type ReadEvents = (from: Date, to: Date) => Promise<CalendarText[]>;

const DAY = 86_400_000;

async function readBoth(now: Date, readEvents?: ReadEvents) {
  if (!readEvents && !isCalendarConfigured()) return { status: "calendar_not_connected" } as const;
  const db = getDb();
  if (!db) return { status: "database_unavailable" } as const;

  const from = new Date(now.getTime() - 365 * DAY);
  const to = new Date(now.getTime() + 180 * DAY);

  let events: CalendarText[];
  try {
    events = await (readEvents ?? fetchWebsiteBookingEvents)(from, to);
  } catch {
    return { status: "calendar_unavailable" } as const;
  }

  let recorded: JobIdentity[];
  let marks: Map<string, TestMark>;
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
    const marked = await db
      .select({ eventId: websiteBookingMarks.calendarEventId, reason: websiteBookingMarks.reason, markedAt: websiteBookingMarks.markedAt, markedByName: appUsers.name })
      .from(websiteBookingMarks)
      .leftJoin(appUsers, eq(appUsers.id, websiteBookingMarks.markedBy))
      .where(isNull(websiteBookingMarks.restoredAt));
    marks = new Map(marked.map(({ eventId, ...mark }) => [eventId, mark]));
  } catch {
    return { status: "database_unavailable" } as const;
  }

  return { status: "ok", from, to, events, recorded, marks } as const;
}

export async function readWebsiteBookings(now: Date = new Date(), readEvents?: ReadEvents): Promise<WebsiteBookings> {
  const found = await readBoth(now, readEvents);
  if (found.status !== "ok") return found;
  const { from, to, events, recorded, marks } = found;
  return { status: "ok", from, to, rows: planWebsiteBookings(events.map(readWebsiteBooking), recorded, marks) };
}

export type OneWebsiteBooking =
  | {
      status: "ok";
      planned: PlannedBooking;
      /** The entry exactly as it is written, for the person reviewing it. */
      text: string;
      /** Changes when anything about the entry does. Compared, never trusted. */
      version: string;
      recorded: readonly JobIdentity[];
    }
  | { status: "not_found" }
  | { status: Exclude<WebsiteBookings["status"], "ok"> };

/** One booking, read fresh, by the reference its own calendar id gives. */
export async function readOneWebsiteBooking(reference: string, now: Date = new Date(), readEvents?: ReadEvents): Promise<OneWebsiteBooking> {
  const found = await readBoth(now, readEvents);
  if (found.status !== "ok") return found;
  const planned = planWebsiteBookings(found.events.map(readWebsiteBooking), found.recorded, found.marks).find((row) => row.booking.reference === reference);
  const event = planned && found.events.find((e) => e.id === planned.booking.eventId);
  if (!planned || !event) return { status: "not_found" };
  return { status: "ok", planned, text: event.description, version: entryVersion(event), recorded: found.recorded };
}

/**
 * Whether the public website books into a calendar this office does not write
 * to. If so, moving or cancelling an added job here cannot change that entry.
 */
export function websiteCalendarIsSeparate(): boolean {
  return websiteCalendarId() !== officeCalendarId();
}
