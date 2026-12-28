import "server-only";

import { and, asc, desc, eq, gte, inArray, isNotNull, lt, notInArray, or, sql, type AnyColumn } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import {
  agentOrganisations,
  appUsers,
  customers,
  jobs,
  properties,
  tenancies,
} from "@/lib/db/schema";
import { assignmentCondition, type AccessScope } from "@/lib/auth/scope";
import { bookingConfig } from "@/lib/booking/config";
import { dayBoundsInZone } from "@/lib/booking/time";
import { contactNeeded, recordNamesNeeded, visitOpen } from "./engineer-visibility";
import { TERMINAL_STATUSES, type JobLifecycleStatus } from "./lifecycle";

/**
 * The engineer's own work.
 *
 * **Every read here goes through `assignmentCondition`**, the mirror of the
 * organisation helper the admin queries use, and for the same reason: a
 * handler that built its own `WHERE` is how an engineer ends up holding
 * somebody else's day. Assignment is the entire permission — an engineer who
 * is not on a job has no more access to it than a stranger.
 *
 * **No money is selected anywhere in this file.** Not the total, not the
 * snapshot, not the appliance count that implies it. The engineer role has
 * neither `pricing:read` nor `invoice:read`, and a restricted interface that
 * happens to carry an agency's negotiated rate is not restricted. Leaving the
 * columns out of the query is stronger than leaving them out of the markup: a
 * value that is never loaded cannot be leaked by a later change to what the
 * page renders.
 *
 * **Contact and entry details last only as long as the work does.** The rules are in
 * `engineer-visibility.ts`. They are applied in the query, so what a finished job no
 * longer needs is not loaded. Nothing is deleted: the office still has it.
 *
 * **A lead engineer's lists pass a wider scope and `"always"`** (see `engineers/lead.ts`):
 * every job, with its names and phone numbers. Access notes still go when the visit ends.
 */

/** Whether names and phone numbers close with the work, or stay for a lead engineer. */
export type ContactRule = "while_needed" | "always";

const whileContactNeeded = (column: AnyColumn) => sql<string | null>`case when ${contactNeeded} then ${column} end`;
const whileOnRecord = (column: AnyColumn) => sql<string | null>`case when ${recordNamesNeeded} then ${column} end`;

/** Anything that is not a UUID is not a job id; Postgres would throw on it. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type EngineerJobRow = {
  id: string;
  reference: string;
  productId: string;
  lifecycleStatus: JobLifecycleStatus;
  appointmentStart: Date | null;
  appointmentEnd: Date | null;
  durationMinutes: number | null;
  houseOrName: string | null;
  street: string | null;
  town: string | null;
  postcode: string;
  accessNotes: string | null;
  tenantName: string | null;
  tenantPhone: string | null;
  /** Set when the tenant this job was raised for has since moved out. */
  tenantEndedOn: string | null;
  customerName: string | null;
  customerPhone: string | null;
  /** Nothing is left to do that needs them, so names, numbers and access notes were not read. */
  detailsClosed: boolean;
  assignedEngineerId: string | null;
  /** Whose visit it is. Null when nobody has been given it. */
  assignedTo: string | null;
  workStartedAt: Date | null;
  completedAt: Date | null;
};

// Somebody who has moved out is not rung about this job, whatever is left to do.
const currentTenantPhone = sql<string | null>`case when ${contactNeeded} and ${tenancies.endedOn} is null then ${tenancies.phone} end`;

const ROW = {
  id: jobs.id,
  reference: jobs.reference,
  productId: jobs.productId,
  lifecycleStatus: jobs.lifecycleStatus,
  appointmentStart: jobs.appointmentStart,
  appointmentEnd: jobs.appointmentEnd,
  durationMinutes: jobs.durationMinutes,
  houseOrName: properties.houseOrName,
  street: properties.street,
  town: properties.town,
  postcode: properties.postcode,
  accessNotes: sql<string | null>`case when ${visitOpen} then ${properties.accessNotes} end`,
  tenantName: whileContactNeeded(tenancies.name),
  tenantPhone: currentTenantPhone,
  tenantEndedOn: tenancies.endedOn,
  customerName: whileContactNeeded(customers.name),
  customerPhone: whileContactNeeded(customers.phone),
  detailsClosed: sql<boolean>`not ${contactNeeded}`,
  assignedEngineerId: jobs.assignedEngineerId,
  assignedTo: appUsers.name,
  workStartedAt: jobs.workStartedAt,
  completedAt: jobs.completedAt,
} as const;

