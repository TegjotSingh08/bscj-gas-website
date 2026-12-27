import "server-only";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import { recordAudit } from "@/lib/audit/record";
import { businessDate } from "@/lib/invoices/dates";
import { assertCan } from "@/lib/auth/roles";
import type { Session } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import {
  activities,
  jobAccess,
  jobs,
  outboundEmails,
  properties,
  schedulingTokens,
  tenancies,
} from "@/lib/db/schema";
import { OUTBOX_KINDS } from "@/lib/notifications/kinds";
import {
  METHOD_LABELS,
  tidy,
  validateAccess,
  type AccessInput,
  type AccessMethod,
  type CollectionState,
  type Occupancy,
  type ValidAccess,
} from "./model";
import { openSecret, sealSecret, type KeySafeSecret } from "./secret";

/**
 * Access arrangements: who may see what, and every change to one.
 *
 * **Visibility is decided here, in the query, not in the page.**
 * - *Office* (administrators): everything, including the key-safe details.
 * - *Assigned engineer*: the arrangement for jobs **currently assigned to them**,
 *   and the key-safe details only while the job is open. Reassignment removes
 *   access immediately; completion or cancellation removes the secret, the
 *   contact and the notes. What returning keys needs stays until they are back.
 * - *Agency*: its own jobs only, **never the key-safe code back** — it entered
 *   it and is told it is saved.
 * Nothing here writes a secret to an activity, an audit event, a log or an
 * email: those carry method names, state and who did it.
 */

export type AccessViewerCtx =
  | { kind: "office" }
  | { kind: "engineer"; userId: string }
  | { kind: "agency"; organisationId: string };

export type JobAccessView = {
  jobId: string;
  jobStatus: string;
  occupancy: Occupancy;
  method: AccessMethod;
  methodLabel: string;
  occupierEntryConfirmed: boolean;
  contactName: string | null;
  contactPhone: string | null;
  collectionAddress: string | null;
  keyReference: string | null;
  collectionHours: string | null;
  collectionWindowStart: Date | null;
  collectionWindowEnd: Date | null;
  collectionState: CollectionState | null;
  collectionConfirmedAt: Date | null;
  collectionNote: string | null;
  returnInstructions: string | null;
  accessHours: string | null;
  notes: string | null;
  keysCollectedAt: Date | null;
  keysReturnedAt: Date | null;
  /** A key safe is on file (true for every viewer). */
  hasSecret: boolean;
  /** Present only for the office and the currently assigned engineer on an open job. */
  secret: KeySafeSecret | null;
  /** Stored but unreadable (the deployment secret changed): enter it again. */
  secretUnreadable: boolean;
  /** The engineer's visit is over, so who to ring and how to get in were left out. */
  detailsClosed: boolean;
};

const OPEN_STATUSES = [
  "draft",
  "tenant_outreach",
  "awaiting_tenant",
  "awaiting_scheduling",
  "scheduled",
  "engineer_assigned",
  "in_progress",
  "remedial_required",
];

