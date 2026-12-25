import "server-only";

import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { recordAudit } from "@/lib/audit/record";
import { assertCan } from "@/lib/auth/roles";
import type { Session } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { activities, appUsers, customers, invoiceLines, invoiceRemedials, invoices, jobs, remedials } from "@/lib/db/schema";
import { remedialState } from "@/lib/jobs/remedial";
import { askedAgainId } from "@/lib/jobs/remedial-again";
import { invoiceTotals } from "@/lib/settings/business-identity";
import { getVatPosition } from "@/lib/settings/store";
import { liveInvoicesForJobs, lockInvoice, releaseVoidedRemedialClaims, requireInvoiceState } from "./claims";
import {
  furtherWorkBilling,
  furtherWorkVerdict,
  needsOfficeInvoice,
  isPayerBasis,
  type FurtherWorkFacts,
  type FurtherWorkVerdict,
  type PayerBasis,
  type PayerStanding,
} from "./further-work-model";
import type { InvoiceResult } from "./invoices";
import { MAX_LINES, subtotalOf } from "./model";
import { MAX_MONTHLY_JOBS, monthlyFurtherWorkDescription } from "./monthly-model";

/**
 * Charging approved further work.
 *
 * - **At the approved figure or not at all.** The amount is read from the item, never from a form, and is checked
 *   against the item again when the invoice is issued.
 * - **Once.** `invoice_remedial` holds an item to one live invoice by its primary key, as `invoice_job` does a job.
 * - **On a draft, for a person.** Nothing here touches an invoice that has been issued, and automatic invoicing
 *   leaves a job with further work to the office (`jobNeedsOfficeInvoice`).
 */

/**
 * The office's record that a payer agreed to one item at one amount. Kept in the job's own history, which nothing
 * edits or deletes, so it needs no table and cannot be mistaken for a price, a charge or a general permission.
 */
export const PAYER_AGREED = "remedial.payer_agreed";

type Db = NonNullable<ReturnType<typeof getDb>>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_FOUND = "That invoice could not be found.";
const ITEM_NOT_FOUND = "That item could not be found on this invoice’s jobs.";
const NOT_A_DRAFT = "That invoice has been issued, so nothing can be added to it or taken off it.";
const CHANGED = "That draft changed a moment ago. Reload the page and check it again.";

export type FurtherWorkItem = FurtherWorkFacts & {
  id: string;
  /** Who would be charged: the payer on the item's invoice, else on its job's, else the one the job was booked with. */
  payerId: string;
  jobId: string;
  /** Its place on the job, as the job page numbers it. */
  number: number;
  verdict: FurtherWorkVerdict;
  /** The live invoice charging it. A voided one does not count. */
  claim: { invoiceId: string; status: string; number: string | null } | null;
};