/** The same columns, with names and numbers that do not close. A tenant who has moved out is still not rung. */
const OPEN_ROW = {
  ...ROW,
  tenantName: sql<string | null>`${tenancies.name}`,
  tenantPhone: sql<string | null>`case when ${tenancies.endedOn} is null then ${tenancies.phone} end`,
  customerName: sql<string | null>`${customers.name}`,
  customerPhone: sql<string | null>`${customers.phone}`,
  detailsClosed: sql<boolean>`false`,
} as const;

const rowFor = (contact: ContactRule) => (contact === "always" ? OPEN_ROW : ROW);

/**
 * One day's work, in the order it happens.
 *
 * Completed and cancelled jobs are kept rather than hidden: an engineer
 * looking at today wants to see what they have already done as well as what
 * is left, and a list that empties itself as the day goes on gives no sense
 * of whether the day is finished.
 */
export async function listDayJobs(
  scope: AccessScope,
  isoDate: string,
  contact: ContactRule = "while_needed",
): Promise<EngineerJobRow[]> {
  const bounds = dayBoundsInZone(isoDate, bookingConfig.timeZone);
  return bounds ? listJobsBetween(scope, bounds.start, bounds.end, contact) : [];
}

/** Every visit starting in a stretch of time, soonest first. The calendar's read. */
export async function listJobsBetween(
  scope: AccessScope,
  start: Date,
  end: Date,
  contact: ContactRule = "while_needed",
): Promise<EngineerJobRow[]> {
  const db = getDb();
  if (!db) return [];

  const rows = await db
    .select(rowFor(contact))
    .from(jobs)
    .innerJoin(properties, eq(properties.id, jobs.propertyId))
    .leftJoin(tenancies, eq(tenancies.id, jobs.tenancyId))
    .leftJoin(customers, eq(customers.id, jobs.customerId))
    .leftJoin(appUsers, eq(appUsers.id, jobs.assignedEngineerId))
    .where(
      assignmentCondition(
        jobs.assignedEngineerId,
        scope,
        and(gte(jobs.appointmentStart, start), lt(jobs.appointmentStart, end)),
      ),
    )
    .orderBy(asc(jobs.appointmentStart), asc(jobs.id));

  return rows as EngineerJobRow[];
}

export const JOB_LISTS = ["upcoming", "done", "all"] as const;
export type JobListName = (typeof JOB_LISTS)[number];
export const JOBS_PER_PAGE = 25;

/**
 * The jobs list: still to do, done, or everything, and a search.
 *
 * The search looks at the address, postcode and reference. Names only when the
 * caller may always read them: otherwise finding a closed job by its customer's
 * name would say what the row itself no longer does.
 */