export async function getJobAccess(jobId: string, viewer: AccessViewerCtx): Promise<JobAccessView | null> {
  const db = getDb();
  if (!db) return null;

  const scope =
    viewer.kind === "agency"
      ? and(eq(jobs.agentOrganisationId, viewer.organisationId), eq(jobAccess.agentOrganisationId, viewer.organisationId))
      : viewer.kind === "engineer"
        ? eq(jobs.assignedEngineerId, viewer.userId)
        : undefined;

  const [row] = await db
    .select({ access: jobAccess, status: jobs.lifecycleStatus })
    .from(jobAccess)
    .innerJoin(jobs, eq(jobs.id, jobAccess.jobId))
    .where(and(eq(jobAccess.jobId, jobId), scope))
    .limit(1);
  if (!row) return null;

  const a = row.access;
  const mayOpen =
    viewer.kind === "office" || (viewer.kind === "engineer" && OPEN_STATUSES.includes(row.status));
  const secret = mayOpen && a.secretCiphertext ? openSecret(a.secretCiphertext) : null;
  // An engineer keeps what the visit needs until it is over, and what returning keys needs until they are back.
  const closed = viewer.kind === "engineer" && !mayOpen;
  const keysOut = a.keysCollectedAt !== null && a.keysReturnedAt === null;
  const forVisit = <T>(value: T) => (closed ? null : value);
  const forKeys = <T>(value: T) => (closed && !keysOut ? null : value);

  return {
    jobId,
    jobStatus: row.status,
    occupancy: a.occupancy,
    method: a.method,
    methodLabel: METHOD_LABELS[a.method],
    occupierEntryConfirmed: a.occupierEntryConfirmed,
    contactName: forKeys(a.contactName),
    contactPhone: forKeys(a.contactPhone),
    collectionAddress: forKeys(a.collectionAddress),
    keyReference: forKeys(a.keyReference),
    collectionHours: forKeys(a.collectionHours),
    collectionWindowStart: forVisit(a.collectionWindowStart),
    collectionWindowEnd: forVisit(a.collectionWindowEnd),
    collectionState: (a.collectionState as CollectionState | null) ?? null,
    collectionConfirmedAt: a.collectionConfirmedAt,
    collectionNote: forKeys(a.collectionNote),
    returnInstructions: forKeys(a.returnInstructions),
    accessHours: forVisit(a.accessHours),
    notes: forVisit(a.notes),
    keysCollectedAt: a.keysCollectedAt,
    keysReturnedAt: a.keysReturnedAt,
    hasSecret: Boolean(a.secretCiphertext),
    secret,
    secretUnreadable: mayOpen && Boolean(a.secretCiphertext) && secret === null,
    detailsClosed: closed && !keysOut,
  };
}

export type KeysHeld = {
  jobId: string;
  reference: string;
  /** Enough to tell one set from another. */
  property: string;
  keyReference: string | null;
  contactName: string | null;
  contactPhone: string | null;
  collectionAddress: string | null;
  collectionHours: string | null;
  returnInstructions: string | null;
};

/**
 * Keys this person collected and has not returned, and where they go.
 *
 * **By who collected them, not by who has the job.** A visit can be cancelled or
 * given to somebody else while its keys are in a van, and the person holding them
 * still has to take them back. Nothing else about such a job comes with it.
 */
export async function listKeysHeld(userId: string): Promise<KeysHeld[] | null> {
  const db = getDb();
  if (!db) return null;
  try {
    const rows = await db
      .select({
        jobId: jobs.id,
        reference: jobs.reference,
        house: properties.houseOrName,
        street: properties.street,
        keyReference: jobAccess.keyReference,
        contactName: jobAccess.contactName,
        contactPhone: jobAccess.contactPhone,
        collectionAddress: jobAccess.collectionAddress,
        collectionHours: jobAccess.collectionHours,
        returnInstructions: jobAccess.returnInstructions,
      })
      .from(jobAccess)
      .innerJoin(jobs, eq(jobs.id, jobAccess.jobId))
      .innerJoin(properties, eq(properties.id, jobs.propertyId))
      .where(and(eq(jobAccess.keysCollectedBy, userId), sql`${jobAccess.keysCollectedAt} is not null`, isNull(jobAccess.keysReturnedAt)))
      .orderBy(jobAccess.keysCollectedAt);
    return rows.map(({ house, street, ...row }) => ({ ...row, property: [house, street].filter(Boolean).join(" ") }));
  } catch {
    return null;
  }
}

