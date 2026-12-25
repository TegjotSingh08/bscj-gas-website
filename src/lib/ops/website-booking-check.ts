import "server-only";

import { createHash } from "node:crypto";
import { and, eq, isNull, not, sql } from "drizzle-orm";

import { assertCan } from "@/lib/auth/roles";
import type { Session } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { activities, auditEvents, jobs, schedulingTokens, websiteBookingSources } from "@/lib/db/schema";
import { fetchWebsiteBookingEvent, isCalendarConfigured } from "@/lib/google/calendar";
import { calendarKey, websiteCalendarId } from "@/lib/google/calendar-identity";
import { jobOnIssuedInvoice } from "@/lib/invoices/claims";
import { cancelSupersededNotifications } from "@/lib/notifications/outbox";
import { engineerFit, requireEngineerStillFits, type EngineerFit } from "@/lib/scheduling/engineer-fit";
import { appointmentSource } from "@/lib/scheduling/appointment-source";
import { loadOfficeFacts } from "@/lib/scheduling/office";
import { officeOption } from "@/lib/scheduling/office-effects";
import { compareWithEntry, type Act, type Comparison } from "./website-booking-compare";
import type { CalendarText } from "./website-booking-plan";

/**
 * "Check the website calendar", for one job added from it.
 *
 * Two steps. Checking reads the entry and shows how it differs from the job;
 * it writes nothing. Applying carries what the person was shown, reads the
 * entry and the job again, works the answer out again, and stops if any of it
 * moved. The write is one transaction that goes no further unless the job is
 * still exactly as it was read.
 *
 * Neither step writes to a calendar or queues a message. The person using this
 * has spoken to the customer, or is about to.
 */

/** How the entry is read. Tests pass their own; everything else reads Google. */
export type ReadEntry = (eventId: string) => Promise<CalendarText | null>;

export type CheckResult =
  | { status: "checked"; comparison: Comparison; /** The job, and what was found about its engineer, as compared. Sent back when applying. */ seen: string; engineerAssigned: boolean; /** For a new time on an allocated job: whether the engineer can stay. */ engineer: EngineerFit | null }
  /** Not a finding. Nothing may be read into it. */
  | { status: "could_not_check"; reason: string }
  | { status: "refused"; reason: string };

export type ApplyResult = { status: "applied"; act: Act; engineer: EngineerFit | null } | Exclude<CheckResult, { status: "checked" }>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const refused = (reason: string) => ({ status: "refused", reason }) as const;
const couldNotCheck = (reason: string) => ({ status: "could_not_check", reason }) as const;
const NO_DATABASE = "The database is not available, so the entry could not be compared.";
const MOVED = "This job changed while you were looking at it. Nothing was changed. Check the website calendar again.";

async function loadJob(db: NonNullable<ReturnType<typeof getDb>>, jobId: string) {
  const [row] = await db
    .select({
      id: jobs.id,
      reference: jobs.reference,
      propertyId: jobs.propertyId,
      agentOrganisationId: jobs.agentOrganisationId,
      status: jobs.lifecycleStatus,
      start: jobs.appointmentStart,
      end: jobs.appointmentEnd,
      productId: jobs.productId,
      pricePence: jobs.priceTotalPence,
      engineerId: jobs.assignedEngineerId,
      eventId: jobs.calendarEventId,
      source: websiteBookingSources,
    })
    .from(jobs)
    .innerJoin(websiteBookingSources, eq(websiteBookingSources.jobId, jobs.id))
    .where(eq(jobs.id, jobId))
    .limit(1);
  return row ?? null;
}
type LoadedJob = NonNullable<Awaited<ReturnType<typeof loadJob>>>;

const seenJob = (job: LoadedJob, engineer: EngineerFit | null) =>
  createHash("sha256")
    .update(JSON.stringify([job.status, job.start, job.end, job.productId, job.pricePence, job.engineerId, job.eventId, job.source.calendarKey, job.source.entryVersion, engineer]))
    .digest("hex");

