import "server-only";

import { and, asc, eq, gte, inArray, isNotNull, isNull, notInArray, or, sql } from "drizzle-orm";

import { recordAudit } from "@/lib/audit/record";
import { assertCan } from "@/lib/auth/roles";
import { organisationCondition } from "@/lib/auth/scope";
import type { AccessScope } from "@/lib/auth/scope";
import type { Session } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { activities, jobAccess, jobs, properties, tenancies } from "@/lib/db/schema";
import { OUTBOX_KINDS } from "@/lib/notifications/kinds";
import { TENANT_REQUEST_SOURCE } from "./tenant-request";
import { arrangeStep, isContactOutcome, type ArrangeStep, type ContactOutcome } from "./arrange";
import { TERMINAL_STATUSES } from "./lifecycle";

/**
 * The facts behind the "To arrange" list, and the one thing it records.
 *
 * Names a job, its address, its agency and its tenant's name and number: what
 * somebody needs to pick up the phone. **It never reads the key-safe
 * ciphertext**, so no code can appear on a list; those stay on the job page,
 * where `getJobAccess` decides who may see them.
 */

export const CONTACT_KIND = "tenant.contact_logged";

export type ArrangeRow = {
  jobId: string;
  reference: string;
  productId: string;
  organisationName: string | null;
  address: string;
  tenantName: string | null;
  tenantPhone: string | null;
  completeByDate: string | null;
  createdAt: Date;
  invitedAt: Date | null;
  lastContact: ContactOutcome | null;
  lastContactAt: Date | null;
  step: ArrangeStep;
  /** Only for a private landlord's own request: what the office may correct, and when it was last changed. */
  request: { tenant: { name: string; email: string; phone: string; seenAt: string } | null } | null;
  /** A tenant is being asked and can be sent a link by hand. */
  canMessage: boolean;
};