/** The row to insert for a validated arrangement. `null` when a key safe cannot be sealed. */
export function accessRow(input: {
  jobId: string;
  organisationId: string | null;
  access: ValidAccess;
  actorUserId: string | null;
}): typeof jobAccess.$inferInsert | null {
  const { access } = input;
  let secretCiphertext: string | null = null;
  if (access.method === "key_safe") {
    if (!access.safe) return null;
    secretCiphertext = sealSecret(access.safe);
    if (!secretCiphertext) return null;
  }
  return {
    jobId: input.jobId,
    agentOrganisationId: input.organisationId,
    occupancy: access.occupancy,
    method: access.method,
    occupierEntryConfirmed: access.occupierEntryConfirmed,
    contactName: access.contactName,
    contactPhone: access.contactPhone,
    collectionAddress: access.collectionAddress,
    keyReference: access.keyReference,
    collectionHours: access.collectionHours,
    collectionWindowStart: access.collectionWindowStart,
    collectionWindowEnd: access.collectionWindowEnd,
    // A requested window is only ever a request until the office confirms it.
    collectionState: access.method === "collect_keys" ? "requested" : null,
    returnInstructions: access.returnInstructions,
    accessHours: access.accessHours,
    secretCiphertext,
    notes: access.notes,
    createdBy: input.actorUserId,
    updatedBy: input.actorUserId,
  };
}

// ---------------------------------------------------------------------------
// Occupancy
// ---------------------------------------------------------------------------

export type OccupancyResult =
  | { status: "ok"; endedTenancy: boolean; openJobsWithTenant: number }
  | { status: "tenant_on_file" }
  | { status: "not_found" }
  | { status: "invalid" }
  | { status: "failed" };

/**
 * The agency's statement about whether somebody lives in a property.
 *
 * **Declaring a property vacant does not end a tenancy by itself.** If a current
 * tenancy exists the caller must say, explicitly, that the tenant has moved out
 * (`endCurrentTenancy`), which then ends that tenancy the way "change tenant"
 * does — dated today, history kept. Open jobs are never touched: they stay with
 * the tenancy they were booked against, where the existing "tenant changed" flag
 * on the job applies, and any appointment is left exactly as it is.
 */