/** Every item on these jobs, billable or not, oldest first. Throws when it cannot be read: "none" must mean none. */
export async function furtherWorkForJobs(db: Db, jobIds: readonly string[]): Promise<FurtherWorkItem[]> {
  if (jobIds.length === 0) return [];
  const approver = alias(appUsers, "approver");
  const completer = alias(appUsers, "completer");
  const rows = await db
    .select({
      item: remedials,
      agentOrganisationId: jobs.agentOrganisationId,
      jobCustomerId: jobs.customerId,
      jobPayerId: jobs.billingCustomerId,
      claimPayerId: invoices.billingCustomerId,
      approvedByName: approver.name,
      completedByName: completer.name,
      invoiceId: invoices.id,
      invoiceStatus: invoices.status,
      invoiceNumber: invoices.number,
    })
    .from(remedials)
    .innerJoin(jobs, eq(jobs.id, remedials.jobId))
    .leftJoin(approver, eq(approver.id, remedials.approvedBy))
    .leftJoin(completer, eq(completer.id, remedials.completedBy))
    .leftJoin(invoiceRemedials, eq(invoiceRemedials.remedialId, remedials.id))
    .leftJoin(invoices, and(eq(invoices.id, invoiceRemedials.invoiceId), ne(invoices.status, "void")))
    .where(inArray(remedials.jobId, [...jobIds]))
    .orderBy(asc(remedials.createdAt), asc(remedials.id));

  const [live, agreements] = await Promise.all([
    liveInvoicesForJobs(db, jobIds),
    db
      .select({ jobId: activities.jobId, detail: activities.detail })
      .from(activities)
      .where(and(inArray(activities.jobId, [...jobIds]), eq(activities.kind, PAYER_AGREED)))
      .orderBy(asc(activities.createdAt)),
  ]);
  const payerOfJob = new Map(live.map((link) => [link.jobId, link.payerId]));
  const payerIds = [...new Set(rows.map((row) => row.claimPayerId ?? payerOfJob.get(row.item.jobId) ?? row.jobPayerId))];
  const payers = new Map(
    payerIds.length === 0
      ? []
      : (await db.select({ id: customers.id, name: customers.name, company: customers.company, type: customers.type, organisationId: customers.agentOrganisationId }).from(customers).where(inArray(customers.id, payerIds))).map((row) => [row.id, row]),
  );
  /* The same question `requireFurtherWorkUnchanged` asks in the final write. Change them together. */
  const standing = (row: (typeof rows)[number], payerId: string): PayerStanding => {
    const payer = payers.get(payerId);
    const isApprover = row.agentOrganisationId === null ? payerId === row.jobCustomerId : payer?.type === "letting_agent" && payer.organisationId === row.agentOrganisationId;
    if (isApprover) return { kind: "approver" };
    const payerName = payer?.company ?? payer?.name ?? "somebody whose record is missing";
    const agreed = agreements
      .map((entry) => entry.detail as Record<string, unknown> | null)
      .findLast((d) => d?.remedialId === row.item.id && d.payerId === payerId && d.pence === row.item.estimatedCostPence && isPayerBasis(d.basis));
    return agreed
      ? { kind: "agreed", payerName, basis: agreed.basis as PayerBasis, givenBy: String(agreed.givenBy), givenOn: String(agreed.givenOn) }
      : { kind: "unconfirmed", payerName };
  };

  const ids = new Set(rows.map((row) => row.item.id));
  const counted = new Map<string, number>();
  return rows.map((row) => {
    const { item, agentOrganisationId, approvedByName, completedByName, invoiceId, invoiceStatus, invoiceNumber } = row;
    const payerId = row.claimPayerId ?? payerOfJob.get(item.jobId) ?? row.jobPayerId;
    const number = (counted.get(item.jobId) ?? 0) + 1;
    counted.set(item.jobId, number);
    const facts: FurtherWorkFacts = {
      payer: standing(row, payerId),
      state: remedialState(item),
      description: item.description,
      approvedPence: item.estimatedCostPence,
      approvedAt: item.approvedAt,
      approvedByName,
      completedAt: item.completedAt,
      completedByName,
      isAgency: agentOrganisationId !== null,
      askedAgain: ids.has(askedAgainId(item.id)),
    };
    return {
      ...facts,
      id: item.id,
      payerId,
      jobId: item.jobId,
      number,
      verdict: furtherWorkVerdict(facts),
      claim: invoiceId && invoiceStatus ? { invoiceId, status: invoiceStatus, number: invoiceNumber } : null,
    };
  });
}

export type FurtherWorkLine = { remedialId: string; jobId: string; description: string; pence: number };

/** What a new draft for these jobs would add: billable, and on no live invoice. */
export function unchargedLines(items: readonly FurtherWorkItem[]): FurtherWorkLine[] {
  return items.flatMap((item) =>
    item.verdict.billable && !item.claim
      ? [{ remedialId: item.id, jobId: item.jobId, description: item.verdict.description, pence: item.verdict.pence }]
      : [],
  );
}

export type JobItemBilling = { text: string; payerId: string; payer: PayerStanding };

/** For the job page: where each item stands with the invoice, and whether its payer has agreed, by item id. */
export async function furtherWorkOnJob(db: Db, jobId: string): Promise<Map<string, JobItemBilling>> {
  const [items, live] = await Promise.all([furtherWorkForJobs(db, [jobId]), liveInvoicesForJobs(db, [jobId])]);
  return new Map(items.map((item) => [item.id, { text: furtherWorkBilling({ verdict: item.verdict, claim: item.claim, jobInvoice: live[0] ?? null }), payerId: item.payerId, payer: item.payer }]));
}