async function compare(jobId: string, readEntry: ReadEntry | undefined, now: Date) {
  const db = getDb();
  if (!db) return couldNotCheck(NO_DATABASE);
  if (!UUID.test(jobId)) return refused("That job could not be found.");

  const [job, facts] = [await loadJob(db, jobId), await loadOfficeFacts(jobId)];
  if (!facts) return refused("That job could not be found.");
  if (!job && facts.appointmentSource !== "own") return refused("Which calendar entry this booking came from was not recorded, so it cannot be checked here. Find it in the website calendar yourself, and speak to the customer before changing anything.");
  if (!job || appointmentSource({ sourceJobId: job.source.jobId, sourceCalendarKey: job.source.calendarKey }) === "own") {
    return refused("This appointment is in this office’s own calendar. Change it with the appointment controls.");
  }
  if (job.status === "cancelled") return refused("This job is already cancelled here, so there is nothing to bring into line.");

  const eventId = job.source.calendarEventId;
  if (!eventId) return refused("Which calendar entry this booking came from was not recorded, so it cannot be checked here. Find it in the website calendar yourself, and speak to the customer before changing anything.");
  if (eventId !== job.eventId) return refused("This job no longer points at the entry it was added from, so the two cannot be compared safely. A person needs to look at both.");

  const readingKey = calendarKey(websiteCalendarId());
  if (job.source.calendarKey && job.source.calendarKey !== readingKey) {
    return couldNotCheck("This office now reads a different website calendar from the one this booking came from, so the entry could not be checked.");
  }
  if (!readEntry && !isCalendarConfigured()) return couldNotCheck("This office is not connected to the website calendar, so the entry could not be checked.");

  let event: CalendarText | null;
  try {
    event = await (readEntry ?? fetchWebsiteBookingEvent)(eventId);
  } catch {
    return couldNotCheck("The website calendar could not be read just now, so the entry could not be checked. That does not mean nothing has changed. Try again.");
  }

  /* The office's ordinary rules, asked as if the appointment were its own. */
  const asOurs = { ...facts, appointmentSource: "own" as const };
  const refusal = (action: "move" | "cancel_job") => {
    const option = officeOption(action, asOurs);
    return option.allowed ? null : option.reason;
  };
  const comparison = compareWithEntry({
    job,
    agreed: { calendarKey: job.source.calendarKey, version: job.source.entryVersion, start: job.source.entryStart, end: job.source.entryEnd },
    event,
    refusals: { time: refusal("move"), cancel: refusal("cancel_job") },
  });
  const engineer =
    comparison.act === "time" && job.engineerId && event?.start && event.end
      ? await engineerFit(db, { jobId: job.id, engineerId: job.engineerId, productId: job.productId, eventId, start: event.start, end: event.end, now })
      : null;
  return { status: "compared", db, job, event, readingKey, comparison, engineer } as const;
}

export async function checkWebsiteEntry(input: { session: Session; jobId: string; readEntry?: ReadEntry; now?: Date }): Promise<CheckResult> {
  assertCan(input.session.user.role, "job:schedule");
  const found = await compare(input.jobId, input.readEntry, input.now ?? new Date());
  if (found.status !== "compared") return found;
  return { status: "checked", comparison: found.comparison, seen: seenJob(found.job, found.engineer), engineerAssigned: found.job.engineerId !== null, engineer: found.engineer };
}

