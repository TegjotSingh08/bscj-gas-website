import "server-only";

import { and, eq, inArray, isNull } from "drizzle-orm";

import { recordAudit } from "@/lib/audit/record";
import { assertCan } from "@/lib/auth/roles";
import type { Session } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import {
  activities,
  invoices,
  jobAccess,
  jobs,
  outboundEmails,
  schedulingTokens,
  tenancies,
} from "@/lib/db/schema";
import { OUTBOX_KINDS, invitationRow } from "@/lib/notifications/kinds";
import { cancelSupersededNotifications } from "@/lib/notifications/outbox";
import { decideInvitationResend } from "@/lib/notifications/resend-guard";
import type { JobLifecycleStatus } from "@/lib/jobs/lifecycle";
import {
  calendarEventIdForJob,
  cleanupSupersededEvent,
  confirmTenantAppointment,
  reconcileJobCalendar,
  type ConfirmResult,
} from "./confirm";
import {
  officeOption,
  type OfficeAction,
  type OfficeJobFacts,
} from "./office-effects";

/**
 * The office-assisted appointment controls.
 *
 * **Nothing here is a second scheduler.** Booking and moving go through
 * `confirmTenantAppointment` — the same availability, 30-minute hold, daily
 * cap, deadline, day lock, guarded write, calendar intent and notification
 * rules a tenant's own booking uses — with `office` set. Cancelling uses the
 * same durable-intent shape: the appointment is changed in Postgres first and
 * the calendar is brought into line afterwards by the existing cleanup, with a
 * failure left on the existing reconciliation queue rather than lost.
 *
 * Every function starts with the capability (`job:schedule`, BSCJ's) and then
 * re-derives everything from the row. Nothing about status, price, ownership
 * or identity comes from the caller, and the same pure rules the screen
 * previews with (`office-effects.ts`) decide what is refused.
 */

export type OfficeFacts = OfficeJobFacts & {
  reference: string;
  propertyId: string;
  agentOrganisationId: string | null;
  tenancyId: string | null;
};

/** What the page needs to preview and offer the four acts. */
export async function loadOfficeFacts(jobId: string): Promise<OfficeFacts | null> {
  const db = getDb();
  if (!db) return null;

  const [job] = await db
    .select({
      id: jobs.id,
      reference: jobs.reference,
      propertyId: jobs.propertyId,
      agentOrganisationId: jobs.agentOrganisationId,
      lifecycleStatus: jobs.lifecycleStatus,
      appointmentStart: jobs.appointmentStart,
      assignedEngineerId: jobs.assignedEngineerId,
      tenancyId: jobs.tenancyId,
    })
    .from(jobs)
    .where(eq(jobs.id, jobId))
    .limit(1);
  if (!job) return null;

  const [tenancy] = job.tenancyId
    ? await db
        .select({ email: tenancies.email, endedOn: tenancies.endedOn })
        .from(tenancies)
        .where(eq(tenancies.id, job.tenancyId))
        .limit(1)
    : [];

  const [live] = await db
    .select({ id: invoices.id })
    .from(invoices)
    .where(
      and(
        eq(invoices.primaryJobId, jobId),
        inArray(invoices.status, ["issued", "sent", "paid"]),
      ),
    )
    .limit(1);

  const [pending] = await db
    .select({ id: outboundEmails.id })
    .from(outboundEmails)
    .where(
      and(
        eq(outboundEmails.jobId, jobId),
        eq(outboundEmails.kind, OUTBOX_KINDS.invitation),
        eq(outboundEmails.state, "pending"),
      ),
    )
    .limit(1);

  const [arranged] = await db
    .select({ id: jobAccess.id })
    .from(jobAccess)
    .where(eq(jobAccess.jobId, jobId))
    .limit(1);

  return {
    reference: job.reference,
    propertyId: job.propertyId,
    agentOrganisationId: job.agentOrganisationId,
    tenancyId: job.tenancyId,
    accessArranged: Boolean(arranged),
    lifecycleStatus: job.lifecycleStatus as JobLifecycleStatus,
    hasAppointment: job.appointmentStart !== null,
    engineerAssigned: job.assignedEngineerId !== null,
    hasTenant: Boolean(tenancy),
    tenantHasEmail: Boolean((tenancy?.email ?? "").trim()),
    tenantReplaced: Boolean(tenancy?.endedOn),
    liveInvoice: Boolean(live),
    invitationPending: Boolean(pending),
  };
}