/** For automatic invoicing: whether this job has further work that a person has to look at before it is invoiced. */
export async function jobNeedsOfficeInvoice(db: Db, jobId: string): Promise<boolean> {
  return (await furtherWorkForJobs(db, [jobId])).some((item) => needsOfficeInvoice(item.verdict));
}

/** Approved work that was done but is not on the invoice its job was issued on. Null when it could not be read. */
export async function furtherWorkLeftBehind(limit = 100) {
  const db = getDb();
  if (!db) return null;
  try {
    const found = await db
      .selectDistinct({ jobId: remedials.jobId })
      .from(remedials)
      .where(
        and(
          eq(remedials.status, "completed"),
          eq(remedials.completedOnVisit, false),
          sql`not exists (select 1 from invoice_remedial c join invoice ci on ci.id = c.invoice_id where c.remedial_id = "remedial"."id" and ci.status <> 'void')`,
          sql`exists (select 1 from invoice_job ij join invoice i on i.id = ij.invoice_id where ij.job_id = "remedial"."job_id" and i.status in ('issued', 'sent', 'paid'))`,
        ),
      )
      .limit(limit);
    const jobIds = found.map((row) => row.jobId);
    if (jobIds.length === 0) return [];
    const [items, references] = await Promise.all([
      furtherWorkForJobs(db, jobIds),
      db.select({ id: jobs.id, reference: jobs.reference }).from(jobs).where(inArray(jobs.id, jobIds)),
    ]);
    const nameOf = new Map(references.map((row) => [row.id, row.reference]));
    return items
      .filter((item) => item.state === "done" && !item.claim)
      .map((item) => ({ id: item.id, jobId: item.jobId, reference: nameOf.get(item.jobId) ?? "Job", description: item.description, pence: item.approvedPence }));
  } catch {
    return null;
  }
}

