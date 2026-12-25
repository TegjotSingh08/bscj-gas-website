import "server-only";

import { and, eq, gt, isNotNull, lt, ne, notInArray, sql } from "drizzle-orm";

import { bookingConfigFor } from "@/lib/booking/config";
import type { ProductId } from "@/lib/booking/products";
import { fetchUnsyncedReservations } from "@/lib/booking/reservations";
import { countBookingsByDate, isDayFullyBooked, isSlotStillAvailable } from "@/lib/booking/slots";
import { isoDateInZone, parseIsoDate, zonedTimeToUtc } from "@/lib/booking/time";
import type { getDb } from "@/lib/db/client";
import { appUsers, jobs } from "@/lib/db/schema";
import { fetchBookingEvents, fetchBusyPeriods, fetchWebsiteBookingEvents } from "@/lib/google/calendar";
import { calendarKey, officeCalendarId, websiteCalendarId } from "@/lib/google/calendar-identity";
import { TERMINAL_STATUSES } from "@/lib/jobs/lifecycle";

/**
 * Whether the engineer on a job can stay on it at a time this office did not choose.
 *
 * A time taken from the website calendar never went through this office's own booking checks, so they are asked here:
 * hours, notice, the day's limit, what is in both calendars, and the engineer's other jobs with the usual gap between.
 * An engineer who passes has not been asked; nothing here says they have. Anything that fails, **or cannot be read**,
 * is a reason not to keep them.
 */

type Db = NonNullable<ReturnType<typeof getDb>>;

export type EngineerFit = { engineerId: string; name: string; stays: boolean; reasons: string[] };

const UNREADABLE = "Whether they are free then could not be checked.";

export async function engineerFit(
  db: Db,
  input: { jobId: string; engineerId: string; productId: string; eventId: string; start: Date; end: Date; now: Date },
): Promise<EngineerFit> {
  const { start, end, now } = input;
  const product = bookingConfigFor(input.productId as ProductId);
  // The longer of what the service takes and what the entry says.
  const config = { ...product, appointmentMinutes: Math.max(product.appointmentMinutes, Math.ceil((end.getTime() - start.getTime()) / 60_000)) };
  const reasons: string[] = [];

  const [engineer] = await db.select({ name: appUsers.name, role: appUsers.role, isActive: appUsers.isActive }).from(appUsers).where(eq(appUsers.id, input.engineerId)).limit(1);
  const name = engineer?.name ?? "The engineer";
  if (!engineer?.isActive || engineer.role !== "engineer") reasons.push("Their access has been stopped.");

  const [clash] = await db.select({ reference: jobs.reference }).from(jobs).where(otherJobAt(input.engineerId, input.jobId, start, end, config.bufferMinutes)).limit(1);
  if (clash) reasons.push(`They are on job ${clash.reference} at that time, or too close to it.`);

  if (!isSlotStillAvailable(start.toISOString(), [], now, config)) reasons.push("It is not a time this office books: outside its hours, or too soon.");

  try {
    const date = isoDateInZone(start, config.timeZone);
    const day = parseIsoDate(date)!;
    const dayStart = zonedTimeToUtc({ ...day, hour: 0, minute: 0 }, config.timeZone);
    const dayEnd = new Date(dayStart.getTime() + 24 * 3_600_000);
    const around = [new Date(start.getTime() - 24 * 3_600_000), new Date(start.getTime() + 24 * 3_600_000)] as const;
    const website = websiteCalendarId()!;
    const separate = calendarKey(website) !== calendarKey(officeCalendarId());

    const [officeBusy, websiteBusy, officeBookings, websiteBookings, reserved] = await Promise.all([
      separate ? fetchBusyPeriods(...around) : [],
      fetchBusyPeriods(...around, website),
      separate ? fetchBookingEvents(dayStart, dayEnd) : [],
      fetchWebsiteBookingEvents(dayStart, dayEnd),
      fetchUnsyncedReservations(dayStart, dayEnd, input.jobId),
    ]);
    if (reserved.status !== "ok") throw new Error("reservations");

    // The entry itself. If Google has run it together with a neighbour it is not recognised, which reads as busy: the safe way to be wrong.
    const others = websiteBusy.filter((period) => !(period.start.getTime() === start.getTime() && period.end.getTime() === end.getTime()));
    const busy = [...officeBusy, ...others, ...reserved.reservations].filter((period) => {
      const gap = config.bufferMinutes * 60_000;
      return period.start.getTime() < end.getTime() + gap && period.end.getTime() + gap > start.getTime();
    });
    if (busy.length > 0) reasons.push("Something else is in the calendar at that time, or too close to it.");

    const counts = countBookingsByDate(
      [
        ...officeBookings,
        ...websiteBookings.flatMap((booking) => (booking.id !== input.eventId && booking.status !== "cancelled" && booking.start ? [{ start: booking.start }] : [])),
        ...reserved.reservations,
      ],
      config,
    );
    if (isDayFullyBooked(counts, date, config)) reasons.push("That day already has as many bookings as this office takes.");
  } catch {
    reasons.push(UNREADABLE);
  }

  return { engineerId: input.engineerId, name, stays: reasons.length === 0, reasons };
}

/** Another open visit of this engineer's that overlaps, counting the usual gap. */
function otherJobAt(engineerId: string, jobId: string, start: Date, end: Date, bufferMinutes: number) {
  const gap = bufferMinutes * 60_000;
  return and(
    eq(jobs.assignedEngineerId, engineerId),
    ne(jobs.id, jobId),
    notInArray(jobs.lifecycleStatus, [...TERMINAL_STATUSES]),
    isNotNull(jobs.appointmentStart),
    lt(jobs.appointmentStart, new Date(end.getTime() + gap)),
    gt(jobs.appointmentEnd, new Date(start.getTime() - gap)),
  );
}

/**
 * For the write itself: takes the engineer's row, so two such changes to one engineer go one after the other, then
 * stops everything if they have been switched off or given an overlapping job since they were checked.
 */
export function requireEngineerStillFits(db: Db, input: { engineerId: string; jobId: string; productId: string; start: Date; end: Date }) {
  const { bufferMinutes } = bookingConfigFor(input.productId as ProductId);
  const clash = db.select({ id: jobs.id }).from(jobs).where(otherJobAt(input.engineerId, input.jobId, input.start, input.end, bufferMinutes));
  return [
    db.select({ id: appUsers.id }).from(appUsers).where(eq(appUsers.id, input.engineerId)).for("update"),
    db
      .select({ fits: sql<number>`1 / count(*)::int` })
      .from(appUsers)
      .where(and(eq(appUsers.id, input.engineerId), eq(appUsers.isActive, true), sql`not exists (${clash})`)),
  ] as const;
}
