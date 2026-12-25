import "server-only";

import { and, asc, eq, inArray, notInArray, sql } from "drizzle-orm";

import { recordAudit } from "@/lib/audit/record";
import { assertCan } from "@/lib/auth/roles";
import { canAccessAssignedJob, organisationCondition, type AccessScope } from "@/lib/auth/scope";
import type { Session } from "@/lib/auth/session";
import { bookingConfig } from "@/lib/booking/config";
import { isoDateInZone, parseIsoDate } from "@/lib/booking/time";
import { getDb } from "@/lib/db/client";
import { customers, activities, agentOrganisations, appUsers, jobs, properties, remedials } from "@/lib/db/schema";
import { furtherWorkOnJob, type JobItemBilling } from "@/lib/invoices/further-work";
import { formatPence } from "@/lib/invoices/model";
import { TERMINAL_STATUSES, assertTransition, type JobLifecycleStatus } from "./lifecycle";
import {
  MAX_ANSWERED_BY,
  MAX_FOUND,
  MAX_NOTES,
  MAX_REASON,
  OPEN_REMEDIAL_STATUSES,
  checkEstimate,
  checkOptionalText,
  checkShownPence,
  checkText,
  effectiveAuthority,
  isOpenRemedial,
  remedialState,
  type RemedialState,
  type RemedialStatus,
} from "./remedial";
import { askedAgainId } from "./remedial-again";

/**
 * Further work found on a visit: from "found", to "agreed", to "done".
 *
 * The rules are the ones in `work-actions.ts`: nothing but an id and typed text
 * comes from the browser, the capability is checked and then the row, and every
 * write is conditional on the state that was read. Three more are particular to
 * this:
 *
 * 1. **An answer belongs to the figure it was given for.** The screen sends back
 *    the estimate it was showing. If the stored one differs the answer is
 *    refused and the new figure shown, so nobody agrees to a price they did not see.
 * 2. **An answer is never rewritten.** Asking again makes a new item and leaves
 *    the old one, its figure and its reason, as they were.
 * 3. **Nothing is sent, booked or invoiced here.** An approval is only an approval.
 *    Work marked as done is offered to the job's draft invoice by `lib/invoices/further-work.ts`.
 */

export type RemedialResult = { ok: true; message: string } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JOB_NOT_FOUND = "That job could not be found.";
const NOT_FOUND = "That item could not be found.";
const MOVED = "This item changed while you were looking at it. Reload and try again.";
const NO_DATABASE = "The database is not available.";
const FAILED = "That could not be saved. Please try again.";
const JOB_CLOSED = "This job is finished, so nothing on it can be changed.";

type Db = NonNullable<ReturnType<typeof getDb>>;

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export type RemedialItem = {
  id: string;
  /** Its place on the job, in the order things were found. What logs call it. */
  number: number;
  description: string;
  notes: string | null;
  estimatedCostPence: number | null;
  authorityPence: number;
  state: RemedialState;
  answeredByName: string | null;
  answeredAt: Date | null;
  declinedReason: string | null;
  recordedByName: string | null;
  createdAt: Date;
  /** The question was put again as a later item. */
  askedAgain: boolean;
  /** Where it stands with the job's invoice. The office's own; null when it could not be read. */
  billing: JobItemBilling | null;
};

/** Every item on a job the caller already holds. Null when it could not be read, which is not the same as none. */
async function itemsOn(db: Db, jobId: string): Promise<RemedialItem[]> {
  const rows = await db
    .select({
      item: remedials,
      answeredByName: sql<string | null>`(select u.name from app_user u where u.id = ${remedials.approvedBy})`,
      recordedByName: appUsers.name,
    })
    .from(remedials)
    .leftJoin(appUsers, eq(appUsers.id, remedials.createdBy))
    .where(eq(remedials.jobId, jobId))
    .orderBy(asc(remedials.createdAt), asc(remedials.id));

  const ids = new Set(rows.map((row) => row.item.id));
  return rows.map(({ item, answeredByName, recordedByName }, index) => ({
    id: item.id,
    number: index + 1,
    description: item.description,
    notes: item.notes,
    estimatedCostPence: item.estimatedCostPence,
    authorityPence: item.authorityPence,
    state: remedialState(item),
    answeredByName,
    answeredAt: item.approvedAt,
    declinedReason: item.declinedReason,
    recordedByName,
    createdAt: item.createdAt,
    askedAgain: ids.has(askedAgainId(item.id)),
    billing: null,
  }));
}