/** Every further-work item on one invoice's jobs, for its page. Null when it could not be read. */
export async function furtherWorkForInvoice(session: Session, jobIds: readonly string[]): Promise<FurtherWorkItem[] | null> {
  assertCan(session.user.role, "invoice:read");
  const db = getDb();
  if (!db || session.scope.kind !== "all") return null;
  try {
    return await furtherWorkForJobs(db, [...new Set(jobIds)]);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Before issue
// ---------------------------------------------------------------------------

type ChargedLine = { jobId: string | null; remedialId: string | null; description: string; quantity: number; unitPricePence: number; totalPence: number };

/** Why a draft's further work may not be issued now, read afresh from the items. Empty means it may. */
export async function furtherWorkProblems(invoice: { id: string; lines: readonly ChargedLine[] }): Promise<string[]> {
  const db = getDb();
  if (!db) return ["The database is not available."];
  const lines = invoice.lines.filter((line) => line.remedialId !== null);
  const claims = await db.select({ id: invoiceRemedials.remedialId }).from(invoiceRemedials).where(eq(invoiceRemedials.invoiceId, invoice.id));
  if (lines.length === 0 && claims.length === 0) return [];

  const held = new Set(claims.map((claim) => claim.id));
  if (held.size !== lines.length || lines.some((line) => !held.has(line.remedialId!))) {
    return ["The further work on this draft does not match what it holds. Discard the draft and prepare it again."];
  }

  const items = await furtherWorkForJobs(db, lines.flatMap((line) => (line.jobId ? [line.jobId] : [])));
  return lines.flatMap((line) => {
    const item = items.find((i) => i.id === line.remedialId && i.jobId === line.jobId);
    if (!item) return ["Some further work on this draft no longer belongs to its job. Take it off the draft."];
    const { verdict } = item;
    if (!verdict.billable) return [`Further work “${item.description}” can no longer be charged: ${verdict.reason} Take it off the draft.`];
    if (line.quantity !== 1 || line.unitPricePence !== verdict.pence || line.totalPence !== verdict.pence) {
      return [`Further work “${item.description}” is not at the amount that was approved. Take it off the draft and add it again.`];
    }
    if (!line.description.includes(verdict.description)) {
      return [`Further work “${item.description}” is not described as it was approved. Take it off the draft and add it again.`];
    }
    return [];
  });
}

/**
 * The same check as a statement of the batch that issues: it divides by nought, and nothing is issued, unless every
 * further-work line is still done, at its approved figure, and held by this invoice.
 */
export function requireFurtherWorkUnchanged(db: Db, invoiceId: string) {
  return db
    .select({
      unchanged: sql<number>`1 / (case when exists (
        select 1 from invoice_line l
          left join remedial r on r.id = l.remedial_id
          left join invoice_remedial c on c.remedial_id = l.remedial_id and c.invoice_id = l.invoice_id
          join invoice i on i.id = l.invoice_id
          left join job j on j.id = r.job_id
          left join customer p on p.id = i.billing_customer_id
         where l.invoice_id = ${invoiceId}::uuid and l.remedial_id is not null
           and (c.remedial_id is null or r.status <> 'completed' or r.completed_on_visit or r.approved_at is null
                or l.quantity <> 1 or r.estimated_cost_pence is distinct from l.total_pence
                or not coalesce(
                  case when j.agent_organisation_id is null then i.billing_customer_id = j.customer_id
                       else p.type = 'letting_agent' and p.agent_organisation_id = j.agent_organisation_id end, false)
                   and not exists (select 1 from activity a where a.job_id = j.id and a.kind = ${PAYER_AGREED}
                        and a.detail->>'remedialId' = r.id::text and a.detail->>'payerId' = i.billing_customer_id::text
                        and a.detail->>'pence' = r.estimated_cost_pence::text))
      ) then 0 else 1 end)`,
    })
    .from(invoices)
    .where(eq(invoices.id, invoiceId));
}

// ---------------------------------------------------------------------------
// The office, on a draft
// ---------------------------------------------------------------------------

async function draftWithLines(db: Db, invoiceId: string) {
  const [invoice] = await db
    .select({ id: invoices.id, status: invoices.status, revision: invoices.revision, periodStart: invoices.periodStart })
    .from(invoices)
    .where(eq(invoices.id, invoiceId))
    .limit(1);
  if (!invoice) return null;
  const lines = await db
    .select({ jobId: invoiceLines.jobId, remedialId: invoiceLines.remedialId, description: invoiceLines.description, totalPence: invoiceLines.totalPence, sortOrder: invoiceLines.sortOrder })
    .from(invoiceLines)
    .where(eq(invoiceLines.invoiceId, invoiceId))
    .orderBy(asc(invoiceLines.sortOrder), asc(invoiceLines.id));
  return { ...invoice, lines };
}

async function totalsFor(revision: number, lines: readonly { totalPence: number }[]) {
  const totals = invoiceTotals(subtotalOf(lines), await getVatPosition());
  return {
    subtotalPence: totals.subtotalPence,
    vatPence: totals.vatPence,
    totalPence: totals.totalPence,
    vatRegistered: totals.vatRegistered,
    vatNumber: totals.vatNumber,
    revision: revision + 1,
    updatedAt: new Date(),
  };
}

type Input = { session: Session; invoiceId: string; remedialId: string };

async function openDraft({ session, invoiceId, remedialId }: Input) {
  assertCan(session.user.role, "invoice:write");
  const refused = (error: string) => ({ ok: false as const, error });
  if (session.scope.kind !== "all") return refused(NOT_FOUND);
  const db = getDb();
  if (!db) return refused("The database is not available.");
  if (!UUID.test(invoiceId)) return refused(NOT_FOUND);
  if (!UUID.test(remedialId)) return refused(ITEM_NOT_FOUND);
  const draft = await draftWithLines(db, invoiceId);
  if (!draft) return refused(NOT_FOUND);
  if (draft.status !== "draft") return refused(NOT_A_DRAFT);
  return { ok: true as const, db, draft };
}

async function audit(input: Input, kind: string, pence: number, totalPence: number) {
  await recordAudit({
    actorUserId: input.session.user.id,
    actorDescription: input.session.user.email,
    kind,
    subjectType: "invoice",
    subjectId: input.invoiceId,
    detail: { remedialId: input.remedialId, pence, totalPence },
  });
}

/** Puts one piece of approved, finished work on a draft that already charges its job. */
export async function addFurtherWork(input: Input): Promise<InvoiceResult> {
  const found = await openDraft(input);
  if (!found.ok) return found;
  const { db, draft } = found;
  const { invoiceId, remedialId } = input;

  if (draft.lines.some((line) => line.remedialId === remedialId)) return { ok: true, message: "That is already on the draft." };
  const [owner] = await db.select({ jobId: remedials.jobId }).from(remedials).where(eq(remedials.id, remedialId)).limit(1);
  const job = draft.lines.find((line) => line.jobId === owner?.jobId && line.remedialId === null);
  if (!owner || !job) return { ok: false, error: ITEM_NOT_FOUND };

  const item = (await furtherWorkForJobs(db, [owner.jobId])).find((i) => i.id === remedialId);
  if (!item) return { ok: false, error: ITEM_NOT_FOUND };
  if (!item.verdict.billable) return { ok: false, error: `That cannot be charged here. ${item.verdict.reason}` };
  if (item.claim) return { ok: false, error: "That is already charged on another invoice." };
  const room = draft.periodStart ? MAX_MONTHLY_JOBS : MAX_LINES;
  if (draft.lines.length >= room) return { ok: false, error: `This invoice already has ${draft.lines.length} lines, which is the most it takes.` };

  const { pence } = item.verdict;
  let description = item.verdict.description;
  if (draft.periodStart) {
    const written = monthlyFurtherWorkDescription(job.description, item.verdict.description);
    if (!written) return { ok: false, error: "The job’s own item on this draft could not be read. Discard the draft and prepare it again." };
    description = written;
  }
  // Straight after the last line of its own job.
  const after = Math.max(...draft.lines.filter((line) => line.jobId === owner.jobId).map((line) => line.sortOrder));
  const totals = await totalsFor(draft.revision, [...draft.lines, { totalPence: pence }]);

  try {
    await db.batch([
      lockInvoice(db, invoiceId),
      requireInvoiceState(db, invoiceId, { status: "draft", revision: draft.revision }),
      releaseVoidedRemedialClaims(db, [owner.jobId]),
      // The claim: refused by its primary key if another live invoice took this item a moment ago.
      db.insert(invoiceRemedials).values({ remedialId, invoiceId }),
      db.update(invoiceLines).set({ sortOrder: sql`${invoiceLines.sortOrder} + 1` }).where(and(eq(invoiceLines.invoiceId, invoiceId), sql`${invoiceLines.sortOrder} > ${after}`)),
      db.insert(invoiceLines).values({ invoiceId, jobId: owner.jobId, remedialId, description, quantity: 1, unitPricePence: pence, totalPence: pence, sortOrder: after + 1 }),
      db.update(invoices).set(totals).where(eq(invoices.id, invoiceId)),
    ] as unknown as Parameters<typeof db.batch>[0]);
  } catch {
    return { ok: false, error: CHANGED };
  }
  await audit(input, "invoice.further_work_added", pence, totals.totalPence);
  return { ok: true, message: "Added to the draft at the amount that was approved." };
}

/** Takes one piece of further work off a draft, whole. It is then free to be charged later. */
export async function removeFurtherWork(input: Input): Promise<InvoiceResult> {
  const found = await openDraft(input);
  if (!found.ok) return found;
  const { db, draft } = found;
  const { invoiceId, remedialId } = input;

  const line = draft.lines.find((l) => l.remedialId === remedialId);
  if (!line) return { ok: false, error: "That is not on this draft." };
  const remaining = draft.lines.filter((l) => l !== line);
  if (remaining.length === 0) return { ok: false, error: "That is the only line on this draft. Discard the draft instead." };
  const totals = await totalsFor(draft.revision, remaining);

  try {
    await db.batch([
      lockInvoice(db, invoiceId),
      requireInvoiceState(db, invoiceId, { status: "draft", revision: draft.revision }),
      db.delete(invoiceLines).where(and(eq(invoiceLines.invoiceId, invoiceId), eq(invoiceLines.remedialId, remedialId))),
      db.delete(invoiceRemedials).where(and(eq(invoiceRemedials.invoiceId, invoiceId), eq(invoiceRemedials.remedialId, remedialId))),
      db.update(invoices).set(totals).where(eq(invoices.id, invoiceId)),
    ] as unknown as Parameters<typeof db.batch>[0]);
  } catch {
    return { ok: false, error: CHANGED };
  }
  await audit(input, "invoice.further_work_removed", line.totalPence, totals.totalPence);
  return { ok: true, message: "Taken off the draft. It has not been charged." };
}

// ---------------------------------------------------------------------------
// Somebody other than the approver is paying
// ---------------------------------------------------------------------------

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Writes down that whoever will be invoiced agreed to pay for one approved item.
 *
 * It holds for that payer and that amount only. It puts nothing on an invoice, changes no price, and an item whose
 * invoice has gone out is past it.
 */
export async function recordPayerAgreement(input: {
  session: Session;
  remedialId: string;
  /** What the page was showing. Compared, never believed. */
  payerId: unknown;
  shownPence: unknown;
  basis: unknown;
  givenBy: unknown;
  givenOn: unknown;
  /** Where the evidence is: "email of 3 January", "signed terms, page 2". */
  evidence: unknown;
  today: string;
}): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const { session, remedialId } = input;
  assertCan(session.user.role, "invoice:write");
  const refused = (error: string) => ({ ok: false as const, error });
  if (session.scope.kind !== "all") return refused("That item could not be found.");
  const db = getDb();
  if (!db) return refused("The database is not available.");
  if (!UUID.test(remedialId)) return refused("That item could not be found.");

  const text = (value: unknown) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "");
  const [givenBy, evidence, givenOn] = [text(input.givenBy), text(input.evidence), text(input.givenOn)];
  if (!isPayerBasis(input.basis)) return refused("Choose what you were shown.");
  if (givenBy.length < 2 || givenBy.length > 80) return refused("Give the name of the person who agreed.");
  if (!DAY.test(givenOn) || Number.isNaN(Date.parse(givenOn)) || givenOn > input.today) return refused("Enter the day they agreed. It cannot be in the future.");
  if (evidence.length < 3 || evidence.length > 200) return refused("Say where the evidence is, in up to 200 characters.");

  const [owner] = await db
    .select({ jobId: remedials.jobId, reference: jobs.reference, propertyId: jobs.propertyId, organisationId: jobs.agentOrganisationId })
    .from(remedials)
    .innerJoin(jobs, eq(jobs.id, remedials.jobId))
    .where(eq(remedials.id, remedialId))
    .limit(1);
  const item = owner && (await furtherWorkForJobs(db, [owner.jobId])).find((i) => i.id === remedialId);
  if (!owner || !item) return refused("That item could not be found.");
  if (item.state !== "approved" && item.state !== "done") return refused("Only work that has been approved can have a payer’s agreement recorded.");
  if (item.payer.kind === "approver") return refused("Whoever approved this is also paying for it, so nothing more is needed.");
  if (item.payerId !== input.payerId || String(item.approvedPence) !== input.shownPence) return refused("The payer or the amount changed since this page was opened. Reload it and check again.");
  if (item.payer.kind === "agreed") return { ok: true, message: "That is already recorded." };

  await db.insert(activities).values({
    jobId: owner.jobId,
    propertyId: owner.propertyId,
    agentOrganisationId: owner.organisationId,
    kind: PAYER_AGREED,
    actor: `user:${session.user.id}`,
    detail: { remedialId, item: item.number, payerId: item.payerId, pence: item.approvedPence, basis: input.basis, givenBy, givenOn, evidence },
  });
  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind: PAYER_AGREED,
    subjectType: "remedial",
    subjectId: remedialId,
    detail: { reference: owner.reference, item: item.number, payerId: item.payerId, pence: item.approvedPence, basis: input.basis },
  });
  return { ok: true, message: `Recorded. ${item.state === "done" ? "It can now be charged." : "It can be charged once it is marked as done."}` };
}
