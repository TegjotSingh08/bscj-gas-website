import "server-only";

import { and, asc, eq, gte, inArray, isNotNull, isNull, lt, not, sql } from "drizzle-orm";

import { recordAudit } from "@/lib/audit/record";
import { assertCan } from "@/lib/auth/roles";
import type { Session } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import {
  activities,
  agentOrganisations,
  billingHolds,
  customers,
  invoiceJobs,
  invoiceLines,
  invoiceRemedials,
  invoices,
  jobs,
  remedials,
} from "@/lib/db/schema";
import { invoiceTotals } from "@/lib/settings/business-identity";
import { getVatPosition } from "@/lib/settings/store";
import { serviceAddressFacts, type ServiceAddressFacts } from "./address-corrections";
import { addressesDiffer } from "./service-address";
import { furtherWorkForJobs, unchargedLines } from "./further-work";
import { needsOfficeInvoice } from "./further-work-model";
import {
  releaseVoidedClaims,
  releaseVoidedRemedialClaims,
  jobBilledMonthly,
  jobOnIssuedInvoice,
  liveInvoicesForJobs,
  lockInvoice,
  requireInvoiceState,
} from "./claims";
import type { InvoiceResult } from "./invoices";
import { subtotalOf, validateBillingAddress } from "./model";
import {
  billingMonth,
  isMonthClosed,
  MAX_MONTHLY_JOBS,
  monthLabel,
  monthlyFurtherWorkDescription,
  monthlyLineFor,
  monthOfInstant,
  type BillingMonth,
} from "./monthly-model";

/**
 * Monthly agency invoices: what is waiting, preparing a draft, and checking one before it is issued.
 *
 * A monthly invoice is an ordinary invoice with a period instead of a single job. It is **issued by the same
 * `issueInvoice` as any other**, by a person who has reviewed it; nothing here issues, numbers or sends anything,
 * and no scheduled job calls into this module.
 */

type Db = NonNullable<ReturnType<typeof getDb>>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_FOUND = "That invoice could not be found.";
const NO_DATABASE = "The database is not available.";

const jobColumns = {
  id: jobs.id,
  reference: jobs.reference,
  agentOrganisationId: jobs.agentOrganisationId,
  billingCustomerId: jobs.billingCustomerId,
  propertyId: jobs.propertyId,
  productId: jobs.productId,
  priceTotalPence: jobs.priceTotalPence,
  priceSnapshot: jobs.priceSnapshot,
  propertySnapshot: jobs.propertySnapshot,
  invoiceAddressCorrection: jobs.invoiceAddressCorrection,
  lifecycleStatus: jobs.lifecycleStatus,
  completedAt: jobs.completedAt,
};

type JobRow = {
  id: string;
  reference: string;
  agentOrganisationId: string | null;
  billingCustomerId: string;
  propertyId: string;
  productId: string;
  priceTotalPence: number;
  priceSnapshot: unknown;
  propertySnapshot: unknown;
  invoiceAddressCorrection: unknown;
  lifecycleStatus: string;
  completedAt: Date | null;
};

/** The agency a job is billed to monthly, or null when it is invoiced job by job. */
export async function monthlyBillingFor(jobId: string): Promise<{ organisationId: string; organisationName: string } | null> {
  const db = getDb();
  if (!db || !UUID.test(jobId)) return null;
  const [row] = await db
    .select({ organisationId: agentOrganisations.id, organisationName: agentOrganisations.name })
    .from(jobs)
    .innerJoin(agentOrganisations, eq(agentOrganisations.id, jobs.agentOrganisationId))
    .where(and(eq(jobs.id, jobId), jobBilledMonthly()))
    .limit(1);
  return row ?? null;
}

/** Completed monthly-billed jobs that no issued invoice charges, oldest first. */
async function unbilledJobs(db: Db, only?: { organisationId: string; payerId: string; period: BillingMonth }): Promise<JobRow[]> {
  return db
    .select(jobColumns)
    .from(jobs)
    .where(
      and(
        eq(jobs.lifecycleStatus, "completed"),
        isNotNull(jobs.completedAt),
        jobBilledMonthly(),
        not(jobOnIssuedInvoice()),
        only ? eq(jobs.agentOrganisationId, only.organisationId) : undefined,
        only ? eq(jobs.billingCustomerId, only.payerId) : undefined,
        only ? gte(jobs.completedAt, only.period.start) : undefined,
        only ? lt(jobs.completedAt, only.period.end) : undefined,
      ),
    )
    .orderBy(asc(jobs.completedAt), asc(jobs.reference));
}