// ---------------------------------------------------------------------------
// Booking and moving
// ---------------------------------------------------------------------------

export type OfficeScheduleResult =
  | ConfirmResult
  /** Refused by the rules before anything was attempted. */
  | { status: "refused"; reason: string };

export async function officeSchedule(input: {
  session: Session;
  jobId: string;
  slotStart: string;
  holdToken: string;
  acknowledgedLateBooking?: boolean;
}): Promise<OfficeScheduleResult> {
  const { session, jobId } = input;
  assertCan(session.user.role, "job:schedule");

  const facts = await loadOfficeFacts(jobId);
  if (!facts) return { status: "not_found" };

  const action: OfficeAction = facts.hasAppointment ? "move" : "book";
  const option = officeOption(action, facts);
  if (!option.allowed) return { status: "refused", reason: option.reason };

  const result = await confirmTenantAppointment({
    jobId,
    slotStart: input.slotStart,
    holdToken: input.holdToken,
    acknowledgedLateBooking: input.acknowledgedLateBooking === true,
    office: { userId: session.user.id },
  });

  if (result.status === "confirmed" || result.status === "already") {
    /*
      After the commit, and never able to fail it: write the new event, then
      remove the one it replaced. A failure leaves `calendar_sync_state` and the
      superseded id on the row for the reconciliation sweep.
    */
    try {
      await reconcileJobCalendar(jobId);
    } catch {
      // `reconcileJobCalendar` does not throw; belt and braces.
    }

    if (result.status === "confirmed") {
      await recordAudit({
        actorUserId: session.user.id,
        actorDescription: session.user.email,
        kind: result.mode === "reschedule" ? "job.appointment_moved" : "job.appointment_booked",
        subjectType: "job",
        subjectId: jobId,
        detail: { reference: facts.reference, by: "office" },
      });
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// Cancelling
// ---------------------------------------------------------------------------

export type OfficeCancelResult =
  | { status: "ok"; engineerRemoved: boolean; invitationQueued: boolean; calendar: "cleaned" | "queued" | "none" }
  | { status: "refused"; reason: string }
  | { status: "conflict" }
  | { status: "not_found" };

const REASON_MIN = 3;
const REASON_MAX = 500;

function tidyReason(value: unknown): string | null {
  const text = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  return text.length >= REASON_MIN && text.length <= REASON_MAX ? text : null;
}

/**
 * Which calendar event id goes onto the cleanup column when an appointment is
 * taken away, and what happens to an older one already waiting there.
 *
 * - The live event if the job recorded one; otherwise the id the sync *would*
 *   have used for this appointment. A calendar write that timed out may have
 *   created an event the row never learned of, and deleting an id Google has
 *   never heard of is harmless ("absent").
 * - The column holds one id. An older id already waiting is deleted now; if
 *   that cannot be done it is written to the timeline as outstanding rather
 *   than overwritten silently (the same rule a second reschedule follows).
 */
async function planCalendarRelease(job: {
  id: string;
  propertyId: string;
  agentOrganisationId: string | null;
  appointmentStart: Date | null;
  calendarEventId: string | null;
  calendarPreviousEventId: string | null;
}): Promise<string | null> {
  const derived = job.appointmentStart
    ? calendarEventIdForJob(job.id, job.appointmentStart.toISOString())
    : null;
  const current = job.calendarEventId ?? derived;
  const carried = job.calendarPreviousEventId;

  if (!current) return carried;
  if (carried && carried !== current) {
    let cleared = false;
    try {
      const { deleteEvent } = await import("@/lib/google/calendar");
      await deleteEvent(carried);
      cleared = true;
    } catch {
      cleared = false;
    }
    if (!cleared) {
      try {
        await getDb()?.insert(activities).values({
          jobId: job.id,
          propertyId: job.propertyId,
          agentOrganisationId: job.agentOrganisationId,
          kind: "calendar.cleanup_outstanding",
          actor: "system",
          detail: { eventId: carried, reason: "superseded_again" },
        });
      } catch {
        // Commentary only; the id is also reachable from the timeline sweep.
      }
    }
  }
  return current;
}

/** The event this job has in the calendar, moved onto the cleanup column. */
async function releaseCalendarEntry(
  jobId: string,
  toRemove: string | null,
): Promise<"cleaned" | "queued" | "none"> {
  if (!toRemove) return "none";
  try {
    const outcome = await cleanupSupersededEvent(jobId);
    return outcome === "cleaned" || outcome === "nothing_to_do" ? "cleaned" : "queued";
  } catch {
    return "queued";
  }
}

/**
 * Takes the appointment away and leaves the job open, waiting for a time.
 *
 * **This is not cancelling the job.** The job returns to `awaiting_tenant`, so
 * a tenant (with a fresh link or the reference) or the office can book again.
 */
export async function cancelAppointment(input: {
  session: Session;
  jobId: string;
  reason: unknown;
  /** Also queue a fresh booking link for the tenant, where one can go. */
  sendFreshLink?: boolean;
}): Promise<OfficeCancelResult> {
  const { session, jobId } = input;
  assertCan(session.user.role, "job:schedule");

  const db = getDb();
  if (!db) return { status: "not_found" };

  const reason = tidyReason(input.reason);
  if (!reason) {
    return { status: "refused", reason: "Say why, in a few words — it stays on the job's record." };
  }

  const facts = await loadOfficeFacts(jobId);
  if (!facts) return { status: "not_found" };
  const option = officeOption("cancel_appointment", facts);
  if (!option.allowed) return { status: "refused", reason: option.reason };

  const [job] = await db
    .select({
      status: jobs.lifecycleStatus,
      appointmentStart: jobs.appointmentStart,
      assignedEngineerId: jobs.assignedEngineerId,
      calendarEventId: jobs.calendarEventId,
      calendarPreviousEventId: jobs.calendarPreviousEventId,
      propertyId: jobs.propertyId,
      agentOrganisationId: jobs.agentOrganisationId,
    })
    .from(jobs)
    .where(eq(jobs.id, jobId))
    .limit(1);
  if (!job || !job.appointmentStart) return { status: "conflict" };

  /*
    The event this job holds becomes "superseded" with nothing to replace it,
    in the *same* statement that removes the appointment — so the fact that
    there is an obsolete event and the fact that it is obsolete become true
    together, and a process that dies after this line leaves work the existing
    reconciliation sweep can find, not a phantom entry in the engineer's diary.
    An older id already waiting is deleted first, or recorded, exactly as a
    second reschedule does.
  */
  const toRemove = await planCalendarRelease({ id: jobId, ...job });

  /*
    A job whose access was arranged without the tenant goes back to "access
    arranged, awaiting scheduling", not to "with the tenant": there is no tenant
    to wait for, and no invitation to send.
  */
  const [arranged] = await db
    .select({ id: jobAccess.id })
    .from(jobAccess)
    .where(eq(jobAccess.jobId, jobId))
    .limit(1);

  const updated = await db
    .update(jobs)
    .set({
      appointmentStart: null,
      appointmentEnd: null,
      lifecycleStatus: arranged ? "awaiting_scheduling" : "awaiting_tenant",
      assignedEngineerId: null,
      calendarEventId: null,
      calendarPreviousEventId: toRemove,
      calendarSyncState: "not_required",
      deadlineExceptionAt: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(jobs.id, jobId),
        eq(jobs.lifecycleStatus, job.status),
        eq(jobs.appointmentStart, job.appointmentStart),
      ),
    )
    .returning({ id: jobs.id });
  if (updated.length === 0) return { status: "conflict" };

  const engineerRemoved = job.assignedEngineerId !== null;

  let invitationQueued = false;
  if (input.sendFreshLink && !arranged) {
    const allowed = decideInvitationResend({
      reference: facts.reference,
      tenancyId: facts.tenancyId,
      tenantEmail: facts.tenantHasEmail ? "present" : null,
      tenancyEnded: facts.tenantReplaced,
      pendingInvitations: facts.invitationPending ? 1 : 0,
    });
    if (allowed.ok) {
      try {
        await db.insert(outboundEmails).values(invitationRow({ jobId, issuedAt: new Date() })).onConflictDoNothing();
        invitationQueued = true;
      } catch {
        invitationQueued = false;
      }
    }
  }

  try {
    await db.insert(activities).values({
      jobId,
      propertyId: job.propertyId,
      agentOrganisationId: job.agentOrganisationId,
      kind: "appointment.cancelled",
      actor: `user:${session.user.id}`,
      detail: {
        by: "office",
        reason,
        previousStart: job.appointmentStart.toISOString(),
        engineerUnassigned: engineerRemoved,
        previousEngineerId: job.assignedEngineerId,
        freshLinkQueued: invitationQueued,
      },
    });
  } catch {
    // The row above is the record; a missing timeline entry is smaller.
  }

  try {
    await cancelSupersededNotifications(jobId, null);
  } catch {
    // The outbox recognises a stale row from its key regardless.
  }

  const calendar = await releaseCalendarEntry(jobId, toRemove);

  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind: "job.appointment_cancelled",
    subjectType: "job",
    subjectId: jobId,
    detail: { reference: facts.reference },
  });

  return { status: "ok", engineerRemoved, invitationQueued, calendar };
}

/**
 * Ends the whole job. Terminal — a new job would have to be booked.
 *
 * Refused for work that has started or has a live invoice; the invoice has to
 * be voided first, which keeps its number and the reason.
 */
export async function cancelJob(input: {
  session: Session;
  jobId: string;
  reason: unknown;
}): Promise<OfficeCancelResult> {
  const { session, jobId } = input;
  assertCan(session.user.role, "job:schedule");

  const db = getDb();
  if (!db) return { status: "not_found" };

  const reason = tidyReason(input.reason);
  if (!reason) {
    return { status: "refused", reason: "Say why, in a few words — it stays on the job's record." };
  }

  const facts = await loadOfficeFacts(jobId);
  if (!facts) return { status: "not_found" };
  const option = officeOption("cancel_job", facts);
  if (!option.allowed) return { status: "refused", reason: option.reason };

  const [job] = await db
    .select({
      status: jobs.lifecycleStatus,
      appointmentStart: jobs.appointmentStart,
      assignedEngineerId: jobs.assignedEngineerId,
      calendarEventId: jobs.calendarEventId,
      calendarPreviousEventId: jobs.calendarPreviousEventId,
      propertyId: jobs.propertyId,
      agentOrganisationId: jobs.agentOrganisationId,
    })
    .from(jobs)
    .where(eq(jobs.id, jobId))
    .limit(1);
  if (!job) return { status: "not_found" };

  const toRemove = await planCalendarRelease({ id: jobId, ...job });
  const now = new Date();

  const updated = await db
    .update(jobs)
    .set({
      lifecycleStatus: "cancelled",
      cancelledAt: now,
      appointmentStart: null,
      appointmentEnd: null,
      assignedEngineerId: null,
      calendarEventId: null,
      calendarPreviousEventId: toRemove,
      calendarSyncState: "not_required",
      deadlineExceptionAt: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(jobs.id, jobId),
        eq(jobs.lifecycleStatus, job.status),
        job.appointmentStart
          ? eq(jobs.appointmentStart, job.appointmentStart)
          : isNull(jobs.appointmentStart),
        isNull(jobs.cancelledAt),
      ),
    )
    .returning({ id: jobs.id });
  if (updated.length === 0) return { status: "conflict" };

  /* Tenant links stop working: the job is not theirs to book any more. */
  try {
    await db
      .update(schedulingTokens)
      .set({ revokedAt: now })
      .where(and(eq(schedulingTokens.jobId, jobId), isNull(schedulingTokens.revokedAt)));
  } catch {
    // The tenant door also refuses on status, so a missed revoke is not a way in.
  }

  try {
    await db.insert(activities).values({
      jobId,
      propertyId: job.propertyId,
      agentOrganisationId: job.agentOrganisationId,
      kind: "job.cancelled",
      actor: `user:${session.user.id}`,
      detail: {
        by: "office",
        reason,
        previousStatus: job.status,
        previousStart: job.appointmentStart?.toISOString() ?? null,
        engineerUnassigned: job.assignedEngineerId !== null,
        previousEngineerId: job.assignedEngineerId,
      },
    });
  } catch {
    // As above.
  }

  try {
    await cancelSupersededNotifications(jobId, null);
  } catch {
    // The worker also stands down anything for a cancelled job (`job_cancelled`).
  }

  const calendar = await releaseCalendarEntry(jobId, toRemove);

  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind: "job.cancelled",
    subjectType: "job",
    subjectId: jobId,
    detail: { reference: facts.reference },
  });

  return {
    status: "ok",
    engineerRemoved: job.assignedEngineerId !== null,
    invitationQueued: false,
    calendar,
  };
}

