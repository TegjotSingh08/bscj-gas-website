import "server-only";

import { eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { jobs, websiteBookingSources } from "@/lib/db/schema";
import { calendarKey, officeCalendarId } from "@/lib/google/calendar-identity";
import type { AppointmentSource } from "./office-effects";

/**
 * Whose calendar a job's appointment is in.
 *
 * A job added from the website's calendar carries that calendar's event id.
 * Asking this office's calendar to delete or replace it finds nothing, which
 * used to be reported as done while the customer's real entry stood. So every
 * path that could change an appointment or a calendar entry asks this first,
 * and stops unless the answer is `own`.
 *
 * `own` needs evidence: no source row at all (booked here), or a recorded
 * calendar that is this office's. A calendar that was not recorded is unknown,
 * and unknown is refused like any other calendar that is not ours.
 */
export function appointmentSource(
  row: { sourceJobId?: string | null; sourceCalendarKey?: string | null },
  officeKey: string | null = calendarKey(officeCalendarId()),
): AppointmentSource {
  if (!row.sourceJobId) return "own";
  if (!row.sourceCalendarKey) return "external_unknown";
  return row.sourceCalendarKey === officeKey ? "own" : "external";
}

/** For a query that left-joins `websiteBookingSources` on the job. */
export const SOURCE_COLUMNS = {
  sourceJobId: websiteBookingSources.jobId,
  sourceCalendarKey: websiteBookingSources.calendarKey,
};

/** Raises when it cannot be read: "could not tell" must not pass as `own`. */
export async function loadAppointmentSource(jobId: string): Promise<AppointmentSource> {
  const db = getDb();
  if (!db) throw new Error("The database is not available.");
  const [row] = await db
    .select(SOURCE_COLUMNS)
    .from(jobs)
    .leftJoin(websiteBookingSources, eq(websiteBookingSources.jobId, jobs.id))
    .where(eq(jobs.id, jobId))
    .limit(1);
  return appointmentSource(row ?? {});
}