export async function applyWebsiteEntry(input: {
  session: Session;
  jobId: string;
  act: string;
  /** The version of the entry the person was shown. */
  version: string;
  /** The job they were shown it against. */
  seen: string;
  readEntry?: ReadEntry;
  now?: Date;
}): Promise<ApplyResult> {
  const { session, jobId, now = new Date() } = input;
  assertCan(session.user.role, "job:schedule");

  const found = await compare(jobId, input.readEntry, now);
  if (found.status !== "compared") return found;
  const { db, job, event, comparison, engineer } = found;
  if (seenJob(job, engineer) !== input.seen) return refused(MOVED);
  if (!event || comparison.version !== input.version) return refused("The calendar entry has changed since you checked it. Nothing was changed. Check the website calendar again.");
  const { act } = comparison;
  if (act === null || act !== input.act) return refused(comparison.blocked ?? "There is nothing to apply. Check the website calendar again.");

  const asRead = and(
    eq(jobs.id, job.id),
    eq(jobs.lifecycleStatus, job.status),
    job.start ? eq(jobs.appointmentStart, job.start) : isNull(jobs.appointmentStart),
    job.end ? eq(jobs.appointmentEnd, job.end) : isNull(jobs.appointmentEnd),
    job.engineerId ? eq(jobs.assignedEngineerId, job.engineerId) : isNull(jobs.assignedEngineerId),
    eq(jobs.calendarEventId, job.source.calendarEventId!),
    isNull(jobs.cancelledAt),
    sql`${websiteBookingSources.entryVersion} is not distinct from ${job.source.entryVersion}`,
    sql`${websiteBookingSources.calendarKey} is not distinct from ${job.source.calendarKey}`,
    act === "cancel" ? not(jobOnIssuedInvoice()) : undefined,
  );
  const cancelled = act === "cancel";
  /* An ordinary office move always takes the engineer off. Here they stay only when every one of its checks passes. */
  const takenOff = act === "time" && engineer !== null && !engineer.stays;
  const about = { jobId: job.id, propertyId: job.propertyId, agentOrganisationId: job.agentOrganisationId, actor: `user:${session.user.id}` };
  const previousStart = job.start?.toISOString() ?? null;

  const writes = [
    db.select({ id: jobs.id }).from(jobs).where(eq(jobs.id, job.id)).for("update"),
    /* No matching row divides by zero, and everything below is rolled back with it. */
    db.select({ unchanged: sql<number>`1 / count(*)::int` }).from(jobs).innerJoin(websiteBookingSources, eq(websiteBookingSources.jobId, jobs.id)).where(asRead),
    ...(act === "time" && engineer?.stays ? requireEngineerStillFits(db, { engineerId: engineer.engineerId, jobId: job.id, productId: job.productId, start: event.start!, end: event.end! }) : []),
    db
      .update(websiteBookingSources)
      .set({
        calendarKey: found.readingKey,
        entryVersion: comparison.version,
        /* A cancelled entry may come back without its times. The last ones agreed are kept. */
        ...(cancelled ? {} : { entryStart: event.start, entryEnd: event.end }),
        entryCancelled: cancelled,
        checkedAt: now,
      })
      .where(eq(websiteBookingSources.jobId, job.id)),
    ...(act === "time"
      ? [
          db
            .update(jobs)
            .set({
              appointmentStart: event.start,
              appointmentEnd: event.end,
              durationMinutes: Math.round((event.end!.getTime() - event.start!.getTime()) / 60_000),
              /* Back to "nobody on it yet", so it is listed with the visits that need an engineer and not on anybody's day. */
              ...(takenOff ? { assignedEngineerId: null, lifecycleStatus: "scheduled" as const } : {}),
              updatedAt: now,
            })
            .where(eq(jobs.id, job.id)),
          /* Not "appointment.rescheduled": that kind is also the list of old entries this office deletes. */
          db.insert(activities).values({ ...about, kind: "appointment.matched_to_website", detail: { by: "office", start: event.start!.toISOString(), end: event.end!.toISOString(), previousStart,
              ...(takenOff ? { engineerUnassigned: true, previousEngineerId: engineer.engineerId, engineerReasons: engineer.reasons } : engineer ? { engineerKeptAfterChecks: engineer.engineerId } : {}) } }),
        ]
      : []),
    ...(cancelled
      ? [
          db
            .update(jobs)
            .set({
              lifecycleStatus: "cancelled",
              cancelledAt: now,
              appointmentStart: null,
              appointmentEnd: null,
              assignedEngineerId: null,
              calendarEventId: null,
              calendarSyncState: "not_required",
              deadlineExceptionAt: null,
              updatedAt: now,
            })
            .where(eq(jobs.id, job.id)),
          db.update(schedulingTokens).set({ revokedAt: now }).where(and(eq(schedulingTokens.jobId, job.id), isNull(schedulingTokens.revokedAt))),
          db.insert(activities).values({
            ...about,
            kind: "job.cancelled",
            detail: { by: "office", reason: "The booking was cancelled in the website calendar.", previousStatus: job.status, previousStart, engineerUnassigned: job.engineerId !== null, previousEngineerId: job.engineerId },
          }),
        ]
      : []),
    ...(act === "agree" ? [db.insert(activities).values({ ...about, kind: "website_booking.checked", detail: { by: "office" } })] : []),
    db.insert(auditEvents).values({
      actorUserId: session.user.id,
      actorDescription: session.user.email,
      kind: { time: "job.matched_to_website_time", cancel: "job.cancelled_from_website", agree: "job.website_entry_checked" }[act],
      subjectType: "job",
      subjectId: job.id,
      detail: { reference: job.reference, ...(act === "time" ? { previousStart, start: event.start!.toISOString() } : {}) },
    }),
  ];

  try {
    await db.batch(writes as unknown as Parameters<typeof db.batch>[0]);
  } catch (error) {
    const code = (error as { code?: string })?.code ?? (error as { cause?: { code?: string } })?.cause?.code;
    return refused(code === "22012" ? MOVED : "The change could not be saved. Nothing was changed. Check the website calendar again.");
  }

  if (cancelled) {
    try {
      /* Stands down anything still queued about the visit. It never queues anything. */
      await cancelSupersededNotifications(job.id, null);
    } catch {
      // The worker also stands down anything for a cancelled job.
    }
  }
  return { status: "applied", act, engineer };
}