type ActiveHold = { subjectType: string; subjectId: string; reason: string };

async function activeHolds(db: Db): Promise<ActiveHold[]> {
  return db
    .select({ subjectType: billingHolds.subjectType, subjectId: billingHolds.subjectId, reason: billingHolds.reason })
    .from(billingHolds)
    .where(isNull(billingHolds.releasedAt));
}

function holdOn(holds: ActiveHold[], job: JobRow): ActiveHold | undefined {
  return holds.find(
    (h) =>
      (h.subjectType === "job" && h.subjectId === job.id) ||
      (h.subjectType === "organisation" && h.subjectId === job.agentOrganisationId) ||
      (h.subjectType === "customer" && h.subjectId === job.billingCustomerId),
  );
}

const differs = (facts: ServiceAddressFacts | undefined) =>
  Boolean(facts && !facts.correction && facts.booked && facts.record && addressesDiffer(facts.booked, facts.record));

export type WaitingJob = {
  jobId: string;
  reference: string;
  address: string;
  description: string;
  completedAt: Date;
  pricePence: number;
  propertyId: string;
  /** The address saved at booking and the property record disagree, and the office has not said which to print. */
  addressDiffers: boolean;
  /** Approved further work that has been done: each is a line of its own, after the job's. */
  furtherWork: { remedialId: string; description: string; pricePence: number }[];
  /** Further work that will not be on the draft and that a person has to decide about. */
  furtherWorkToCheck: string[];
};

/** Every line these jobs put on an invoice, in order. */
const linesOf = (list: readonly WaitingJob[]) =>
  list.flatMap((job) => [
    { jobId: job.jobId, remedialId: null as string | null, description: job.description, pricePence: job.pricePence },
    ...job.furtherWork.map((item) => ({ jobId: job.jobId, remedialId: item.remedialId as string | null, description: item.description, pricePence: item.pricePence })),
  ]);
const penceOf = (lines: readonly { pricePence: number }[]) => subtotalOf(lines.map((l) => ({ totalPence: l.pricePence })));

/** The oldest jobs that fit on one invoice, each with all of its lines. Never part of a job. */
export function firstThatFit(jobsWaiting: readonly WaitingJob[], most = MAX_MONTHLY_JOBS): WaitingJob[] {
  let lines = 0;
  const end = jobsWaiting.findIndex((job) => (lines += 1 + job.furtherWork.length) > most);
  return jobsWaiting.slice(0, end === -1 ? undefined : end);
}
export type HeldBackJob = { jobId: string; reference: string; reason: string; completedAt: Date };

/** Splits unbilled jobs into those a draft would take and those it would leave out, each with its reason. */
async function sortJobs(db: Db, rows: JobRow[]): Promise<{ eligible: WaitingJob[]; heldBack: HeldBackJob[] }> {
  const [holds, links, addresses, further] = await Promise.all([
    activeHolds(db),
    liveInvoicesForJobs(db, rows.map((r) => r.id)),
    serviceAddressFacts(rows.map((r) => r.id)),
    furtherWorkForJobs(db, rows.map((r) => r.id)),
  ]);
  const eligible: WaitingJob[] = [];
  const heldBack: HeldBackJob[] = [];

  for (const job of rows) {
    const completedAt = job.completedAt as Date;
    const link = links.find((l) => l.jobId === job.id);
    if (link) {
      // On a monthly draft: it is shown as that draft. On a single-job draft: say so, so somebody can clear it.
      if (!link.periodStart) {
        heldBack.push({ jobId: job.id, reference: job.reference, completedAt, reason: "Already on a draft invoice of its own. Issue or discard that draft." });
      }
      continue;
    }
    const hold = holdOn(holds, job);
    if (hold) {
      heldBack.push({ jobId: job.id, reference: job.reference, completedAt, reason: `Billing hold: ${hold.reason}` });
      continue;
    }
    const line = monthlyLineFor({ ...job, completedAt });
    if (!line.ok) {
      heldBack.push({ jobId: job.id, reference: job.reference, completedAt, reason: line.reason });
      continue;
    }
    const items = further.filter((item) => item.jobId === job.id);
    const furtherWork = unchargedLines(items).map((item) => ({
      remedialId: item.remedialId,
      description: monthlyFurtherWorkDescription(line.description, item.description) ?? item.description,
      pricePence: item.pence,
    }));
    if (1 + furtherWork.length > MAX_MONTHLY_JOBS) {
      heldBack.push({ jobId: job.id, reference: job.reference, completedAt, reason: "It has more further work than one invoice holds. Deal with it by hand." });
      continue;
    }
    eligible.push({
      jobId: job.id,
      reference: job.reference,
      address: line.address,
      description: line.description,
      pricePence: line.pricePence,
      completedAt,
      propertyId: job.propertyId,
      addressDiffers: differs(addresses.get(job.id)),
      furtherWork,
      furtherWorkToCheck: items.flatMap((item) =>
        !item.verdict.billable && needsOfficeInvoice(item.verdict) ? [`${item.description}: ${item.verdict.reason}`] : [],
      ),
    });
  }
  return { eligible, heldBack };
}

