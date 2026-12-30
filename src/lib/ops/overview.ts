import "server-only";

import { and, asc, desc, eq, gte, isNotNull, lt, notInArray, sql } from "drizzle-orm";

import type { AccessScope } from "@/lib/auth/scope";
import { bookingConfig } from "@/lib/booking/config";
import { dayBoundsInZone } from "@/lib/booking/time";
import { listDueWork, resolveRange, type DueWorkPage } from "@/lib/compliance/due-work";
import { requireDb } from "@/lib/db/client";
import { activities, appUsers, customers, invoices, jobs, outboundEmails, payments, properties } from "@/lib/db/schema";
import { businessDate } from "@/lib/invoices/dates";
import { listToArrange, type ArrangeRow } from "@/lib/jobs/arrange-queries";
import { DEFAULT_FILTERS, type JobView } from "@/lib/jobs/filters";
import type { JobLifecycleStatus } from "@/lib/jobs/lifecycle";
import { jobTotals, listJobs, type JobListPage, type JobTotals } from "@/lib/jobs/queries";
import { monthOf, summariseMoney, type MoneySummary } from "./money";

/**
 * Everything the owner's overview shows, read once.
 *
 * **Each block is read on its own and may be null.** Null means "could not be
 * read" and the page says so. The older helpers for some of these counts
 * return zero when a query fails, which on this page would read as "nothing
 * waiting", so the counts here come from the job list's own queries instead.
 * That also makes every figure and the list it opens the same rows.
 *
 * Administrator only: the money is the whole business's. A caller with any
 * other scope gets nothing.
 */

export type ScheduleRow = {
  id: string;
  reference: string;
  productId: string;
  status: JobLifecycleStatus;
  start: Date;
  pricePence: number;
  customerName: string | null;
  address: string;
  engineerName: string | null;
  organisationName: string | null;
};

export type JobValues = {
  booked: { count: number; pence: number };
  completed: { count: number; pence: number };
  toInvoice: { count: number; pence: number };
  /** Recorded as done with no completion time, so in no month. */
  completedWithoutDate: number;
};

export type ActivityRow = {
  id: string;
  kind: string;
  createdAt: Date;
  jobId: string | null;
  reference: string | null;
  actor: string;
  actorName: string | null;
};

export type Overview = {
  today: string;
  month: string;
  totals: JobTotals | null;
  schedule: ScheduleRow[] | null;
  attention: JobListPage | null;
  arrange: ArrangeRow[] | null;
  certificatesToReview: number | null;
  certificatesAwaited: number | null;
  /** Finished visits whose record has never been released, wherever it has got to. */
  recordsUnreleased: number | null;
  values: JobValues | null;
  money: MoneySummary | null;
  renewals: DueWorkPage | null;
  activity: ActivityRow[] | null;
  /** Messages given up on, whether or not they belong to a job. */
  failedMessages: number | null;
  /** Queued a while ago and still not gone. A healthy queue has none. */
  stuckMessages: number | null;
};

/** How far ahead the schedule looks, counting today. */
export const SCHEDULE_DAYS = 7;
/** The timer comes every 15 minutes, so three missed turns means something is wrong. */
export const STUCK_AFTER_MINUTES = 45;

async function settle<T>(read: () => Promise<T | null>): Promise<T | null> {
  try {
    return await read();
  } catch {
    return null;
  }
}

const viewCount = (scope: AccessScope, view: JobView, now: Date) =>
  settle(async () => (await listJobs(scope, { ...DEFAULT_FILTERS, view, pageSize: 1 }, now))?.total ?? null);

async function readSchedule(now: Date): Promise<ScheduleRow[]> {
  const today = dayBoundsInZone(businessDate(now), bookingConfig.timeZone);
  if (!today) throw new Error("no day bounds");
  const rows = await requireDb()
    .select({
      id: jobs.id,
      reference: jobs.reference,
      productId: jobs.productId,
      status: jobs.lifecycleStatus,
      start: jobs.appointmentStart,
      pricePence: jobs.priceTotalPence,
      customerName: customers.name,
      house: properties.houseOrName,
      street: properties.street,
      postcode: properties.postcode,
      engineerName: appUsers.name,
      organisationName: sql<string | null>`(select o.name from agent_organisation o where o.id = ${jobs.agentOrganisationId})`,
    })
    .from(jobs)
    .leftJoin(customers, eq(customers.id, jobs.customerId))
    .leftJoin(properties, eq(properties.id, jobs.propertyId))
    .leftJoin(appUsers, eq(appUsers.id, jobs.assignedEngineerId))
    .where(and(isNotNull(jobs.appointmentStart), gte(jobs.appointmentStart, today.start), lt(jobs.appointmentStart, new Date(today.start.getTime() + SCHEDULE_DAYS * 86_400_000)), notInArray(jobs.lifecycleStatus, ["cancelled"])))
    .orderBy(asc(jobs.appointmentStart), asc(jobs.reference))
    .limit(60);
  return rows.map((r) => ({
    id: r.id,
    reference: r.reference,
    productId: r.productId,
    status: r.status as JobLifecycleStatus,
    start: r.start!,
    pricePence: r.pricePence,
    customerName: r.customerName,
    address: [[r.house, r.street].filter(Boolean).join(" "), r.postcode].filter(Boolean).join(", "),
    engineerName: r.engineerName,
    organisationName: r.organisationName,
  }));
}