export async function listEngineerJobs(
  scope: AccessScope,
  input: { list: JobListName; search?: string; page?: number; contact?: ContactRule },
): Promise<{ rows: EngineerJobRow[]; total: number }> {
  const db = getDb();
  if (!db) return { rows: [], total: 0 };
  const contact = input.contact ?? "while_needed";

  const term = (input.search ?? "").trim().slice(0, 80);
  const like = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
  const matches = term
    ? or(
        sql`concat_ws(' ', ${properties.houseOrName}, ${properties.street}, ${properties.town}) ilike ${like}`,
        sql`replace(${properties.postcode}, ' ', '') ilike replace(${like}, ' ', '')`,
        sql`${jobs.reference} ilike ${like}`,
        ...(contact === "always" ? [sql`${customers.name} ilike ${like}`, sql`${tenancies.name} ilike ${like}`] : []),
      )
    : undefined;
  const wanted =
    input.list === "upcoming"
      ? notInArray(jobs.lifecycleStatus, [...TERMINAL_STATUSES])
      : input.list === "done"
        ? inArray(jobs.lifecycleStatus, ["completed"])
        : undefined;
  const where = assignmentCondition(jobs.assignedEngineerId, scope, and(wanted, matches));

  const [counted] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(jobs)
    .innerJoin(properties, eq(properties.id, jobs.propertyId))
    .leftJoin(tenancies, eq(tenancies.id, jobs.tenancyId))
    .leftJoin(customers, eq(customers.id, jobs.customerId))
    .where(where);

  const rows = await db
    .select(rowFor(contact))
    .from(jobs)
    .innerJoin(properties, eq(properties.id, jobs.propertyId))
    .leftJoin(tenancies, eq(tenancies.id, jobs.tenancyId))
    .leftJoin(customers, eq(customers.id, jobs.customerId))
    .leftJoin(appUsers, eq(appUsers.id, jobs.assignedEngineerId))
    .where(where)
    .orderBy(
      input.list === "upcoming" ? sql`${jobs.appointmentStart} asc nulls last` : sql`coalesce(${jobs.completedAt}, ${jobs.appointmentStart}) desc nulls last`,
      desc(jobs.id),
    )
    .limit(JOBS_PER_PAGE)
    .offset(Math.max(0, input.page ?? 0) * JOBS_PER_PAGE);

  return { rows: rows as EngineerJobRow[], total: counted?.n ?? 0 };
}

/**
 * What is still to come after today.
 *
 * A short look-ahead rather than a second diary: enough for "nothing
 * tomorrow, two on Thursday" without turning the day view into a calendar.
 */
export async function listUpcomingJobs(
  scope: AccessScope,
  after: Date,
  limit = 10,
  contact: ContactRule = "while_needed",
): Promise<EngineerJobRow[]> {
  const db = getDb();
  if (!db) return [];

  const rows = await db
    .select(rowFor(contact))
    .from(jobs)
    .innerJoin(properties, eq(properties.id, jobs.propertyId))
    .leftJoin(tenancies, eq(tenancies.id, jobs.tenancyId))
    .leftJoin(customers, eq(customers.id, jobs.customerId))
    .leftJoin(appUsers, eq(appUsers.id, jobs.assignedEngineerId))
    .where(
      assignmentCondition(
        jobs.assignedEngineerId,
        scope,
        and(
          gte(jobs.appointmentStart, after),
          notInArray(jobs.lifecycleStatus, [...TERMINAL_STATUSES]),
        ),
      ),
    )
    .orderBy(asc(jobs.appointmentStart))
    .limit(limit);

  return rows as EngineerJobRow[];
}

/**
 * One assigned job, or null.
 *
 * Null covers "no such job", "not yours" and "not assigned to you" alike.
 * They are the same answer for the same reason they are everywhere else:
 * distinguishing them turns an id into a probe.
 */
export async function getAssignedJob(
  scope: AccessScope,
  id: string,
  contact: ContactRule = "while_needed",
): Promise<(EngineerJobRow & { completionNotes: string | null }) | null> {
  const db = getDb();
  if (!db || !UUID.test(id)) return null;

  const [row] = await db
    .select({
      ...rowFor(contact),
      completionNotes: jobs.completionNotes,
    })
    .from(jobs)
    .innerJoin(properties, eq(properties.id, jobs.propertyId))
    .leftJoin(tenancies, eq(tenancies.id, jobs.tenancyId))
    .leftJoin(customers, eq(customers.id, jobs.customerId))
    .leftJoin(appUsers, eq(appUsers.id, jobs.assignedEngineerId))
    .where(assignmentCondition(jobs.assignedEngineerId, scope, eq(jobs.id, id)))
    .limit(1);

  return (row as (EngineerJobRow & { completionNotes: string | null }) | undefined) ?? null;
}

/**
 * The next job with a time on it, whenever that is.
 *
 * Used when today is empty, so the day view says "next: Thursday at 10:00"
 * rather than nothing at all.
 */