/** The office's view: everything. */
export async function officeRemedials(scope: AccessScope, jobId: string): Promise<RemedialItem[] | null> {
  const db = getDb();
  if (!db || !UUID.test(jobId) || scope.kind !== "all") return null;
  try {
    const items = await itemsOn(db, jobId);
    const billing = items.length === 0 ? null : await furtherWorkOnJob(db, jobId).catch(() => null);
    return items.map((item) => ({ ...item, billing: billing?.get(item.id) ?? null }));
  } catch {
    return null;
  }
}

/**
 * The agency's view of its own job.
 *
 * Items the office has not asked about yet are left out, and so are ones it took
 * back without an answer: BSCJ reads what the engineer wrote before the agency
 * does, exactly as it reads a certificate before releasing it. The engineer's
 * notes are not returned at all.
 */
export type AgencyRemedial = Omit<RemedialItem, "notes" | "authorityPence" | "recordedByName" | "billing">;

/** Whether this agency is itself the one invoiced for its job. Null when it could not be read. */
export async function agencyPaysForJob(organisationId: string, jobId: string): Promise<boolean | null> {
  const db = getDb();
  if (!db || !UUID.test(jobId)) return null;
  try {
    const [row] = await db
      .select({ type: customers.type, organisationId: customers.agentOrganisationId })
      .from(jobs)
      .innerJoin(customers, eq(customers.id, jobs.billingCustomerId))
      .where(and(eq(jobs.id, jobId), eq(jobs.agentOrganisationId, organisationId)))
      .limit(1);
    return row ? row.type === "letting_agent" && row.organisationId === organisationId : null;
  } catch {
    return null;
  }
}

export async function agencyRemedials(organisationId: string, jobId: string): Promise<AgencyRemedial[] | null> {
  const db = getDb();
  if (!db || !UUID.test(jobId)) return null;
  try {
    const [job] = await db.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.id, jobId), eq(jobs.agentOrganisationId, organisationId))).limit(1);
    if (!job) return [];
    return (await itemsOn(db, jobId))
      .filter((item) => item.state !== "to_price" && item.state !== "to_ask" && !(item.state === "withdrawn" && item.answeredAt === null))
      .map(({ id, number, description, estimatedCostPence, state, answeredByName, answeredAt, declinedReason, createdAt, askedAgain }) => ({
        id, number, description, estimatedCostPence, state, answeredByName, answeredAt, declinedReason, createdAt, askedAgain,
      }));
  } catch {
    return null;
  }
}

/** Everything waiting for this agency's answer, across its jobs. */
export async function agencyAwaitingAnswer(organisationId: string) {
  const db = getDb();
  if (!db) return null;
  try {
    return await db
      .select({
        id: remedials.id,
        description: remedials.description,
        estimatedCostPence: remedials.estimatedCostPence,
        jobId: jobs.id,
        reference: jobs.reference,
        houseOrName: properties.houseOrName,
        street: properties.street,
        postcode: properties.postcode,
      })
      .from(remedials)
      .innerJoin(jobs, eq(jobs.id, remedials.jobId))
      .innerJoin(properties, eq(properties.id, jobs.propertyId))
      .where(and(eq(jobs.agentOrganisationId, organisationId), eq(remedials.status, "awaiting_approval"), notInArray(jobs.lifecycleStatus, [...TERMINAL_STATUSES])))
      .orderBy(asc(remedials.createdAt));
  } catch {
    return null;
  }
}

/**
 * The engineer's view. No amount is selected, for the reason given in
 * `engineer-queries.ts`: a figure that is never loaded cannot be shown by mistake.
 * `mayDoOnVisit` says only whether the agency allows anything at all without asking.
 */
export type EngineerRemedials = {
  items: { id: string; number: number; description: string; notes: string | null; state: RemedialState }[];
  hasOpen: boolean;
  mayDoOnVisit: boolean;
};