export type MonthlyPeriodRow = {
  organisationId: string;
  organisationName: string;
  payerId: string;
  month: string;
  /** False while the month is still running: nothing can be prepared for it yet. */
  closed: boolean;
  eligible: WaitingJob[];
  heldBack: HeldBackJob[];
  totalPence: number;
  /** How many of the eligible jobs one invoice holds, counting every line. */
  fits: number;
  draft: { id: string; totalPence: number; jobCount: number } | null;
};

export type MonthlyBillingOverview = {
  /** Agencies currently on monthly billing, whether or not anything is waiting. */
  agencies: { id: string; name: string }[];
  periods: MonthlyPeriodRow[];
};

/** Everything the office's monthly billing screen shows, newest month first. */
export async function monthlyBillingOverview(now: Date = new Date()): Promise<MonthlyBillingOverview> {
  const db = getDb();
  if (!db) return { agencies: [], periods: [] };

  const [agencies, rows, drafts] = await Promise.all([
    db
      .select({ id: agentOrganisations.id, name: agentOrganisations.name })
      .from(agentOrganisations)
      .where(eq(agentOrganisations.billingCycle, "monthly"))
      .orderBy(asc(agentOrganisations.name)),
    unbilledJobs(db),
    db
      .select({
        id: invoices.id,
        organisationId: invoices.agentOrganisationId,
        organisationName: agentOrganisations.name,
        payerId: invoices.billingCustomerId,
        periodStart: invoices.periodStart,
        totalPence: invoices.totalPence,
        jobCount: sql<number>`(select count(distinct dl.job_id)::int from invoice_line dl where dl.invoice_id = "invoice"."id")`,
      })
      .from(invoices)
      .innerJoin(agentOrganisations, eq(agentOrganisations.id, invoices.agentOrganisationId))
      .where(and(eq(invoices.status, "draft"), isNotNull(invoices.periodStart))),
  ]);

  const groups = new Map<string, { organisationId: string; payerId: string; month: string; jobs: JobRow[] }>();
  for (const job of rows) {
    const month = monthOfInstant(job.completedAt as Date);
    const key = `${job.agentOrganisationId}:${job.billingCustomerId}:${month}`;
    const group = groups.get(key) ?? { organisationId: job.agentOrganisationId as string, payerId: job.billingCustomerId, month, jobs: [] };
    group.jobs.push(job);
    groups.set(key, group);
  }

  const periods = new Map<string, MonthlyPeriodRow>();
  const nameOf = new Map(agencies.map((a) => [a.id, a.name]));
  for (const [key, group] of groups) {
    const { eligible, heldBack } = await sortJobs(db, group.jobs);
    periods.set(key, {
      organisationId: group.organisationId,
      organisationName: nameOf.get(group.organisationId) ?? "Agency",
      payerId: group.payerId,
      month: group.month,
      closed: isMonthClosed(billingMonth(group.month)!, now),
      eligible,
      heldBack,
      totalPence: penceOf(linesOf(eligible)),
      fits: firstThatFit(eligible).length,
      draft: null,
    });
  }
  for (const draft of drafts) {
    const month = (draft.periodStart as string).slice(0, 7);
    const key = `${draft.organisationId}:${draft.payerId}:${month}`;
    const row = periods.get(key) ?? {
      organisationId: draft.organisationId as string,
      organisationName: draft.organisationName,
      payerId: draft.payerId,
      month,
      closed: true,
      eligible: [],
      heldBack: [],
      totalPence: 0,
      fits: 0,
      draft: null,
    };
    row.draft = { id: draft.id, totalPence: draft.totalPence, jobCount: draft.jobCount };
    periods.set(key, row);
  }

  return {
    agencies,
    periods: [...periods.values()]
      .filter((p) => p.draft || p.eligible.length > 0 || p.heldBack.length > 0)
      .sort((a, b) => b.month.localeCompare(a.month) || a.organisationName.localeCompare(b.organisationName)),
  };
}