async function rowsFor(scope: AccessScope, jobId: string | null): Promise<ArrangeRow[] | null> {
  const db = getDb();
  if (!db) return null;

  const wanted = jobId
    ? eq(jobs.id, jobId)
    : or(
        // Not finished, with no time agreed.
        and(notInArray(jobs.lifecycleStatus, [...TERMINAL_STATUSES]), isNull(jobs.appointmentStart)),
        // Keys: a collection to confirm, or a set still out.
        and(eq(jobAccess.method, "collect_keys"), or(eq(jobAccess.collectionState, "requested"), sql`${jobAccess.keysCollectedAt} is not null`), isNull(jobAccess.keysReturnedAt)),
      );

  const invitation = (column: "state" | "at") =>
    sql<string | null>`(select ${sql.raw(column === "state" ? "oe.state::text" : "coalesce(oe.sent_at, oe.created_at)::text")}
      from outbound_email oe where oe.job_id = ${jobs.id} and oe.kind = ${OUTBOX_KINDS.invitation}
      order by oe.created_at desc limit 1)`;
  const contact = (column: "outcome" | "at") =>
    sql<string | null>`(select ${sql.raw(column === "outcome" ? "ac.detail->>'outcome'" : "ac.created_at::text")}
      from activity ac where ac.job_id = ${jobs.id} and ac.kind = ${CONTACT_KIND}
      order by ac.created_at desc limit 1)`;

  const rows = await db
    .select({
      jobId: jobs.id,
      reference: jobs.reference,
      productId: jobs.productId,
      status: jobs.lifecycleStatus,
      appointmentStart: jobs.appointmentStart,
      completeByDate: jobs.completeByDate,
      createdAt: jobs.createdAt,
      organisationName: sql<string | null>`(select o.name from agent_organisation o where o.id = ${jobs.agentOrganisationId})`,
      house: properties.houseOrName,
      street: properties.street,
      postcode: properties.postcode,
      tenancyId: jobs.tenancyId,
      tenantName: tenancies.name,
      tenantPhone: tenancies.phone,
      tenantEmail: tenancies.email,
      tenancyEndedOn: tenancies.endedOn,
      tenancyUpdatedAt: tenancies.updatedAt,
      source: jobs.source,
      method: jobAccess.method,
      collectionState: jobAccess.collectionState,
      collectedAt: jobAccess.keysCollectedAt,
      returnedAt: jobAccess.keysReturnedAt,
      invitationState: invitation("state"),
      invitationAt: invitation("at"),
      contactOutcome: contact("outcome"),
      contactAt: contact("at"),
    })
    .from(jobs)
    .leftJoin(properties, eq(properties.id, jobs.propertyId))
    .leftJoin(tenancies, eq(tenancies.id, jobs.tenancyId))
    .leftJoin(jobAccess, eq(jobAccess.jobId, jobs.id))
    .where(organisationCondition(jobs.agentOrganisationId, scope, wanted))
    .orderBy(asc(jobs.createdAt))
    .limit(500);

  const result: ArrangeRow[] = [];
  for (const r of rows) {
    const lastContact = isContactOutcome(r.contactOutcome) ? r.contactOutcome : null;
    const contactAt = r.contactAt ? new Date(r.contactAt) : null;
    const invitedAt = r.invitationState === "sent" && r.invitationAt ? new Date(r.invitationAt) : null;
    const lastTouch = Math.max(contactAt?.getTime() ?? 0, invitedAt?.getTime() ?? 0);
    const privateRequest = r.source === TENANT_REQUEST_SOURCE;
    /* Details corrected since the call that found them wrong are not still wrong. */
    const corrected = lastContact === "wrong_details" && contactAt !== null && r.tenancyUpdatedAt !== null && r.tenancyUpdatedAt > contactAt;
    const step = arrangeStep({
      lifecycleStatus: r.status,
      hasAppointment: r.appointmentStart !== null,
      accessMethod: r.method,
      collectionState: r.collectionState,
      keysCollected: r.collectedAt !== null,
      keysReturned: r.returnedAt !== null,
      hasTenancy: r.tenancyId !== null,
      tenancyEnded: r.tenancyEndedOn !== null,
      tenantEmail: Boolean(r.tenantEmail?.trim()),
      tenantPhone: Boolean(r.tenantPhone?.trim()),
      invitation: r.invitationState === "sent" || r.invitationState === "failed" || r.invitationState === "pending" ? r.invitationState : "none",
      lastContact: corrected ? null : lastContact,
      contactSinceInvitation: contactAt !== null && r.invitationAt !== null && contactAt > new Date(r.invitationAt),
      quietDays: lastTouch ? Math.floor((Date.now() - lastTouch) / 86_400_000) : undefined,
      privateRequest,
    });
    if (!step) continue;
    const askingTenant = r.method === null && r.tenancyEndedOn === null;
    result.push({
      jobId: r.jobId,
      reference: r.reference,
      productId: r.productId,
      organisationName: r.organisationName,
      address: [[r.house, r.street].filter(Boolean).join(" "), r.postcode].filter(Boolean).join(", "),
      // A tenant who has left, or who is not being asked, is nobody the office should be ringing.
      tenantName: askingTenant ? r.tenantName : null,
      tenantPhone: askingTenant ? r.tenantPhone : null,
      completeByDate: r.completeByDate,
      createdAt: r.createdAt,
      invitedAt,
      lastContact,
      lastContactAt: contactAt,
      step,
      request: privateRequest
        ? { tenant: askingTenant && r.tenancyUpdatedAt && ["draft", "tenant_outreach", "awaiting_tenant"].includes(r.status) ? { name: r.tenantName ?? "", email: r.tenantEmail ?? "", phone: r.tenantPhone ?? "", seenAt: r.tenancyUpdatedAt.toISOString() } : null }
        : null,
      canMessage: askingTenant && r.tenancyId !== null && ["tenant_outreach", "awaiting_tenant"].includes(r.status),
    });
  }
  // The office's own moves first, oldest first within each.
  return result.sort((a, b) => Number(a.step.owner === "tenant") - Number(b.step.owner === "tenant") || a.createdAt.getTime() - b.createdAt.getTime());
}

/** Every job with something left to arrange. Null when it could not be read. */
export async function listToArrange(scope: AccessScope): Promise<ArrangeRow[] | null> {
  try {
    return await rowsFor(scope, null);
  } catch {
    return null;
  }
}

export type TenantBookedRow = {
  jobId: string;
  reference: string;
  productId: string;
  organisationName: string | null;
  address: string;
  start: Date;
  /** Whether the appointment is in the diary yet. The time is held for the tenant either way. */
  diary: "synced" | "pending" | "failed" | "not_required";
};