export async function engineerRemedials(scope: AccessScope, jobId: string): Promise<EngineerRemedials | null> {
  const db = getDb();
  if (!db || !UUID.test(jobId)) return null;
  try {
    const job = await loadJob(db, scope, jobId);
    if (!job || scope.kind === "organisation") return null;
    const rows = await db
      .select({ id: remedials.id, description: remedials.description, notes: remedials.notes, status: remedials.status, completedOnVisit: remedials.completedOnVisit, declinedReason: remedials.declinedReason })
      .from(remedials)
      .where(eq(remedials.jobId, job.id))
      .orderBy(asc(remedials.createdAt), asc(remedials.id));
    return {
      items: rows.map((row, index) => ({ id: row.id, number: index + 1, description: row.description, notes: row.notes, state: remedialState({ ...row, estimatedCostPence: null }) })),
      hasOpen: rows.some((row) => isOpenRemedial(row.status)),
      mayDoOnVisit: job.authorityPence > 0,
    };
  } catch {
    return null;
  }
}

/** An engineer's visits that cannot close yet, or can now: they drop off "today" once the day has passed. */
export async function engineerFollowUps(userId: string) {
  const db = getDb();
  if (!db) return null;
  try {
    return await db
      .select({
        id: jobs.id,
        reference: jobs.reference,
        houseOrName: properties.houseOrName,
        street: properties.street,
        postcode: properties.postcode,
        hasOpen: sql<boolean>`exists (select 1 from remedial r where r.job_id = ${jobs.id} and r.status in ('recorded', 'awaiting_approval', 'approved'))`,
      })
      .from(jobs)
      .innerJoin(properties, eq(properties.id, jobs.propertyId))
      .where(and(eq(jobs.assignedEngineerId, userId), eq(jobs.lifecycleStatus, "remedial_required")))
      .orderBy(asc(jobs.appointmentStart));
  } catch {
    return null;
  }
}