async function openDraftFor(db: Db, payerId: string, periodStart: string): Promise<string | null> {
  const [row] = await db
    .select({ id: invoices.id })
    .from(invoices)
    .where(and(eq(invoices.billingCustomerId, payerId), eq(invoices.periodStart, periodStart), eq(invoices.status, "draft")))
    .limit(1);
  return row?.id ?? null;
}

/**
 * The draft for one agency and one finished month.
 *
 * Safe to press twice, or twice at once: an open draft for the period is returned rather than a second one made, and
 * two unique keys (one open draft per period; one live invoice per job) refuse whatever slips between the read and
 * the write. A month with nothing to bill creates nothing.
 */
export async function prepareMonthlyDraft(input: {
  session: Session;
  organisationId: unknown;
  payerId: unknown;
  month: unknown;
  now?: Date;
}): Promise<InvoiceResult> {
  const { session } = input;
  assertCan(session.user.role, "invoice:write");
  if (session.scope.kind !== "all") return { ok: false, error: NOT_FOUND };

  const db = getDb();
  if (!db) return { ok: false, error: NO_DATABASE };

  const organisationId = typeof input.organisationId === "string" ? input.organisationId : "";
  const payerId = typeof input.payerId === "string" ? input.payerId : "";
  const period = billingMonth(input.month);
  if (!UUID.test(organisationId) || !UUID.test(payerId) || !period) {
    return { ok: false, error: "Choose an agency and a month." };
  }
  const label = monthLabel(period.month);
  if (!isMonthClosed(period, input.now ?? new Date())) {
    return { ok: false, error: `${label} has not ended. Its invoice can be prepared once the month is over.` };
  }

  const [account] = await db
    .select({ name: agentOrganisations.name, cycle: agentOrganisations.billingCycle })
    .from(customers)
    .innerJoin(agentOrganisations, eq(agentOrganisations.id, customers.agentOrganisationId))
    .where(and(eq(customers.id, payerId), eq(customers.agentOrganisationId, organisationId), eq(customers.type, "letting_agent")))
    .limit(1);
  if (!account || account.cycle !== "monthly") {
    return { ok: false, error: "That agency is not set to monthly billing." };
  }

  const existing = await openDraftFor(db, payerId, period.periodStart);
  if (existing) {
    return { ok: true, message: `A draft for ${label} already exists.`, invoiceId: existing };
  }

  const sorted = await sortJobs(db, await unbilledJobs(db, { organisationId, payerId, period }));
  const { heldBack } = sorted;
  // The oldest first, up to the size one invoice holds; the rest are offered for a further invoice.
  const eligible = firstThatFit(sorted.eligible);
  const overflow = sorted.eligible.length - eligible.length;
  if (eligible.length === 0) {
    return {
      ok: false,
      error:
        `There is nothing to invoice ${account.name} for ${label}. Nothing was created.` +
        (heldBack.length > 0 ? ` ${heldBack.length} job${heldBack.length === 1 ? " is" : "s are"} held back; the reasons are listed.` : ""),
    };
  }

  const invoiceId = crypto.randomUUID();
  const lines = linesOf(eligible);
  const claimed = lines.flatMap((line) => (line.remedialId ? [{ remedialId: line.remedialId, invoiceId }] : []));
  const subtotalPence = penceOf(lines);
  const totals = invoiceTotals(subtotalPence, await getVatPosition());

  try {
    await db.batch([
      db.insert(invoices).values({
        id: invoiceId,
        agentOrganisationId: organisationId,
        billingCustomerId: payerId,
        primaryJobId: null,
        periodStart: period.periodStart,
        periodEnd: period.periodEnd,
        number: null,
        status: "draft",
        // What the jobs were quoted. Approved further work was agreed separately and is not part of it.
        quotedTotalPence: penceOf(eligible),
        subtotalPence: totals.subtotalPence,
        vatPence: totals.vatPence,
        totalPence: totals.totalPence,
        vatRegistered: totals.vatRegistered,
        vatNumber: totals.vatNumber,
        createdBy: session.user.id,
      }),
      releaseVoidedClaims(db, eligible.map((job) => job.jobId)),
      db.insert(invoiceJobs).values(eligible.map((job) => ({ jobId: job.jobId, invoiceId }))),
      ...(claimed.length > 0
        ? [releaseVoidedRemedialClaims(db, eligible.map((job) => job.jobId)), db.insert(invoiceRemedials).values(claimed)]
        : []),
      db.insert(invoiceLines).values(
        lines.map((line, index) => ({
          invoiceId,
          jobId: line.jobId,
          remedialId: line.remedialId,
          description: line.description,
          quantity: 1,
          unitPricePence: line.pricePence,
          totalPence: line.pricePence,
          sortOrder: index,
        })),
      ),
      db.insert(activities).values(
        eligible.map((job) => ({
          jobId: job.jobId,
          propertyId: job.propertyId,
          agentOrganisationId: organisationId,
          kind: "invoice.drafted",
          actor: `user:${session.user.id}`,
          detail: { totalPence: penceOf(linesOf([job])), monthly: period.month },
        })),
      ),
    ] as unknown as Parameters<typeof db.batch>[0]);
  } catch {
    const raced = await openDraftFor(db, payerId, period.periodStart);
    if (raced) return { ok: true, message: `A draft for ${label} already exists.`, invoiceId: raced };
    return {
      ok: false,
      error: "The draft could not be created, possibly because one of the jobs was invoiced at the same moment. Nothing was recorded. Try again.",
    };
  }

  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind: "invoice.monthly_drafted",
    subjectType: "invoice",
    subjectId: invoiceId,
    detail: { month: period.month, jobs: eligible.length, furtherWork: claimed.length, totalPence: totals.totalPence, heldBack: heldBack.length },
  });

  return {
    ok: true,
    message:
      `Draft created for ${label}: ${eligible.length} job${eligible.length === 1 ? "" : "s"}${claimed.length > 0 ? `, with ${claimed.length} item${claimed.length === 1 ? "" : "s"} of approved further work` : ""}.` +
      (overflow > 0
        ? ` One invoice holds ${MAX_MONTHLY_JOBS}${claimed.length > 0 ? " lines" : ""}; the other ${overflow} can be prepared once this draft is issued.`
        : ""),
    invoiceId,
  };
}