export async function nextAssignedJob(
  scope: AccessScope,
  after: Date,
): Promise<EngineerJobRow | null> {
  const db = getDb();
  if (!db) return null;

  const [row] = await db
    .select(ROW)
    .from(jobs)
    .innerJoin(properties, eq(properties.id, jobs.propertyId))
    .leftJoin(tenancies, eq(tenancies.id, jobs.tenancyId))
    .leftJoin(customers, eq(customers.id, jobs.customerId))
    .leftJoin(appUsers, eq(appUsers.id, jobs.assignedEngineerId))
    .where(
      assignmentCondition(
        jobs.assignedEngineerId,
        scope,
        and(
          isNotNull(jobs.appointmentStart),
          gte(jobs.appointmentStart, after),
          notInArray(jobs.lifecycleStatus, [...TERMINAL_STATUSES]),
        ),
      ),
    )
    .orderBy(asc(jobs.appointmentStart))
    .limit(1);

  return (row as EngineerJobRow | undefined) ?? null;
}

/**
 * Everything the CP12 prefill needs, for one assigned job.
 *
 * A separate read from `getAssignedJob` because it reaches wider — the
 * customer's company, the agency's name and billing postcode, the allocated
 * engineer's name — and there is no reason for the job screen to pay for any
 * of that on every view.
 *
 * Scoped by `assignmentCondition` like everything else here, so an engineer
 * cannot produce a payload for a job that is not theirs. Still no money
 * column: a certificate carries no price and neither does this.
 */
export async function getJobForPrefill(
  scope: AccessScope,
  id: string,
): Promise<{
  reference: string;
  houseOrName: string | null;
  street: string | null;
  town: string | null;
  postcode: string;
  tenantName: string | null;
  tenantPhone: string | null;
  tenantEndedOn: string | null;
  customerName: string | null;
  customerCompany: string | null;
  customerPhone: string | null;
  organisationName: string | null;
  organisationPostcode: string | null;
  engineerName: string | null;
  /**
   * The engineer the job is assigned to, for their certificate profile.
   *
   * Read from the job row so the profile that reaches the sheet is the
   * assigned engineer's — not the viewer's. An administrator opening the
   * generator on somebody's job gets that engineer's details, which is the
   * only correct answer: the certificate records who carried out the
   * inspection.
   */
  assignedEngineerId: string | null;
  /** The customer's own address, where one has been given. Printed on the record, so it goes when the names do. */
  customerAddressLines: unknown;
  customerPostcode: string | null;
  productId: string;
  appointmentStart: Date | null;
  workStartedAt: Date | null;
} | null> {
  const db = getDb();
  if (!db || !UUID.test(id)) return null;

  const [row] = await db
    .select({
      reference: jobs.reference,
      houseOrName: properties.houseOrName,
      street: properties.street,
      town: properties.town,
      postcode: properties.postcode,
      // A correction brings back the names the record prints, and no number.
      tenantName: whileOnRecord(tenancies.name),
      tenantPhone: currentTenantPhone,
      tenantEndedOn: tenancies.endedOn,
      customerName: whileOnRecord(customers.name),
      customerCompany: whileOnRecord(customers.company),
      customerPhone: whileContactNeeded(customers.phone),
      organisationName: agentOrganisations.name,
      organisationPostcode: agentOrganisations.billingPostcode,
      engineerName: appUsers.name,
      assignedEngineerId: jobs.assignedEngineerId,
      customerAddressLines: sql<unknown>`case when ${recordNamesNeeded} then ${customers.billingAddressLines} end`,
      customerPostcode: whileOnRecord(customers.billingPostcode),
      productId: jobs.productId,
      appointmentStart: jobs.appointmentStart,
      workStartedAt: jobs.workStartedAt,
    })
    .from(jobs)
    .innerJoin(properties, eq(properties.id, jobs.propertyId))
    .leftJoin(tenancies, eq(tenancies.id, jobs.tenancyId))
    .leftJoin(customers, eq(customers.id, jobs.customerId))
    .leftJoin(
      agentOrganisations,
      eq(agentOrganisations.id, jobs.agentOrganisationId),
    )
    .leftJoin(appUsers, eq(appUsers.id, jobs.assignedEngineerId))
    .where(assignmentCondition(jobs.assignedEngineerId, scope, eq(jobs.id, id)))
    .limit(1);

  return row ?? null;
}
