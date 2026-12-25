import "server-only";

import { and, eq, isNull } from "drizzle-orm";

import { recordAudit } from "@/lib/audit/record";
import { assertCan } from "@/lib/auth/roles";
import type { Session } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { appUsers, jobs, websiteBookingMarks } from "@/lib/db/schema";
import { calendarKey, websiteCalendarId } from "@/lib/google/calendar-identity";
import { persistWebsiteBooking } from "@/lib/jobs/persist-booking";
import { checkAnswers, type AnswerErrors, type Answers, type RawAnswers } from "./website-booking-answers";
import { planWebsiteBookings } from "./website-booking-plan";
import { prepareWebsiteBooking } from "./website-booking-prepare";
import { readOneWebsiteBooking, type ReadEvents } from "./website-bookings";

/**
 * Adding one reviewed website booking to the jobs.
 *
 * 1. **The calendar entry is read again here**, and compared and prepared
 *    again. The form supplies the address split and the answer about the visit;
 *    service, price, time, customer and reference can only come from the entry.
 * 2. **Anything that moved stops it**, with the reason: an entry edited since
 *    the page was shown, cancelled, incomplete, already recorded, or at the
 *    same postcode and time as another job.
 * 3. **The ordinary recording code writes it**, all or nothing. Its key is the
 *    calendar entry's id, so two presses, or two people, make one job.
 * 4. **Nothing else happens.** No message, calendar write, invoice, payment,
 *    certificate or renewal. A finished visit does not go through
 *    `completeWork`, whose last step is automatic invoicing, and it is written
 *    with a billing hold so that the billing sweep leaves it alone as well.
 */

export type ReviewedBooking = {
  address: string;
  finishedAt: Date | null;
  engineerName: string | null;
  notes: string[];
};

export type AddResult =
  | { status: "ready"; reviewed: ReviewedBooking }
  | { status: "added"; jobId: string }
  | { status: "invalid"; errors: AnswerErrors }
  | { status: "refused"; reason: string; jobId: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const refused = (reason: string, jobId: string | null = null): AddResult => ({ status: "refused", reason, jobId });

export async function addWebsiteBooking(input: {
  session: Session;
  reference: string;
  /** The version of the entry the page showed. */
  version: string;
  answers: RawAnswers;
  /** False checks everything and writes nothing. */
  confirmed: boolean;
  now?: Date;
  readEvents?: ReadEvents;
}): Promise<AddResult> {
  const { session, now = new Date() } = input;
  assertCan(session.user.role, "job:schedule");

  const db = getDb();
  if (!db) return refused("The database is not available, so nothing was added.");

  const found = await readOneWebsiteBooking(input.reference, now, input.readEvents);
  if (found.status === "not_found") return refused("This booking is no longer in the website calendar, so it was not added.");
  if (found.status === "database_unavailable") return refused("The recorded jobs could not be read, so nothing was added. Try again.");
  if (found.status !== "ok") return refused("The booking calendar could not be read just now, so nothing was added. Try again.");

  const { planned } = found;
  const { draft, blocked } = prepareWebsiteBooking(planned, now);
  if (!draft) return refused(blocked.join(" "), planned.jobId);
  if (found.version !== input.version) return refused("The calendar entry has changed since this page was opened. Load the page again and check it before adding.");

  const checked = checkAnswers(input.answers, { start: draft.appointmentStart, bookedAt: planned.booking.bookedAt }, now);
  if (!checked.ok) return { status: "invalid", errors: checked.errors };
  const { answers } = checked;

  // A corrected postcode can reveal the job this one duplicates.
  const [again] = planWebsiteBookings([{ ...planned.booking, postcode: answers.address.postcode }], found.recorded);
  if (again!.decision !== "needs_review") return refused(["It may already be recorded under another reference.", ...again!.reasons].join(" "), again!.jobId);

  let engineerName: string | null = null;
  const engineerId = answers.completed?.engineerId ?? null;
  if (engineerId !== null) {
    const [engineer] = UUID.test(engineerId)
      ? await db.select({ name: appUsers.name }).from(appUsers).where(and(eq(appUsers.id, engineerId), eq(appUsers.role, "engineer"), eq(appUsers.isActive, true))).limit(1)
      : [];
    if (!engineer) return { status: "invalid", errors: { engineerId: "That is not an active engineer account." } };
    engineerName = engineer.name;
  }

  if (!input.confirmed) return { status: "ready", reviewed: reviewedFrom(answers, engineerName) };

  const saved = await persistWebsiteBooking(
    { ...draft, ...answers.address },
    { addedBy: session.user.id, bookedAt: planned.booking.bookedAt, termsVersion: planned.booking.termsVersion, completed: answers.completed, entry: { calendarKey: calendarKey(websiteCalendarId()), version: found.version, readAt: now } },
  );
  if (saved.status !== "created") {
    // Two presses at once: the database refused this one whole. Say what happened, not that it failed.
    const winner = saved.status === "exists" ? saved.jobId : await jobForEntry(db, draft.calendarEventId);
    if (winner) return refused("Somebody has just added this booking. It was not added twice.", winner);
    if (await isMarked(db, draft.calendarEventId)) return refused("Somebody has just marked this booking as a test, so it was not added.");
    return refused("The booking could not be recorded. It is safe to try again: it cannot be added twice.");
  }

  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind: "job.added_from_website_calendar",
    subjectType: "job",
    subjectId: saved.jobId,
    // What was decided, never who the customer is.
    detail: { reference: draft.reference, visit: answers.completed ? "completed" : "not_yet", engineerId },
  });
  return { status: "added", jobId: saved.jobId };
}

async function jobForEntry(db: NonNullable<ReturnType<typeof getDb>>, eventId: string): Promise<string | null> {
  try {
    const [job] = await db.select({ id: jobs.id }).from(jobs).where(eq(jobs.calendarEventId, eventId)).limit(1);
    return job?.id ?? null;
  } catch {
    return null;
  }
}

async function isMarked(db: NonNullable<ReturnType<typeof getDb>>, eventId: string): Promise<boolean> {
  try {
    const rows = await db.select({ id: websiteBookingMarks.calendarEventId }).from(websiteBookingMarks).where(and(eq(websiteBookingMarks.calendarEventId, eventId), isNull(websiteBookingMarks.restoredAt)));
    return rows.length > 0;
  } catch {
    return false;
  }
}

function reviewedFrom({ address, completed, notes }: Answers, engineerName: string | null): ReviewedBooking {
  return {
    address: [`${address.houseOrName} ${address.street}`, address.town, address.postcode].filter(Boolean).join(", "),
    finishedAt: completed?.finishedAt ?? null,
    engineerName,
    notes,
  };
}