async function monthlyDraft(db: Db, invoiceId: string) {
  const [row] = await db
    .select({
      id: invoices.id,
      status: invoices.status,
      revision: invoices.revision,
      periodStart: invoices.periodStart,
      payerId: invoices.billingCustomerId,
    })
    .from(invoices)
    .where(eq(invoices.id, invoiceId))
    .limit(1);
  return row && row.periodStart && row.status === "draft" ? row : null;
}

const CHANGED = "That draft changed a moment ago. Reload the page and check it again.";

/**
 * Taking one job off a monthly draft. The job becomes unbilled again and is offered for its own month; to keep it
 * off, put a billing hold on it. The last job is not removed: an invoice for nothing is discarded instead.
 */
export async function removeJobFromMonthlyDraft(input: {
  session: Session;
  invoiceId: string;
  jobId: string;
}): Promise<InvoiceResult> {
  const { session, invoiceId, jobId } = input;
  assertCan(session.user.role, "invoice:write");
  if (session.scope.kind !== "all") return { ok: false, error: NOT_FOUND };
  const db = getDb();
  if (!db) return { ok: false, error: NO_DATABASE };
  if (!UUID.test(invoiceId) || !UUID.test(jobId)) return { ok: false, error: NOT_FOUND };

  const draft = await monthlyDraft(db, invoiceId);
  if (!draft) return { ok: false, error: "Only a monthly draft can have a job taken off it." };

  const lines = await db
    .select({ jobId: invoiceLines.jobId, remedialId: invoiceLines.remedialId, totalPence: invoiceLines.totalPence })
    .from(invoiceLines)
    .where(eq(invoiceLines.invoiceId, invoiceId));
  const remaining = lines.filter((l) => l.jobId !== jobId);
  if (remaining.length === lines.length) return { ok: false, error: "That job is not on this draft." };
  if (remaining.length === 0) {
    return { ok: false, error: "That is the only job on this draft. Discard the draft instead, or void it if it has a number." };
  }

  const subtotalPence = subtotalOf(remaining);
  const totals = invoiceTotals(subtotalPence, await getVatPosition());

  try {
    await db.batch([
      lockInvoice(db, invoiceId),
      requireInvoiceState(db, invoiceId, { status: "draft", revision: draft.revision }),
      db.delete(invoiceLines).where(and(eq(invoiceLines.invoiceId, invoiceId), eq(invoiceLines.jobId, jobId))),
      db.delete(invoiceJobs).where(and(eq(invoiceJobs.invoiceId, invoiceId), eq(invoiceJobs.jobId, jobId))),
      // Its further work goes with it, and is offered again with the job.
      db
        .delete(invoiceRemedials)
        .where(
          and(
            eq(invoiceRemedials.invoiceId, invoiceId),
            inArray(invoiceRemedials.remedialId, db.select({ id: remedials.id }).from(remedials).where(eq(remedials.jobId, jobId))),
          ),
        ),
      db
        .update(invoices)
        .set({
          quotedTotalPence: subtotalOf(remaining.filter((l) => l.remedialId === null)),
          subtotalPence: totals.subtotalPence,
          vatPence: totals.vatPence,
          totalPence: totals.totalPence,
          revision: draft.revision + 1,
          updatedAt: new Date(),
        })
        .where(eq(invoices.id, invoiceId)),
    ] as unknown as Parameters<typeof db.batch>[0]);
  } catch {
    return { ok: false, error: CHANGED };
  }

  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind: "invoice.monthly_job_removed",
    subjectType: "invoice",
    subjectId: invoiceId,
    detail: { jobId, totalPence: totals.totalPence },
  });

  return { ok: true, message: "Job taken off the draft. It is still unbilled." };
}