async function readValues(month: string): Promise<JobValues> {
  // "job" is written out: a column reference in a select list loses its table, and would bind wrongly inside a subquery.
  const live = sql`exists (select 1 from invoice ci where ci.status <> 'void' and (
    ci.primary_job_id = "job"."id"
    or exists (select 1 from invoice_line cl where cl.invoice_id = ci.id and cl.job_id = "job"."id")
    or exists (select 1 from invoice_job cc where cc.invoice_id = ci.id and cc.job_id = "job"."id")))`;
  const booked = sql`"job"."appointment_start" is not null and "job"."lifecycle_status" not in ('completed', 'cancelled')`;
  const done = sql`"job"."lifecycle_status" = 'completed'`;
  const inMonth = sql`${done} and to_char("job"."completed_at" at time zone ${bookingConfig.timeZone}, 'YYYY-MM') = ${month}`;
  const n = (where: ReturnType<typeof sql>) => sql<number>`count(*) filter (where ${where})::int`;
  const pence = (where: ReturnType<typeof sql>) => sql<number>`coalesce(sum("job"."price_total_pence") filter (where ${where}), 0)::int`;
  const [row] = await requireDb()
    .select({
      bookedN: n(booked),
      bookedP: pence(booked),
      doneN: n(inMonth),
      doneP: pence(inMonth),
      billN: n(sql`${done} and not ${live}`),
      billP: pence(sql`${done} and not ${live}`),
      undated: n(sql`${done} and "job"."completed_at" is null`),
    })
    .from(jobs);
  return {
    booked: { count: row!.bookedN, pence: row!.bookedP },
    completed: { count: row!.doneN, pence: row!.doneP },
    toInvoice: { count: row!.billN, pence: row!.billP },
    completedWithoutDate: row!.undated,
  };
}

async function readMoney(today: string): Promise<MoneySummary> {
  const db = requireDb();
  const [bills, received] = await Promise.all([
    db
      .select({ id: invoices.id, status: invoices.status, totalPence: invoices.totalPence, issuedAt: invoices.issuedAt, dueDate: invoices.dueDate, paidOn: invoices.paidOn, paidVia: invoices.paidVia })
      .from(invoices),
    db
      .select({ invoiceId: payments.invoiceId, mode: payments.mode, receivedAt: payments.receivedAt, amountPence: payments.amountPence, refundedPence: payments.refundedPence, disputeState: payments.disputeState, disputedPence: payments.disputedPence, appliesToInvoice: payments.appliesToInvoice })
      .from(payments),
  ]);
  return summariseMoney(
    bills.map(({ issuedAt, ...bill }) => ({ ...bill, issuedOn: issuedAt ? businessDate(issuedAt) : null })),
    received.map(({ receivedAt, ...p }) => ({ ...p, receivedOn: businessDate(receivedAt) })),
    today,
  );
}

/** Kinds that are bookkeeping rather than something that happened. */
const QUIET_KINDS = ["invoice.edited", "compliance.position_kept", "job.engineer_unassigned"];

async function readActivity(): Promise<ActivityRow[]> {
  return requireDb()
    .select({ id: activities.id, kind: activities.kind, createdAt: activities.createdAt, jobId: activities.jobId, reference: jobs.reference, actor: activities.actor, actorName: appUsers.name })
    .from(activities)
    .leftJoin(jobs, eq(jobs.id, activities.jobId))
    .leftJoin(appUsers, sql`${appUsers.id}::text = substring(${activities.actor} from 6) and ${activities.actor} like 'user:%'`)
    .where(and(isNotNull(activities.jobId), notInArray(activities.kind, QUIET_KINDS)))
    .orderBy(desc(activities.createdAt))
    .limit(8);
}

export async function readOverview(scope: AccessScope, now: Date = new Date()): Promise<Overview | null> {
  if (scope.kind !== "all") return null;
  const today = businessDate(now);
  const month = monthOf(today);

  const [totals, schedule, attention, arrange, certificatesToReview, certificatesAwaited, recordsUnreleased, values, money, renewals, activity, failedMessages, stuckMessages] =
    await Promise.all([
      settle(() => jobTotals(scope, now)),
      settle(() => readSchedule(now)),
      settle(() => listJobs(scope, { ...DEFAULT_FILTERS, view: "attention", pageSize: 5 }, now)),
      listToArrange(scope),
      viewCount(scope, "certificate_review", now),
      viewCount(scope, "certificate_awaiting", now),
      viewCount(scope, "record_unreleased", now),
      settle(() => readValues(month)),
      settle(() => readMoney(today)),
      settle(() => listDueWork({ range: resolveRange(undefined, undefined, today), today, pageSize: 5 })),
      settle(readActivity),
      settle(async () => {
        const [row] = await requireDb().select({ n: sql<number>`count(*)::int` }).from(outboundEmails).where(eq(outboundEmails.state, "failed"));
        return row!.n;
      }),
      settle(async () => {
        const [row] = await requireDb()
          .select({ n: sql<number>`count(*)::int` })
          .from(outboundEmails)
          .where(and(eq(outboundEmails.state, "pending"), lt(outboundEmails.createdAt, new Date(Date.now() - STUCK_AFTER_MINUTES * 60_000))));
        return row!.n;
      }),
    ]);

  return { today, month, totals, schedule, attention, arrange, certificatesToReview, certificatesAwaited, recordsUnreleased, values, money, renewals, activity, failedMessages, stuckMessages };
}