export async function declareOccupancy(input: {
  organisationId: string;
  propertyId: string;
  status: Occupancy;
  actorUserId: string;
  endCurrentTenancy?: boolean;
}): Promise<OccupancyResult> {
  const db = getDb();
  if (!db) return { status: "failed" };
  if (!["occupied", "vacant", "unconfirmed"].includes(input.status)) return { status: "invalid" };

  try {
    const [property] = await db
      .select({ id: properties.id, occupancy: properties.occupancyStatus })
      .from(properties)
      .where(
        and(
          eq(properties.id, input.propertyId),
          eq(properties.agentOrganisationId, input.organisationId),
          eq(properties.isActive, true),
        ),
      )
      .limit(1);
    if (!property) return { status: "not_found" };

    const [current] = await db
      .select({ id: tenancies.id })
      .from(tenancies)
      .where(and(eq(tenancies.propertyId, property.id), isNull(tenancies.endedOn)))
      .limit(1);

    if (input.status === "vacant" && current && !input.endCurrentTenancy) {
      return { status: "tenant_on_file" };
    }
    const ending = input.status === "vacant" && Boolean(current) && Boolean(input.endCurrentTenancy);
    const now = new Date();
    // The day a tenancy ends is the business's calendar day, not the server clock's.
    const today = businessDate(now);

    const writes = [
      db
        .update(properties)
        .set({
          occupancyStatus: input.status,
          occupancyConfirmedAt: input.status === "unconfirmed" ? null : now,
          occupancyConfirmedBy: input.status === "unconfirmed" ? null : input.actorUserId,
          updatedAt: now,
        })
        .where(eq(properties.id, property.id)),
      ...(ending && current
        ? [db.update(tenancies).set({ endedOn: today, updatedAt: now }).where(eq(tenancies.id, current.id))]
        : []),
      db.insert(activities).values({
        propertyId: property.id,
        agentOrganisationId: input.organisationId,
        kind: "property.occupancy_declared",
        actor: `user:${input.actorUserId}`,
        detail: { from: property.occupancy, to: input.status, endedTenancy: ending },
      }),
    ];
    await db.batch(writes as unknown as Parameters<typeof db.batch>[0]);

    const [{ n }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(jobs)
      .where(
        and(
          eq(jobs.propertyId, property.id),
          inArray(jobs.lifecycleStatus, OPEN_STATUSES as never),
          ending && current ? eq(jobs.tenancyId, current.id) : sql`false`,
        ),
      );
    return { status: "ok", endedTenancy: ending, openJobsWithTenant: n };
  } catch {
    return { status: "failed" };
  }
}

// ---------------------------------------------------------------------------
// Office: change an arrangement on an existing job, explicitly
// ---------------------------------------------------------------------------

export type UpdateAccessResult =
  | { status: "ok"; skippedTenant: boolean }
  | { status: "invalid"; errors: Record<string, string> }
  | { status: "refused"; reason: string }
  | { status: "needs_confirmation"; reason: string }
  | { status: "not_found" }
  | { status: "failed" };

/**
 * Sets or changes how BSCJ gets in for a job that already exists.
 *
 * Existing work is never rewritten quietly:
 * - Not once the visit has started or the job is finished or cancelled.
 * - An **appointment is left exactly as it is**; only the arrangement changes.
 * - A job still **waiting on its tenant** is moved to "access arranged" only
 *   when the office confirms skipping the tenant (`confirmSkipTenant`), and then
 *   the tenant's invitation is withdrawn: pending messages are cancelled and the
 *   scheduling link revoked, so nobody is invited to choose a time that BSCJ is
 *   now fixing.
 * - Changing method while keys are out (collected, not returned) is refused.
 */
export async function updateJobAccess(input: {
  session: Session;
  jobId: string;
  access: AccessInput;
  confirmSkipTenant?: boolean;
}): Promise<UpdateAccessResult> {
  assertCan(input.session.user.role, "job:schedule");
  return applyAccess({
    actor: { id: input.session.user.id, email: input.session.user.email },
    jobId: input.jobId,
    access: input.access,
    confirmSkipTenant: input.confirmSkipTenant,
    scopeOrganisationId: null,
  });
}

/**
 * The agency correcting what it submitted, for its own jobs only. The same rules
 * as the office apply (nothing once the visit has started, nothing that changes
 * the method while keys are out, an explicit confirmation to withdraw a tenant's
 * invitation); the scope is the difference. A job that is another agency's, or
 * does not exist, is "not found".
 */
export async function updateJobAccessForAgency(input: {
  organisationId: string;
  actorUserId: string;
  actorEmail: string;
  jobId: string;
  access: AccessInput;
  confirmSkipTenant?: boolean;
}): Promise<UpdateAccessResult> {
  return applyAccess({
    actor: { id: input.actorUserId, email: input.actorEmail },
    jobId: input.jobId,
    access: input.access,
    confirmSkipTenant: input.confirmSkipTenant,
    scopeOrganisationId: input.organisationId,
  });
}

const blank = (value: unknown) => typeof value !== "string" || value.trim() === "";

async function applyAccess(input: {
  actor: { id: string; email: string };
  jobId: string;
  access: AccessInput;
  confirmSkipTenant?: boolean;
  scopeOrganisationId: string | null;
}): Promise<UpdateAccessResult> {
  const db = getDb();
  if (!db) return { status: "failed" };

  try {
    const [job] = await db
      .select({
        id: jobs.id,
        status: jobs.lifecycleStatus,
        organisationId: jobs.agentOrganisationId,
        propertyId: jobs.propertyId,
      })
      .from(jobs)
      .where(
        input.scopeOrganisationId
          ? and(eq(jobs.id, input.jobId), eq(jobs.agentOrganisationId, input.scopeOrganisationId))
          : eq(jobs.id, input.jobId),
      )
      .limit(1);
    if (!job) return { status: "not_found" };

    const [existing] = await db.select().from(jobAccess).where(eq(jobAccess.jobId, job.id)).limit(1);

    /*
      Correcting a key safe without retyping it. The code is never sent back to an
      agency, so a blank location *and* code on a key-safe job that already has
      one means "keep what is stored"; the server then carries the stored
      location and code forward itself (and applies any new instructions). If the
      stored details cannot be read, nothing is carried and the normal rules ask
      for them again. Blank on only one of the two is an ordinary validation error.
    */
    let accessInput = input.access;
    if (
      accessInput.method === "key_safe" &&
      existing?.method === "key_safe" &&
      blank(accessInput.safeLocation) &&
      blank(accessInput.safeCode)
    ) {
      const stored = openSecret(existing.secretCiphertext);
      if (stored) {
        accessInput = {
          ...accessInput,
          safeLocation: stored.location,
          safeCode: stored.code,
          safeInstructions: blank(accessInput.safeInstructions) ? stored.instructions : accessInput.safeInstructions,
        };
      }
    }

    const validated = validateAccess(accessInput);
    if (!validated.ok) return { status: "invalid", errors: validated.errors };

    if (["in_progress", "remedial_required", "completed", "cancelled"].includes(job.status)) {
      return { status: "refused", reason: "The visit has started or the job is finished, so its access is not changed from here." };
    }

    if (existing && existing.keysCollectedAt && !existing.keysReturnedAt && existing.method !== validated.value.method) {
      return { status: "refused", reason: "The keys are out. Record them as returned before changing how we get in." };
    }

    const waitingOnTenant = job.status === "tenant_outreach" || job.status === "awaiting_tenant";
    const toNonTenant = true; // every access arrangement is a way in without the tenant choosing a time
    if (waitingOnTenant && toNonTenant && !input.confirmSkipTenant) {
      return {
        status: "needs_confirmation",
        reason:
          "This job is waiting for the tenant to choose a time. Setting access means BSCJ fixes the appointment instead, and the tenant's invitation is withdrawn. Confirm to continue.",
      };
    }

    const row = accessRow({
      jobId: job.id,
      organisationId: job.organisationId,
      access: validated.value,
      actorUserId: input.actor.id,
    });
    if (!row) {
      return { status: "refused", reason: "Key-safe details cannot be stored securely in this deployment, so they were not saved." };
    }

    const now = new Date();
    const { createdBy: _createdBy, jobId: _jobId, ...updatable } = row;
    void _createdBy;
    void _jobId;
    const sameMethod = existing?.method === validated.value.method;
    const same = (a: Date | null | undefined, b: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);
    const keepsConfirmation =
      sameMethod &&
      (validated.value.method !== "collect_keys" ||
        ((existing?.collectionAddress ?? null) === validated.value.collectionAddress &&
          (existing?.collectionHours ?? null) === validated.value.collectionHours &&
          same(existing?.collectionWindowStart, validated.value.collectionWindowStart) &&
          same(existing?.collectionWindowEnd, validated.value.collectionWindowEnd)));

    const writes: unknown[] = [
      db
        .insert(jobAccess)
        .values(row)
        .onConflictDoUpdate({
          target: jobAccess.jobId,
          set: {
            ...updatable,
            // The same arrangement keeps its collection state and key tracking;
            // a different one starts again (keys were not out, checked above).
            collectionState: keepsConfirmation ? existing?.collectionState ?? updatable.collectionState : updatable.collectionState,
            // A confirmation was given for the collection as it stood. Change where,
            // when or the hours and it is a new request: the office confirms again.
            ...(keepsConfirmation
              ? {}
              : { collectionConfirmedAt: null, collectionConfirmedBy: null, collectionNote: null }),
            keysCollectedAt: sameMethod ? existing?.keysCollectedAt ?? null : null,
            keysCollectedBy: sameMethod ? existing?.keysCollectedBy ?? null : null,
            keysReturnedAt: sameMethod ? existing?.keysReturnedAt ?? null : null,
            keysReturnedBy: sameMethod ? existing?.keysReturnedBy ?? null : null,
            updatedAt: now,
          },
        }),
    ];

    if (waitingOnTenant) {
      writes.push(
        db
          .update(jobs)
          .set({ lifecycleStatus: "awaiting_scheduling", schedulingMethod: "admin_selected", updatedAt: now })
          .where(and(eq(jobs.id, job.id), eq(jobs.lifecycleStatus, job.status))),
        db
          .update(schedulingTokens)
          .set({ revokedAt: now })
          .where(and(eq(schedulingTokens.jobId, job.id), isNull(schedulingTokens.usedAt), isNull(schedulingTokens.revokedAt))),
        db
          .update(outboundEmails)
          .set({ state: "cancelled", lastError: "superseded_by_access", updatedAt: now })
          .where(
            and(
              eq(outboundEmails.jobId, job.id),
              eq(outboundEmails.kind, OUTBOX_KINDS.invitation),
              eq(outboundEmails.state, "pending"),
            ),
          ),
      );
    }

    writes.push(
      db.insert(activities).values({
        jobId: job.id,
        propertyId: job.propertyId,
        agentOrganisationId: job.organisationId,
        kind: "access.updated",
        actor: `user:${input.actor.id}`,
        // Method and consequences only. Never a code, a location or an address.
        detail: {
          method: validated.value.method,
          occupancy: validated.value.occupancy,
          previousMethod: existing?.method ?? null,
          skippedTenant: waitingOnTenant,
        },
      }),
    );
    await db.batch(writes as unknown as Parameters<typeof db.batch>[0]);

    await recordAudit({
      actorUserId: input.actor.id,
      actorDescription: input.actor.email,
      kind: "job.access_updated",
      subjectType: "job",
      subjectId: job.id,
      detail: { method: validated.value.method, skippedTenant: waitingOnTenant },
    });
    return { status: "ok", skippedTenant: waitingOnTenant };
  } catch {
    return { status: "failed" };
  }
}

// ---------------------------------------------------------------------------
// Office: confirm a requested key collection
// ---------------------------------------------------------------------------

export type ConfirmCollectionResult =
  | { status: "ok" }
  | { status: "invalid"; error: string }
  | { status: "not_found" }
  | { status: "refused"; reason: string }
  | { status: "failed" };

/**
 * Turns a *requested* collection into an arrangement the office has confirmed.
 *
 * A window the agency asked for is never promised by the system: it stays
 * `requested` until a person has checked it against the diary and the holder's
 * hours. The office may confirm the window as asked or set the one that was
 * actually agreed, with a note. The collection is separate from the inspection
 * appointment, which is fixed (or not) on its own.
 */
export async function confirmCollection(input: {
  session: Session;
  jobId: string;
  windowStart?: Date | null;
  windowEnd?: Date | null;
  note?: unknown;
}): Promise<ConfirmCollectionResult> {
  assertCan(input.session.user.role, "job:schedule");
  const db = getDb();
  if (!db) return { status: "failed" };

  if ((input.windowStart && !input.windowEnd) || (!input.windowStart && input.windowEnd)) {
    return { status: "invalid", error: "Give both a start and an end, or neither." };
  }
  if (input.windowStart && input.windowEnd && input.windowEnd <= input.windowStart) {
    return { status: "invalid", error: "The window must end after it starts." };
  }

  try {
    const [row] = await db
      .select({ access: jobAccess, status: jobs.lifecycleStatus })
      .from(jobAccess)
      .innerJoin(jobs, eq(jobs.id, jobAccess.jobId))
      .where(eq(jobAccess.jobId, input.jobId))
      .limit(1);
    if (!row) return { status: "not_found" };
    if (row.access.method !== "collect_keys") return { status: "refused", reason: "This job does not involve collecting keys." };
    if (["completed", "cancelled"].includes(row.status)) return { status: "refused", reason: "The job is finished." };

    const now = new Date();
    const updated = await db
      .update(jobAccess)
      .set({
        collectionState: "confirmed",
        collectionConfirmedAt: now,
        collectionConfirmedBy: input.session.user.id,
        collectionNote: tidy(input.note, 300),
        ...(input.windowStart && input.windowEnd
          ? { collectionWindowStart: input.windowStart, collectionWindowEnd: input.windowEnd }
          : {}),
        updatedAt: now,
        updatedBy: input.session.user.id,
      })
      .where(eq(jobAccess.jobId, input.jobId))
      .returning({ id: jobAccess.id });
    if (updated.length === 0) return { status: "not_found" };

    await db.insert(activities).values({
      jobId: input.jobId,
      agentOrganisationId: row.access.agentOrganisationId,
      kind: "access.collection_confirmed",
      actor: `user:${input.session.user.id}`,
      detail: { adjustedWindow: Boolean(input.windowStart) },
    });
    return { status: "ok" };
  } catch {
    return { status: "failed" };
  }
}

// ---------------------------------------------------------------------------
// Keys collected / returned
// ---------------------------------------------------------------------------

export type KeysResult =
  | { status: "ok" }
  | { status: "refused"; reason: string }
  | { status: "not_found" }
  | { status: "failed" };

/**
 * "Keys collected" and "Keys returned": one tap each, by the office, by the
 * engineer assigned to the job, or (returned only) by whoever collected them. Order is enforced in the statement itself, so a
 * double tap or a stale screen cannot record the same event twice or return keys
 * that were never collected.
 */
export async function recordKeys(input: {
  session: Session;
  jobId: string;
  event: "collected" | "returned";
}): Promise<KeysResult> {
  const { session } = input;
  const db = getDb();
  if (!db) return { status: "failed" };

  const isAdmin = session.user.role === "admin";
  if (isAdmin) assertCan(session.user.role, "job:schedule");
  else assertCan(session.user.role, "job:work");

  try {
    const [row] = await db
      .select({ access: jobAccess, assigned: jobs.assignedEngineerId })
      .from(jobAccess)
      .innerJoin(jobs, eq(jobs.id, jobAccess.jobId))
      .where(eq(jobAccess.jobId, input.jobId))
      .limit(1);
    if (!row) return { status: "not_found" };
    // Whoever collected a set may say it is back, even if the job is no longer theirs.
    const holding = input.event === "returned" && row.access.keysCollectedBy === session.user.id;
    if (!isAdmin && row.assigned !== session.user.id && !holding) return { status: "not_found" };
    if (row.access.method !== "collect_keys") {
      return { status: "refused", reason: "This job does not involve collecting keys." };
    }

    const now = new Date();
    const guard =
      input.event === "collected"
        ? and(eq(jobAccess.jobId, input.jobId), isNull(jobAccess.keysCollectedAt))
        : and(eq(jobAccess.jobId, input.jobId), sql`${jobAccess.keysCollectedAt} is not null`, isNull(jobAccess.keysReturnedAt));

    const updated = await db
      .update(jobAccess)
      .set(
        input.event === "collected"
          ? { keysCollectedAt: now, keysCollectedBy: session.user.id, updatedAt: now }
          : { keysReturnedAt: now, keysReturnedBy: session.user.id, updatedAt: now },
      )
      .where(guard)
      .returning({ id: jobAccess.id });
    if (updated.length === 0) {
      return {
        status: "refused",
        reason: input.event === "collected" ? "The keys are already recorded as collected." : "Keys can only be returned once, after they have been collected.",
      };
    }

    await db.insert(activities).values({
      jobId: input.jobId,
      agentOrganisationId: row.access.agentOrganisationId,
      kind: input.event === "collected" ? "access.keys_collected" : "access.keys_returned",
      actor: `user:${session.user.id}`,
      detail: { by: isAdmin ? "office" : "engineer" },
    });
    return { status: "ok" };
  } catch {
    return { status: "failed" };
  }
}