/** The one thing on a monthly draft a person types: where the agency's invoice is addressed. */
export async function saveMonthlyBillingAddress(input: {
  session: Session;
  invoiceId: string;
  billingAddressText: unknown;
  billingPostcode: unknown;
}): Promise<InvoiceResult> {
  const { session, invoiceId } = input;
  assertCan(session.user.role, "invoice:write");
  if (session.scope.kind !== "all") return { ok: false, error: NOT_FOUND };
  const db = getDb();
  if (!db) return { ok: false, error: NO_DATABASE };
  if (!UUID.test(invoiceId)) return { ok: false, error: NOT_FOUND };

  const draft = await monthlyDraft(db, invoiceId);
  if (!draft) return { ok: false, error: "Only a monthly draft can be changed here." };

  const address = validateBillingAddress(input.billingAddressText, input.billingPostcode);
  if (!address.ok) return { ok: false, error: "Some of that could not be saved.", errors: address.errors };

  try {
    await db.batch([
      lockInvoice(db, invoiceId),
      requireInvoiceState(db, invoiceId, { status: "draft", revision: draft.revision }),
      db
        .update(customers)
        .set({ billingAddressLines: address.address.lines, billingPostcode: address.address.postcode, updatedAt: new Date() })
        .where(eq(customers.id, draft.payerId)),
      db.update(invoices).set({ revision: draft.revision + 1, updatedAt: new Date() }).where(eq(invoices.id, invoiceId)),
    ] as unknown as Parameters<typeof db.batch>[0]);
  } catch {
    return { ok: false, error: CHANGED };
  }

  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind: "invoice.edited",
    subjectType: "invoice",
    subjectId: invoiceId,
    detail: { billingAddress: true },
  });
  return { ok: true, message: "Billing address saved." };
}

export type MonthlyDraftToCheck = {
  id: string;
  agentOrganisationId: string | null;
  payerId: string;
  periodStart: string;
  subtotalPence: number;
  vatPence: number;
  totalPence: number;
  lines: { jobId: string | null; remedialId: string | null; description: string; quantity: number; unitPricePence: number; totalPence: number }[];
};

/**
 * Why a monthly draft may not be issued **now**, read afresh from the jobs. Empty means it may.
 *
 * The draft was derived from the jobs when it was prepared. This derives it again and refuses any difference, so a
 * job changed, held, moved to another payer or billed elsewhere in the meantime cannot reach an issued invoice.
 */