/** Visits still to come whose time the tenant chose, soonest first. Null when they could not be read. */
export async function listTenantBooked(scope: AccessScope, now = new Date()): Promise<TenantBookedRow[] | null> {
  const db = getDb();
  if (!db) return null;
  try {
    const rows = await db
      .select({
        jobId: jobs.id,
        reference: jobs.reference,
        productId: jobs.productId,
        organisationName: sql<string | null>`(select o.name from agent_organisation o where o.id = ${jobs.agentOrganisationId})`,
        house: properties.houseOrName,
        street: properties.street,
        postcode: properties.postcode,
        start: jobs.appointmentStart,
        diary: jobs.calendarSyncState,
      })
      .from(jobs)
      .leftJoin(properties, eq(properties.id, jobs.propertyId))
      .where(organisationCondition(jobs.agentOrganisationId, scope, and(eq(jobs.schedulingMethod, "tenant_selected"), isNotNull(jobs.appointmentStart), gte(jobs.appointmentStart, now), notInArray(jobs.lifecycleStatus, [...TERMINAL_STATUSES]))))
      .orderBy(asc(jobs.appointmentStart))
      .limit(100);
    return rows.map((r) => ({
      jobId: r.jobId,
      reference: r.reference,
      productId: r.productId,
      organisationName: r.organisationName,
      address: [[r.house, r.street].filter(Boolean).join(" "), r.postcode].filter(Boolean).join(", "),
      start: r.start!,
      diary: r.diary,
    }));
  } catch {
    return null;
  }
}

/** The same answer for one job. */
export async function arrangeStepFor(scope: AccessScope, jobId: string): Promise<ArrangeRow | null> {
  try {
    return (await rowsFor(scope, jobId))?.[0] ?? null;
  } catch {
    return null;
  }
}

/** Where a tenant can still be asked for a time. */
const ASKABLE = ["draft", "tenant_outreach", "awaiting_tenant"] as const;

export type LogContactResult = { ok: true; repeated: boolean } | { ok: false; error: string };

/**
 * Records that the office tried to reach a tenant, and how it went.
 *
 * It contacts nobody. The outcome is one of a fixed few, with no free text, so
 * a phone number, a key-safe code or a remark about a tenant cannot end up in
 * the job's history. The job must still be waiting on its tenant, and the same
 * outcome pressed again within a minute is treated as one call, not two.
 */
export async function logTenantContact(input: { session: Session; jobId: string; outcome: unknown }): Promise<LogContactResult> {
  assertCan(input.session.user.role, "job:schedule");
  if (input.session.scope.kind !== "all") return { ok: false, error: "That job could not be found." };
  if (!isContactOutcome(input.outcome)) return { ok: false, error: "Choose what happened." };
  const db = getDb();
  if (!db) return { ok: false, error: "The database is not available." };

  const [job] = await db
    .select({ id: jobs.id, propertyId: jobs.propertyId, organisationId: jobs.agentOrganisationId, endedOn: tenancies.endedOn, reference: jobs.reference })
    .from(jobs)
    .leftJoin(tenancies, eq(tenancies.id, jobs.tenancyId))
    .leftJoin(jobAccess, eq(jobAccess.jobId, jobs.id))
    .where(and(sql`${jobs.id}::text = ${input.jobId}`, inArray(jobs.lifecycleStatus, [...ASKABLE]), sql`${jobs.tenancyId} is not null`, isNull(jobAccess.id)))
    .limit(1);
  if (!job || job.endedOn) return { ok: false, error: "This job is not waiting on a tenant. Reload the page to see where it is." };

  const actor = `user:${input.session.user.id}`;
  const [recent] = await db
    .select({ id: activities.id })
    .from(activities)
    .where(and(eq(activities.jobId, job.id), eq(activities.kind, CONTACT_KIND), sql`${activities.detail}->>'outcome' = ${input.outcome}`, sql`${activities.createdAt} > now() - interval '1 minute'`))
    .limit(1);
  if (recent) return { ok: true, repeated: true };

  await db.insert(activities).values({
    jobId: job.id,
    propertyId: job.propertyId,
    agentOrganisationId: job.organisationId,
    kind: CONTACT_KIND,
    actor,
    detail: { outcome: input.outcome },
  });
  await recordAudit({
    actorUserId: input.session.user.id,
    actorDescription: input.session.user.email,
    kind: CONTACT_KIND,
    subjectType: "job",
    subjectId: job.id,
    detail: { reference: job.reference, outcome: input.outcome },
  });
  return { ok: true, repeated: false };
}
