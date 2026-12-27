import "server-only";

import { and, desc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";

import { recordAudit } from "@/lib/audit/record";
import { assertCan } from "@/lib/auth/roles";
import type { Session } from "@/lib/auth/session";
import { givePlaceBack } from "@/lib/booking/day-places";
import { jobPlaceOwner } from "@/lib/booking/reservations";
import { getDb } from "@/lib/db/client";
import {
  activities,
  customers,
  jobAccess,
  jobs,
  outboundEmails,
  schedulingTokens,
  tenancies,
  websiteBookingSources,
} from "@/lib/db/schema";
import { jobOnIssuedInvoice } from "@/lib/invoices/claims";
import {
  appointmentFromKey,
  cancellationRow,
  confirmationKey,
  invitationRow,
  OUTBOX_KINDS,
  type OutboxRow,
} from "@/lib/notifications/kinds";
import { cancelSupersededNotifications } from "@/lib/notifications/outbox";
import { decideInvitationResend } from "@/lib/notifications/resend-guard";
import type { JobLifecycleStatus } from "@/lib/jobs/lifecycle";
import { appointmentSource, SOURCE_COLUMNS } from "./appointment-source";
import {
  decideCancellationNotice,
  lastTold,
  type NoticeAudience,
  type NoticeDecision,
  type Telling,
} from "./cancellation-notice";
import {
  calendarEventIdForJob,
  cleanupSupersededEvent,
  confirmTenantAppointment,
  type ConfirmResult,
} from "./confirm";
import { settleAppointment } from "./settle";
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
  /** When a person last agreed the website's calendar entry. Null when booked here, or never checked. */
  websiteCheckedAt: Date | null;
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
      ...SOURCE_COLUMNS,
      websiteCheckedAt: websiteBookingSources.checkedAt,
    })
    .from(jobs)
    .leftJoin(websiteBookingSources, eq(websiteBookingSources.jobId, jobs.id))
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
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(eq(jobs.id, jobId), jobOnIssuedInvoice()))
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
    appointmentSource: appointmentSource(job),
    websiteCheckedAt: job.websiteCheckedAt,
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
      await settleAppointment({ jobId, slotStart: input.slotStart, holdToken: input.holdToken });
    } catch {
      // `settleAppointment` does not throw; belt and braces.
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
// Telling somebody it is cancelled
// ---------------------------------------------------------------------------

export type CancellationNotice = {
  decision: NoticeDecision;
  /** The appointment the decision was made about. */
  appointmentStart: Date | null;
  /** The tenancy or customer row the email would be for. Never an address. */
  personId: string | null;
};

/** Failures after which nobody can say whether a message left. */
const UNCLEAR = ["interrupted", "timeout", "network", "malformed_response", "sms_outcome_unknown"];

/**
 * Whether the person expecting this appointment can be emailed that it is off,
 * and if not, why not and what number to ring.
 *
 * Who was told what is read from the record: messages the provider accepted,
 * and times the tenant chose themselves. Anything from before the job was given
 * to its present tenant is about somebody else and does not count.
 */
export async function loadCancellationNotice(jobId: string): Promise<CancellationNotice | null> {
  const db = getDb();
  if (!db) return null;

  const [row] = await db
    .select({
      appointmentStart: jobs.appointmentStart,
      schedulingMethod: jobs.schedulingMethod,
      source: jobs.source,
      organisationId: jobs.agentOrganisationId,
      customerId: jobs.customerId,
      customerEmail: customers.email,
      customerPhone: customers.phone,
      tenancyId: jobs.tenancyId,
      tenantEmail: tenancies.email,
      tenantPhone: tenancies.phone,
      tenantChannel: tenancies.messageChannel,
      endedOn: tenancies.endedOn,
      accessId: jobAccess.id,
    })
    .from(jobs)
    .innerJoin(customers, eq(customers.id, jobs.customerId))
    .leftJoin(tenancies, eq(tenancies.id, jobs.tenancyId))
    .leftJoin(jobAccess, eq(jobAccess.jobId, jobs.id))
    .where(eq(jobs.id, jobId))
    .limit(1);
  if (!row) return null;

  /*
    A website booking was made by the customer, for a time they picked, and was
    confirmed to them. Any tenant named on it was never written to by us.
  */
  const websiteBooking = row.source === "website_self" && !row.organisationId;
  const audience: NoticeAudience | null = websiteBooking ? "customer" : row.tenancyId ? "tenant" : null;

  let told: ReturnType<typeof lastTold> = "not_told";
  if (row.appointmentStart && audience === "customer") {
    /* Still the time they picked. One the office moved it to is not, and nothing writes to them about a move. */
    told = row.schedulingMethod === "self_booked" ? "this_time" : "not_told";
  } else if (row.appointmentStart && audience === "tenant") {
    const events = await db
      .select({ kind: activities.kind, actor: activities.actor, detail: activities.detail, at: activities.createdAt })
      .from(activities)
      .where(
        and(
          eq(activities.jobId, jobId),
          inArray(activities.kind, [
            "appointment.scheduled",
            "appointment.rescheduled",
            "appointment.cancelled",
            "job.tenant_reassigned",
          ]),
        ),
      )
      .orderBy(desc(activities.createdAt))
      .limit(50);
    const reset = events.find((e) => e.kind === "appointment.cancelled" || e.kind === "job.tenant_reassigned")?.at ?? new Date(0);

    const messages = await db
      .select({
        key: outboundEmails.idempotencyKey,
        state: outboundEmails.state,
        sentAt: outboundEmails.sentAt,
        attempts: outboundEmails.attempts,
        lastError: outboundEmails.lastError,
      })
      .from(outboundEmails)
      .where(and(eq(outboundEmails.jobId, jobId), eq(outboundEmails.kind, OUTBOX_KINDS.confirmation)));

    const tellings: Telling[] = [];
    let unsure = false;
    for (const m of messages) {
      const start = appointmentFromKey(m.key);
      if (!start) continue; // Retired with an appointment that was cancelled.
      if (m.state === "sent" && m.sentAt && m.sentAt > reset) tellings.push({ start, at: m.sentAt });
      if (
        start.getTime() === row.appointmentStart.getTime() &&
        ((m.state === "pending" && m.attempts > 0 && m.lastError === null) ||
          (m.state !== "sent" && UNCLEAR.includes(m.lastError ?? "")))
      ) {
        unsure = true;
      }
    }
    for (const e of events) {
      if (e.actor !== "tenant" || e.at <= reset) continue;
      const start = new Date(String((e.detail as { start?: unknown } | null)?.start ?? ""));
      if (!Number.isNaN(start.getTime())) tellings.push({ start, at: e.at });
    }
    const chosen = tellings.some((t) => t.start.getTime() === row.appointmentStart!.getTime());
    told = lastTold({ appointmentStart: row.appointmentStart, tellings, unsure: unsure && !chosen });
  }

  return {
    appointmentStart: row.appointmentStart,
    personId: audience === "customer" ? row.customerId : row.tenancyId,
    decision: decideCancellationNotice({
      appointmentStart: row.appointmentStart,
      now: new Date(),
      audience,
      email: audience === "customer" ? row.customerEmail : row.tenantEmail,
      phone: audience === "customer" ? row.customerPhone : row.tenantPhone,
      accessArranged: row.accessId !== null,
      movedOut: audience === "tenant" && row.endedOn !== null,
      channel: audience === "tenant" ? (row.tenantChannel ?? "email") : "email",
      told,
    }),
  };
}

/** What became of telling them, for the sentence after the cancellation. */
export type NoticeOutcome =
  | { status: "queued"; audience: NoticeAudience; phone: string | null }
  | { status: "not_asked"; audience: NoticeAudience; phone: string | null }
  | { status: "not_possible"; audience: NoticeAudience | null; phone: string | null; reason: string; asked: boolean };

function noticeOutcome(
  notice: CancellationNotice | null,
  asked: boolean,
  queued: boolean,
): NoticeOutcome | null {
  if (!notice?.appointmentStart) return null;
  const { decision } = notice;
  if (!decision.offer) return { status: "not_possible", ...decision, asked };
  const { audience, phone } = decision;
  if (queued) return { status: "queued", audience, phone };
  if (!asked) return { status: "not_asked", audience, phone };
  return { status: "not_possible", audience, phone, asked, reason: `The ${audience} on the job changed at that moment.` };
}

/** A queue row written only if this transaction is the one cancelling. */
function queueIf(row: OutboxRow, stillThere: SQL) {
  return sql`
    insert into outbound_email (job_id, kind, recipient, idempotency_key)
    select ${row.jobId}::uuid, ${row.kind}::text, ${row.recipient}::text, ${row.idempotencyKey}::text
     where ${stillThere}
    on conflict (idempotency_key) do nothing
    returning id`;
}

/**
 * Takes the appointment off the job, and queues what was asked for, together.
 *
 * One transaction. The first statement locks the job while it is still exactly
 * what the office saw; a second press, or a move racing this, waits there, then
 * finds a different job and every statement after it matches nothing. So a
 * message exists if and only if this call is the one that cancelled.
 *
 * It also **retires the confirmation of the cancelled time**: stood down if it
 * was still waiting, and its key released either way. A waiting one then names
 * no appointment and can never be sent, even if the same time is booked again,
 * and that new booking gets a confirmation of its own instead of being taken
 * for one already sent.
 */
async function cancelInOneTransaction(input: {
  jobId: string;
  status: JobLifecycleStatus;
  appointmentStart: Date | null;
  now: Date;
  set: Partial<typeof jobs.$inferInsert>;
  notice: { row: OutboxRow; audience: NoticeAudience; personId: string } | null;
  invitation: OutboxRow | null;
}): Promise<{ cancelled: boolean; noticeQueued: boolean; invitationQueued: boolean }> {
  const db = getDb()!;
  const { jobId, appointmentStart, notice, invitation, now } = input;
  const asSeen = and(
    eq(jobs.id, jobId),
    eq(jobs.lifecycleStatus, input.status),
    appointmentStart ? eq(jobs.appointmentStart, appointmentStart) : isNull(jobs.appointmentStart),
    isNull(jobs.cancelledAt),
  )!;
  const stillThere = sql`exists (select 1 from ${jobs} where ${asSeen})`;

  const statements = [
    db.select({ id: jobs.id }).from(jobs).where(asSeen).for("update"),
    ...(notice
      ? [
          db.execute(
            queueIf(
              notice.row,
              sql`exists (select 1 from ${jobs} where ${and(
                asSeen,
                notice.audience === "tenant"
                  ? eq(jobs.tenancyId, notice.personId)
                  : eq(jobs.customerId, notice.personId),
              )})`,
            ),
          ),
        ]
      : []),
    ...(invitation ? [db.execute(queueIf(invitation, stillThere))] : []),
    ...(appointmentStart
      ? [
          db
            .update(outboundEmails)
            .set({
              idempotencyKey: sql`${outboundEmails.idempotencyKey} || ${`:cancelled:${now.getTime()}`}::text`,
              state: sql`case when ${outboundEmails.state} = 'pending' then 'cancelled'::email_state else ${outboundEmails.state} end`,
              lastError: sql`case when ${outboundEmails.state} = 'pending' then 'superseded_by_appointment_change' else ${outboundEmails.lastError} end`,
              updatedAt: now,
            })
            .where(and(eq(outboundEmails.idempotencyKey, confirmationKey(jobId, appointmentStart)), stillThere)),
        ]
      : []),
    db.update(jobs).set({ ...input.set, updatedAt: now }).where(asSeen).returning({ id: jobs.id }),
  ];

  const results = (await db.batch(
    statements as unknown as Parameters<typeof db.batch>[0],
  )) as unknown as { rows?: unknown[]; length?: number }[];
  const wrote = (index: number) => (results[index]?.rows?.length ?? 0) > 0;

  return {
    cancelled: (results[results.length - 1]?.length ?? 0) > 0,
    noticeQueued: notice !== null && wrote(1),
    invitationQueued: invitation !== null && wrote(notice ? 2 : 1),
  };
}

/** The row for a notice the office asked for and the rules allow. */
function noticeFor(
  notice: CancellationNotice | null,
  input: { jobId: string; asked: boolean; appointmentStart: Date | null; now: Date; linkFollows: boolean },
) {
  if (!input.asked || !notice?.decision.offer || !notice.personId || !input.appointmentStart) return null;
  if (notice.appointmentStart?.getTime() !== input.appointmentStart.getTime()) return null;
  const { audience } = notice.decision;
  return {
    audience,
    personId: notice.personId,
    row: cancellationRow({
      jobId: input.jobId,
      audience,
      personId: notice.personId,
      linkFollows: input.linkFollows,
      appointmentStart: input.appointmentStart,
      cancelledAt: input.now,
    }),
  };
}

/**
 * Whether the job still has the appointment the office was looking at.
 *
 * The page says which one, only so that a stale page is refused. It is never
 * used as the appointment itself.
 */
function pageIsStale(expected: string | undefined, current: Date | null): boolean {
  if (expected === undefined) return false;
  return expected !== (current?.toISOString() ?? "");
}

// ---------------------------------------------------------------------------
// Cancelling
// ---------------------------------------------------------------------------

export type OfficeCancelResult =
  | {
      status: "ok";
      engineerRemoved: boolean;
      invitationQueued: boolean;
      calendar: "cleaned" | "queued" | "none";
      /** Null when there was no appointment to tell anybody about. */
      notice: NoticeOutcome | null;
    }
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
  /** Email the person who was told this time that it is cancelled, where the rules allow. */
  tellThem?: boolean;
  /** The appointment the page was showing, so a stale page is refused. */
  expectedStart?: string;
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
  if (pageIsStale(input.expectedStart, job.appointmentStart)) return { status: "conflict" };
  const notice = await loadCancellationNotice(jobId);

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

  const linkFollows =
    input.sendFreshLink === true &&
    !arranged &&
    decideInvitationResend({
      reference: facts.reference,
      tenancyId: facts.tenancyId,
      tenantEmail: facts.tenantHasEmail ? "present" : null,
      tenancyEnded: facts.tenantReplaced,
      pendingInvitations: facts.invitationPending ? 1 : 0,
    }).ok;

  const now = new Date();
  const { cancelled, noticeQueued, invitationQueued } = await cancelInOneTransaction({
    jobId,
    status: job.status as JobLifecycleStatus,
    appointmentStart: job.appointmentStart,
    now,
    set: {
      appointmentStart: null,
      appointmentEnd: null,
      lifecycleStatus: arranged ? "awaiting_scheduling" : "awaiting_tenant",
      assignedEngineerId: null,
      calendarEventId: null,
      calendarPreviousEventId: toRemove,
      calendarSyncState: "not_required",
      deadlineExceptionAt: null,
    },
    notice: noticeFor(notice, {
      jobId,
      asked: input.tellThem === true,
      appointmentStart: job.appointmentStart,
      now,
      linkFollows,
    }),
    invitation: linkFollows ? invitationRow({ jobId, issuedAt: now }) : null,
  });
  if (!cancelled) return { status: "conflict" };

  await givePlaceBack(job.appointmentStart, jobPlaceOwner(jobId));

  const engineerRemoved = job.assignedEngineerId !== null;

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
        cancellationEmailQueued: noticeQueued,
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

  return {
    status: "ok",
    engineerRemoved,
    invitationQueued,
    calendar,
    notice: noticeOutcome(notice, input.tellThem === true, noticeQueued),
  };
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
  /** As for `cancelAppointment`. */
  tellThem?: boolean;
  expectedStart?: string;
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
  if (pageIsStale(input.expectedStart, job.appointmentStart)) return { status: "conflict" };
  const notice = job.appointmentStart ? await loadCancellationNotice(jobId) : null;

  const toRemove = await planCalendarRelease({ id: jobId, ...job });
  const now = new Date();

  const { cancelled, noticeQueued } = await cancelInOneTransaction({
    jobId,
    status: job.status as JobLifecycleStatus,
    appointmentStart: job.appointmentStart,
    now,
    set: {
      lifecycleStatus: "cancelled",
      cancelledAt: now,
      appointmentStart: null,
      appointmentEnd: null,
      assignedEngineerId: null,
      calendarEventId: null,
      calendarPreviousEventId: toRemove,
      calendarSyncState: "not_required",
      deadlineExceptionAt: null,
    },
    notice: noticeFor(notice, {
      jobId,
      asked: input.tellThem === true,
      appointmentStart: job.appointmentStart,
      now,
      linkFollows: false,
    }),
    invitation: null,
  });
  if (!cancelled) return { status: "conflict" };

  if (job.appointmentStart) await givePlaceBack(job.appointmentStart, jobPlaceOwner(jobId));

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
        cancellationEmailQueued: noticeQueued,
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
    notice: noticeOutcome(notice, input.tellThem === true, noticeQueued),
  };
}