export async function monthlyDraftProblems(draft: MonthlyDraftToCheck, now: Date = new Date()): Promise<string[]> {
  const db = getDb();
  if (!db) return [NO_DATABASE];

  const period = billingMonth(draft.periodStart.slice(0, 7));
  if (!period) return ["This draft has no readable billing period."];
  const problems: string[] = [];
  if (!isMonthClosed(period, now)) problems.push(`${monthLabel(period.month)} has not ended.`);

  const [account] = await db
    .select({ cycle: agentOrganisations.billingCycle })
    .from(agentOrganisations)
    .where(eq(agentOrganisations.id, draft.agentOrganisationId ?? "00000000-0000-0000-0000-000000000000"))
    .limit(1);
  if (account?.cycle !== "monthly") problems.push("The agency is no longer set to monthly billing.");

  const [payer] = await db
    .select({ isActive: customers.isActive, type: customers.type, organisationId: customers.agentOrganisationId })
    .from(customers)
    .where(eq(customers.id, draft.payerId))
    .limit(1);
  if (!payer?.isActive || payer.type !== "letting_agent" || payer.organisationId !== draft.agentOrganisationId) {
    problems.push("The payer is no longer this agency's active payer record.");
  }

  // One line per job; approved further work is on lines of its own, checked against its item in `further-work.ts`.
  const jobLines = draft.lines.filter((l) => l.remedialId === null);
  if (draft.lines.length > MAX_MONTHLY_JOBS) {
    const unit = jobLines.length === draft.lines.length ? "jobs" : "lines";
    problems.push(`One monthly invoice holds at most ${MAX_MONTHLY_JOBS} ${unit}. Take some off, or discard it and prepare it again.`);
  }

  const jobIds = jobLines.map((l) => l.jobId).filter((id): id is string => id !== null);
  const claims = await db.select({ jobId: invoiceJobs.jobId }).from(invoiceJobs).where(eq(invoiceJobs.invoiceId, draft.id));
  if (
    jobIds.length !== jobLines.length ||
    draft.lines.some((l) => l.jobId === null || !jobIds.includes(l.jobId)) ||
    new Set(jobIds).size !== jobIds.length ||
    claims.length !== jobIds.length ||
    claims.some((c) => !jobIds.includes(c.jobId))
  ) {
    problems.push("The draft's items do not match the jobs it holds. Discard it and prepare it again.");
    return problems;
  }

  const rows: JobRow[] = jobIds.length === 0 ? [] : await db.select(jobColumns).from(jobs).where(inArray(jobs.id, jobIds));
  const [holds, links] = await Promise.all([activeHolds(db), liveInvoicesForJobs(db, jobIds)]);

  for (const line of jobLines) {
    const job = rows.find((r) => r.id === line.jobId);
    if (!job) {
      problems.push("A job on this draft no longer exists.");
      continue;
    }
    const say = (text: string) => problems.push(`${job.reference}: ${text}`);
    if (links.some((l) => l.jobId === job.id && l.invoiceId !== draft.id)) say("is also on another invoice. Remove it from this draft.");
    const hold = holdOn(holds, job);
    if (hold) say(`has a billing hold (${hold.reason}). Release the hold or remove the job.`);
    const inPeriod = job.completedAt !== null && job.completedAt >= period.start && job.completedAt < period.end;
    if (
      job.lifecycleStatus !== "completed" ||
      !inPeriod ||
      job.billingCustomerId !== draft.payerId ||
      job.agentOrganisationId !== draft.agentOrganisationId
    ) {
      say("no longer belongs on this invoice. Remove it from the draft.");
      continue;
    }
    const expected = monthlyLineFor({ ...job, completedAt: job.completedAt as Date });
    if (
      !expected.ok ||
      expected.description !== line.description ||
      expected.pricePence !== line.unitPricePence ||
      line.quantity !== 1 ||
      line.totalPence !== line.unitPricePence
    ) {
      say("has changed since the draft was prepared. Discard the draft and prepare it again.");
      continue;
    }
    // Its further work is printed under the same address and date.
    const last = (text: string) => text.split("\n").at(-1);
    if (draft.lines.some((l) => l.remedialId !== null && l.jobId === job.id && !(l.description.startsWith(`${expected.address}\n`) && last(l.description) === last(expected.description)))) {
      say("has further work printed with an older address. Take that work off the draft and add it again.");
    }
  }

  const subtotal = subtotalOf(draft.lines);
  const totals = invoiceTotals(subtotal, await getVatPosition());
  if (draft.subtotalPence !== subtotal || draft.vatPence !== totals.vatPence || draft.totalPence !== totals.totalPence) {
    problems.push("The totals are out of date. Discard the draft and prepare it again.");
  }
  return problems;
}