/** Whether anything on the job still needs somebody. Null when it could not be read. */
export async function hasOpenRemedial(jobId: string): Promise<boolean | null> {
  const db = getDb();
  if (!db || !UUID.test(jobId)) return null;
  try {
    const [row] = await db.select({ id: remedials.id }).from(remedials).where(and(eq(remedials.jobId, jobId), inArray(remedials.status, [...OPEN_REMEDIAL_STATUSES]))).limit(1);
    return row !== undefined;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Loading a row to act on
// ---------------------------------------------------------------------------

type LoadedJob = {
  id: string;
  reference: string;
  propertyId: string;
  agentOrganisationId: string | null;
  lifecycleStatus: JobLifecycleStatus;
  assignedEngineerId: string | null;
  authorityPence: number;
};

async function loadJob(db: Db, scope: AccessScope, jobId: string): Promise<LoadedJob | null> {
  const [row] = await db
    .select({
      id: jobs.id,
      reference: jobs.reference,
      propertyId: jobs.propertyId,
      agentOrganisationId: jobs.agentOrganisationId,
      lifecycleStatus: jobs.lifecycleStatus,
      assignedEngineerId: jobs.assignedEngineerId,
      jobAuthorityPence: jobs.remedialAuthorityPence,
      organisationAuthorityPence: agentOrganisations.remedialAuthorityPence,
    })
    .from(jobs)
    .leftJoin(agentOrganisations, eq(agentOrganisations.id, jobs.agentOrganisationId))
    .where(eq(jobs.id, jobId))
    .limit(1);
  if (!row || !canAccessAssignedJob(scope, row)) return null;
  return { ...row, lifecycleStatus: row.lifecycleStatus as JobLifecycleStatus, authorityPence: effectiveAuthority(row) };
}

type LoadedItem = {
  id: string;
  status: RemedialStatus;
  estimatedCostPence: number | null;
  state: RemedialState;
  job: { id: string; reference: string; propertyId: string; agentOrganisationId: string | null; closed: boolean };
};

/** One item, through its job, so whose it is is decided in the query. "Not yours" and "not there" are one answer. */
async function loadItem(db: Db, scope: AccessScope, remedialId: string): Promise<LoadedItem | null> {
  if (!UUID.test(remedialId) || scope.kind === "assigned") return null;
  const [row] = await db
    .select({ item: remedials, job: { id: jobs.id, reference: jobs.reference, propertyId: jobs.propertyId, agentOrganisationId: jobs.agentOrganisationId, lifecycleStatus: jobs.lifecycleStatus } })
    .from(remedials)
    .innerJoin(jobs, eq(jobs.id, remedials.jobId))
    .where(organisationCondition(jobs.agentOrganisationId, scope, eq(remedials.id, remedialId)))
    .limit(1);
  if (!row) return null;
  const { lifecycleStatus, ...job } = row.job;
  return {
    id: row.item.id,
    status: row.item.status,
    estimatedCostPence: row.item.estimatedCostPence,
    state: remedialState(row.item),
    job: { ...job, closed: (TERMINAL_STATUSES as readonly string[]).includes(lifecycleStatus) },
  };
}

/** The item exactly as it was read. On a job that is still open, except that work done on a visit is priced after it. */
function unchanged(item: LoadedItem) {
  return and(
    eq(remedials.id, item.id),
    eq(remedials.status, item.status),
    item.estimatedCostPence === null ? sql`${remedials.estimatedCostPence} is null` : eq(remedials.estimatedCostPence, item.estimatedCostPence),
    item.state === "done_on_visit" ? undefined : sql`exists (select 1 from job j where j.id = ${remedials.jobId} and j.lifecycle_status not in ('completed', 'cancelled'))`,
  );
}

// ---------------------------------------------------------------------------
// The engineer
// ---------------------------------------------------------------------------

/**
 * Writing down what was found.
 *
 * "Needs further work" moves the job to `remedial_required` in the same
 * statement: from then on it has been attended and cannot close until the item is
 * settled. The gas safety record can still be written and sent in that status.
 * "Done on this visit" is accepted only where the agency allows some work without
 * asking, keeps the authority that applied, and leaves the job where it is.
 *
 * `itemId` is made by the server for the form it renders and becomes the row's
 * id, so pressing the button twice on a bad signal records one item.
 */
export async function recordRemedial(input: { session: Session; jobId: string; itemId: unknown; description: unknown; notes?: unknown; outcome: unknown }): Promise<RemedialResult> {
  const { session, jobId } = input;
  assertCan(session.user.role, "job:work");
  const db = getDb();
  if (!db) return { ok: false, error: NO_DATABASE };
  if (!UUID.test(jobId)) return { ok: false, error: JOB_NOT_FOUND };
  if (typeof input.itemId !== "string" || !UUID.test(input.itemId)) return { ok: false, error: "Reload the page and try again." };
  const itemId = input.itemId;

  const description = checkText(input.description, MAX_FOUND, "Say what you found.");
  if (!description.ok) return description;
  const notes = checkOptionalText(input.notes, MAX_NOTES);
  if (!notes.ok) return notes;
  if (input.outcome !== "further_work" && input.outcome !== "done_on_visit") {
    return { ok: false, error: "Choose whether it needs further work or was done on this visit." };
  }
  const onVisit = input.outcome === "done_on_visit";

  const job = await loadJob(db, session.scope, jobId);
  if (!job) return { ok: false, error: JOB_NOT_FOUND };
  // An administrator on the engineer's screens acts as themselves, so only on a job allocated to them.
  if (job.assignedEngineerId !== session.user.id) return { ok: false, error: "This job is allocated to somebody else." };
  if (job.lifecycleStatus !== "in_progress" && job.lifecycleStatus !== "remedial_required") {
    return { ok: false, error: job.lifecycleStatus === "completed" ? "This job is finished. Ring the office." : "Start the job before recording what you found." };
  }
  if (onVisit && job.authorityPence <= 0) {
    return { ok: false, error: "Nothing can be done on this job without asking first. Choose “Needs further work”." };
  }

  const already = async () => {
    const [existing] = await db.select({ jobId: remedials.jobId }).from(remedials).where(eq(remedials.id, itemId)).limit(1);
    if (!existing) return null;
    return existing.jobId === job.id ? ({ ok: true, message: "Already recorded." } as const) : ({ ok: false, error: "Reload the page and try again." } as const);
  };
  const repeated = await already();
  if (repeated) return repeated;

  if (!onVisit && job.lifecycleStatus === "in_progress") assertTransition(job.lifecycleStatus, "remedial_required");

  let written: number;
  try {
    /*
      One statement, so there is never an item without the status it causes. It
      goes through the job row first: that lock is what stops the job being marked
      done at the same moment.
    */
    const result = await db.execute(sql`
      with moved as (
        update job set
          lifecycle_status = case when ${onVisit}::boolean then lifecycle_status else 'remedial_required'::job_lifecycle_status end,
          updated_at = now()
        where id = ${job.id}::uuid
          and assigned_engineer_id = ${session.user.id}::uuid
          and lifecycle_status in ('in_progress', 'remedial_required')
        returning id, property_id, agent_organisation_id
      )
      insert into remedial (id, job_id, property_id, agent_organisation_id, description, notes, status, completed_on_visit, authority_pence, created_by)
      select ${itemId}::uuid, id, property_id, agent_organisation_id, ${description.value}, ${notes.value},
             ${onVisit ? "completed" : "recorded"}::remedial_status, ${onVisit}::boolean, ${job.authorityPence}::int, ${session.user.id}::uuid
      from moved
      returning id`);
    written = (result as unknown as { rows: unknown[] }).rows.length;
  } catch {
    // Two copies of one press: the second meets the first's id, and the whole statement is undone.
    return (await already().catch(() => null)) ?? { ok: false, error: FAILED };
  }
  if (written === 0) return { ok: false, error: "This job changed while you were looking at it. Reload and try again." };

  await log(db, { session, job, remedialId: itemId, kind: "remedial.recorded", detail: { doneOnVisit: onVisit } });
  return {
    ok: true,
    message: onVisit
      ? "Recorded as done on this visit."
      : "Recorded. The office will price it and ask. You can still finish the gas safety record. If it is urgent, ring the office.",
  };
}

// ---------------------------------------------------------------------------
// The office
// ---------------------------------------------------------------------------

async function officeItem(session: Session, remedialId: string): Promise<{ db: Db; item: LoadedItem } | { ok: false; error: string }> {
  assertCan(session.user.role, "pricing:write");
  const db = getDb();
  if (!db) return { ok: false, error: NO_DATABASE };
  const item = await loadItem(db, session.scope, remedialId);
  if (!item) return { ok: false, error: NOT_FOUND };
  if (item.job.closed && item.state !== "done_on_visit") return { ok: false, error: JOB_CLOSED };
  return { db, item };
}

/** Putting a figure on it. Allowed until it is answered; work done on the visit can have its amount noted afterwards. */
export async function setRemedialEstimate(input: { session: Session; remedialId: string; pounds: unknown }): Promise<RemedialResult> {
  const found = await officeItem(input.session, input.remedialId);
  if ("ok" in found) return found;
  const { db, item } = found;
  const pence = checkEstimate(input.pounds);
  if (!pence.ok) return pence;

  if (!["to_price", "to_ask", "awaiting", "done_on_visit"].includes(item.state)) {
    return { ok: false, error: "This has already been answered, so its estimate is fixed. Ask again with a new estimate instead." };
  }
  if (item.estimatedCostPence === pence.value) return { ok: true, message: `Already ${formatPence(pence.value)}.` };

  const updated = await db.update(remedials).set({ estimatedCostPence: pence.value, updatedAt: new Date() }).where(unchanged(item)).returning({ id: remedials.id });
  if (updated.length === 0) return { ok: false, error: MOVED };

  await log(db, { session: input.session, job: item.job, remedialId: item.id, kind: "remedial.estimated", detail: { estimatePence: pence.value, previousPence: item.estimatedCostPence } });
  return {
    ok: true,
    message: item.state === "awaiting" ? `Estimate changed to ${formatPence(pence.value)}. The agency is now being asked about the new figure.` : `Saved as ${formatPence(pence.value)}.`,
  };
}

/** Putting the question to the agency, at the figure the office was looking at. */
export async function askAgency(input: { session: Session; remedialId: string; shownPence: unknown }): Promise<RemedialResult> {
  const found = await officeItem(input.session, input.remedialId);
  if ("ok" in found) return found;
  const { db, item } = found;
  if (item.job.agentOrganisationId === null) return { ok: false, error: "This is a private job, so there is no agency to ask. Ring the customer and record their answer." };
  if (item.state === "awaiting") return { ok: true, message: "The agency has already been asked." };
  if (item.state === "to_price") return { ok: false, error: "Enter an estimate first." };
  if (item.state !== "to_ask") return { ok: false, error: MOVED };
  if (checkShownPence(input.shownPence) !== item.estimatedCostPence) return { ok: false, error: `The estimate is now ${formatPence(item.estimatedCostPence!)}. Check it and ask again.` };

  const updated = await db.update(remedials).set({ status: "awaiting_approval", updatedAt: new Date() }).where(unchanged(item)).returning({ id: remedials.id });
  if (updated.length === 0) return { ok: false, error: MOVED };

  await log(db, { session: input.session, job: item.job, remedialId: item.id, kind: "remedial.asked", detail: { estimatePence: item.estimatedCostPence } });
  return { ok: true, message: "The agency can now answer in its portal. Nothing was emailed or texted. You can email them from “Tell the agency” on this page, or ring them." };
}

/**
 * A private customer's answer, taken by the office.
 *
 * There is no portal for a private customer, so somebody asks them. Who gave the
 * answer and on what day is kept with the item's own notes; who wrote it down,
 * and when, is the server's account.
 */
export async function recordCustomerAnswer(input: { session: Session; remedialId: string; decision: unknown; shownPence: unknown; reason?: unknown; answeredBy: unknown; answeredOn: unknown }): Promise<RemedialResult> {
  const found = await officeItem(input.session, input.remedialId);
  if ("ok" in found) return found;
  const { db, item } = found;
  if (item.job.agentOrganisationId !== null) return { ok: false, error: "This job belongs to an agency, so the agency answers in its own portal." };
  if (item.state === "to_price") return { ok: false, error: "Enter an estimate first." };

  const by = checkText(input.answeredBy, MAX_ANSWERED_BY, "Say who gave the answer.");
  if (!by.ok) return by;
  const on = typeof input.answeredOn === "string" ? input.answeredOn : "";
  if (!parseIsoDate(on)) return { ok: false, error: "Enter the day they answered." };
  if (on > isoDateInZone(new Date(), bookingConfig.timeZone)) return { ok: false, error: "The day they answered cannot be in the future." };

  const [year, month, day] = on.split("-");
  return answer({ ...input, db, item, from: "to_ask", appendNote: `Customer’s answer given by ${by.value} on ${day}/${month}/${year}.` });
}

/** An approved item that has been carried out. */
export async function markRemedialDone(input: { session: Session; remedialId: string }): Promise<RemedialResult> {
  return settle(input.session, input.remedialId, "done");
}

/** An item that is not going ahead, or was recorded by mistake. It stays on the job as withdrawn. */
export async function withdrawRemedial(input: { session: Session; remedialId: string }): Promise<RemedialResult> {
  return settle(input.session, input.remedialId, "withdrawn");
}

async function settle(session: Session, remedialId: string, to: "done" | "withdrawn"): Promise<RemedialResult> {
  const found = await officeItem(session, remedialId);
  if ("ok" in found) return found;
  const { db, item } = found;
  if (item.state === to) return { ok: true, message: to === "done" ? "Already marked as done." : "Already withdrawn." };
  if (to === "done" && item.state !== "approved") return { ok: false, error: "Only approved work can be marked as done." };
  if (!isOpenRemedial(item.status)) return { ok: false, error: "This is already settled." };

  const now = new Date();
  const updated = await db
    .update(remedials)
    // Withdrawn is `declined` with no reason; see `remedialState`. An earlier approval keeps its who and when.
    .set(to === "done" ? { status: "completed", completedAt: now, completedBy: session.user.id, updatedAt: now } : { status: "declined", updatedAt: now })
    .where(unchanged(item))
    .returning({ id: remedials.id });
  if (updated.length === 0) return { ok: false, error: MOVED };

  await log(db, { session, job: item.job, remedialId: item.id, kind: to === "done" ? "remedial.done" : "remedial.withdrawn", detail: { estimatePence: item.estimatedCostPence, previousStatus: item.status } });

  const stillOpen = await hasOpenRemedial(item.job.id);
  const next = stillOpen === false ? " Nothing else is open, so the engineer can now mark the job as done from their screen." : "";
  return { ok: true, message: `${to === "done" ? "Marked as done." : "Withdrawn."}${next}` };
}

/**
 * Asking again after an answer, at a new figure.
 *
 * A new item is asked and the answered one is left as it is, with its figure and
 * reason. An approval at the old figure is withdrawn in the same statement, so
 * there are never two live answers to one question.
 */
export async function askAgain(input: { session: Session; remedialId: string; pounds: unknown }): Promise<RemedialResult> {
  const found = await officeItem(input.session, input.remedialId);
  if ("ok" in found) return found;
  const { db, item } = found;
  const pence = checkEstimate(input.pounds);
  if (!pence.ok) return pence;
  const newId = askedAgainId(item.id);
  const repeated = async () => (await db.select({ id: remedials.id }).from(remedials).where(eq(remedials.id, newId)).limit(1)).length > 0;
  const ALREADY = { ok: false, error: "This has already been asked again as a later item." } as const;
  if (await repeated()) return ALREADY;
  if (item.state !== "approved" && item.state !== "declined") return { ok: false, error: "Only an answered item can be asked again." };
  if (item.state === "approved" && pence.value === item.estimatedCostPence) return { ok: false, error: `This is already approved at ${formatPence(pence.value)}.` };

  const isAgency = item.job.agentOrganisationId !== null;
  let written: number;
  try {
    const result = await db.execute(sql`
      with held as (
        update job set updated_at = now()
        where id = ${item.job.id}::uuid and lifecycle_status not in ('completed', 'cancelled')
        returning id
      ), old as (
        update remedial r set status = 'declined', updated_at = now()
        from held
        where r.id = ${item.id}::uuid and r.job_id = held.id and r.status = ${item.status}::remedial_status
        returning r.job_id, r.property_id, r.agent_organisation_id, r.description, r.notes, r.authority_pence, r.created_by
      )
      insert into remedial (id, job_id, property_id, agent_organisation_id, description, notes, estimated_cost_pence, status, authority_pence, created_by)
      select ${newId}::uuid, job_id, property_id, agent_organisation_id, description,
             -- A customer's earlier answer is noted on the old item and must not follow the new question.
             case when ${isAgency}::boolean then notes end, ${pence.value}::int,
             ${isAgency ? "awaiting_approval" : "recorded"}::remedial_status, authority_pence, created_by
      from old
      returning id`);
    written = (result as unknown as { rows: unknown[] }).rows.length;
  } catch {
    return (await repeated().catch(() => false)) ? ALREADY : { ok: false, error: FAILED };
  }
  if (written === 0) return { ok: false, error: MOVED };

  await log(db, { session: input.session, job: item.job, remedialId: newId, kind: "remedial.asked_again", detail: { estimatePence: pence.value, previousPence: item.estimatedCostPence, previousAnswer: item.state, replaces: item.id } });
  return { ok: true, message: isAgency ? "Asked again. The earlier answer is kept. Ring the agency if it is urgent." : "Added again at the new estimate. Ring the customer and record their answer." };
}

// ---------------------------------------------------------------------------
// The agency
// ---------------------------------------------------------------------------

/**
 * The agency's own answer.
 *
 * Agreeing to work is commissioning it, so it takes the capability that lets
 * someone request a job (`job:create`), which both agency roles hold. BSCJ's
 * administrators hold it too, so the scope is checked as well: the office cannot
 * answer its own question on an agency's behalf.
 */
export async function answerAsAgency(input: { session: Session; remedialId: string; decision: unknown; shownPence: unknown; reason?: unknown }): Promise<RemedialResult> {
  const { session } = input;
  assertCan(session.user.role, "job:create");
  if (session.scope.kind !== "organisation") return { ok: false, error: NOT_FOUND };
  const db = getDb();
  if (!db) return { ok: false, error: NO_DATABASE };
  const item = await loadItem(db, session.scope, input.remedialId);
  // Not asked yet is not there yet, as far as the agency is concerned.
  if (!item || item.status === "recorded") return { ok: false, error: NOT_FOUND };
  return answer({ ...input, db, item, from: "awaiting", appendNote: null });
}

async function answer(input: {
  db: Db;
  session: Session;
  item: LoadedItem;
  from: "awaiting" | "to_ask";
  decision: unknown;
  shownPence: unknown;
  reason?: unknown;
  appendNote: string | null;
}): Promise<RemedialResult> {
  const { db, session, item, decision } = input;
  if (decision !== "approved" && decision !== "declined") return { ok: false, error: "Choose approve or decline." };
  if (item.job.closed) return { ok: false, error: "This job is finished, so this can no longer be answered." };
  if (item.state !== input.from) {
    if (item.state === decision) return { ok: true, message: `Already recorded as ${decision}.` };
    const settled: Partial<Record<RemedialState, string>> = { approved: "This has already been approved.", declined: "This has already been declined.", withdrawn: "BSCJ has withdrawn this, so it no longer needs an answer." };
    return { ok: false, error: settled[item.state] ?? "This no longer needs an answer." };
  }

  const shown = checkShownPence(input.shownPence);
  if (item.estimatedCostPence === null || shown !== item.estimatedCostPence) {
    return { ok: false, error: item.estimatedCostPence === null ? MOVED : `The estimate has changed to ${formatPence(item.estimatedCostPence)}. Nothing was recorded. Check the new figure and answer again.` };
  }

  let reason: string | null = null;
  if (decision === "declined") {
    const checked = checkText(input.reason, MAX_REASON, "Give a reason for declining.");
    if (!checked.ok) return checked;
    reason = checked.value;
  }

  const now = new Date();
  const updated = await db
    .update(remedials)
    .set({
      status: decision,
      // The answer's who and when, whichever way it went.
      approvedBy: session.user.id,
      approvedAt: now,
      declinedReason: reason,
      ...(input.appendNote ? { notes: sql`concat_ws(E'\n', ${remedials.notes}, ${input.appendNote}::text)` } : {}),
      updatedAt: now,
    })
    .where(unchanged(item))
    .returning({ id: remedials.id });
  if (updated.length === 0) return { ok: false, error: MOVED };

  await log(db, { session, job: item.job, remedialId: item.id, kind: decision === "approved" ? "remedial.approved" : "remedial.declined", detail: { estimatePence: item.estimatedCostPence, answeredFor: input.appendNote ? "customer" : "agency" } });
  return { ok: true, message: decision === "approved" ? `Approved at ${formatPence(item.estimatedCostPence)}.` : "Declined." };
}

// ---------------------------------------------------------------------------

/**
 * The timeline and the security log. Which item and what was decided, never the
 * description, a note, a reason or a name. Never fatal: the change is already saved.
 */
async function log(
  db: Db,
  input: { session: Session; job: { id: string; reference: string; propertyId: string; agentOrganisationId: string | null }; remedialId: string; kind: string; detail: Record<string, unknown> },
): Promise<void> {
  const { session, job, remedialId, kind } = input;
  let item: number | null = null;
  try {
    const ids = await db.select({ id: remedials.id }).from(remedials).where(eq(remedials.jobId, job.id)).orderBy(asc(remedials.createdAt), asc(remedials.id));
    item = ids.findIndex((row) => row.id === remedialId) + 1 || null;
    await db.insert(activities).values({ jobId: job.id, propertyId: job.propertyId, agentOrganisationId: job.agentOrganisationId, kind, actor: `user:${session.user.id}`, detail: { remedialId, item, ...input.detail } });
  } catch {
    // A gap in the timeline is a smaller problem than a refused change.
  }
  await recordAudit({ actorUserId: session.user.id, actorDescription: session.user.email, kind, subjectType: "remedial", subjectId: remedialId, detail: { reference: job.reference, item, ...input.detail } });
}
