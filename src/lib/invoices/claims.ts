import "server-only";

import { and, eq, inArray, ne, sql, type SQL } from "drizzle-orm";

import type { getDb } from "@/lib/db/client";
import { invoiceJobs, invoiceLines, invoiceRemedials, invoices, remedials } from "@/lib/db/schema";

/**
 * "Has this job been billed?", answered in one place.
 *
 * `invoice_job` is the guarantee: its primary key stops two live invoices holding one job. The questions below also
 * read the older links (an invoice's own job, and its lines), so an invoice written without a claim, by the previous
 * build between a migration and a release, still counts.
 *
 * The SQL fragments name `"job"` literally and are for queries over the `job` table. A Drizzle column reference is
 * written without its table in a select list, which inside a subquery would silently bind to the wrong table.
 */

type Db = NonNullable<ReturnType<typeof getDb>>;

const linkedAs = (invoice: string) => sql.raw(`(
  ${invoice}.primary_job_id = "job"."id"
  or exists (select 1 from invoice_line cl where cl.invoice_id = ${invoice}.id and cl.job_id = "job"."id")
  or exists (select 1 from invoice_job cc where cc.invoice_id = ${invoice}.id and cc.job_id = "job"."id")
)`);

const LINKED = linkedAs("ci");

/** For joining `invoice` to the `job` rows it charges, by the same rule. Says nothing about the invoice's status. */
export const INVOICE_CHARGES_JOB = linkedAs('"invoice"');

/** A draft, issued, sent or paid invoice charges this job. A voided one does not. */
export function jobOnLiveInvoice(): SQL<boolean> {
  return sql<boolean>`exists (select 1 from invoice ci where ci.status <> 'void' and ${LINKED})`;
}

/** An invoice that has actually been issued charges this job. */
export function jobOnIssuedInvoice(): SQL<boolean> {
  return sql<boolean>`exists (select 1 from invoice ci where ci.status in ('issued', 'sent', 'paid') and ${LINKED})`;
}

/** An issued invoice charges this job and has not been paid. */
export function jobOnUnpaidInvoice(): SQL<boolean> {
  return sql<boolean>`exists (select 1 from invoice ci where ci.status in ('issued', 'sent') and ${LINKED})`;
}

/**
 * This job is invoiced monthly: its payer is its own agency's payer record, and the office has put that agency on
 * monthly billing. A landlord-paid job never matches, whatever the agency's setting.
 */
export function jobBilledMonthly(): SQL<boolean> {
  return sql<boolean>`exists (
    select 1 from agent_organisation mo
      join customer mc on mc.agent_organisation_id = mo.id
     where mo.id = "job"."agent_organisation_id"
       and mo.billing_cycle = 'monthly'
       and mc.id = "job"."billing_customer_id"
       and mc.type = 'letting_agent'
  )`;
}

export type JobInvoiceLink = {
  jobId: string;
  invoiceId: string;
  status: string;
  periodStart: string | null;
  payerId: string;
};

/** Every live invoice that charges any of these jobs, by any of the three links. */
export async function liveInvoicesForJobs(db: Db, jobIds: readonly string[]): Promise<JobInvoiceLink[]> {
  if (jobIds.length === 0) return [];
  const ids = [...jobIds];
  const columns = { invoiceId: invoices.id, status: invoices.status, periodStart: invoices.periodStart, payerId: invoices.billingCustomerId };
  const [claimed, primary, lined] = await Promise.all([
    db
      .select({ jobId: invoiceJobs.jobId, ...columns })
      .from(invoiceJobs)
      .innerJoin(invoices, eq(invoices.id, invoiceJobs.invoiceId))
      .where(and(inArray(invoiceJobs.jobId, ids), ne(invoices.status, "void"))),
    db
      .select({ jobId: invoices.primaryJobId, ...columns })
      .from(invoices)
      .where(and(inArray(invoices.primaryJobId, ids), ne(invoices.status, "void"))),
    db
      .select({ jobId: invoiceLines.jobId, ...columns })
      .from(invoiceLines)
      .innerJoin(invoices, eq(invoices.id, invoiceLines.invoiceId))
      .where(and(inArray(invoiceLines.jobId, ids), ne(invoices.status, "void"))),
  ]);
  const found = new Map<string, JobInvoiceLink>();
  for (const row of [...claimed, ...primary, ...lined]) {
    if (row.jobId) found.set(`${row.jobId}:${row.invoiceId}`, { ...row, jobId: row.jobId });
  }
  return [...found.values()];
}

// ---------------------------------------------------------------------------
// Writing to an invoice safely
// ---------------------------------------------------------------------------

/**
 * Clears a claim left behind by a voided invoice, in the transaction that claims the job again. Voiding releases
 * claims itself; this covers an invoice voided by a build that predates the claims table (between a migration and a
 * release, or after a rollback), which would otherwise keep its jobs from ever being billed again.
 */
export function releaseVoidedClaims(db: Db, jobIds: readonly string[]) {
  return db
    .delete(invoiceJobs)
    .where(
      and(
        inArray(invoiceJobs.jobId, [...jobIds]),
        sql`exists (select 1 from invoice vi where vi.id = "invoice_job"."invoice_id" and vi.status = 'void')`,
      ),
    );
}

/** The same for further work: a claim an earlier build left on an invoice it voided. */
export function releaseVoidedRemedialClaims(db: Db, jobIds: readonly string[]) {
  return db
    .delete(invoiceRemedials)
    .where(
      and(
        inArray(invoiceRemedials.remedialId, db.select({ id: remedials.id }).from(remedials).where(inArray(remedials.jobId, [...jobIds]))),
        sql`exists (select 1 from invoice vi where vi.id = "invoice_remedial"."invoice_id" and vi.status = 'void')`,
      ),
    );
}

/** First statement of a batch that changes an invoice: concurrent changes to the same one queue behind it. */
export function lockInvoice(db: Db, invoiceId: string) {
  return db.select({ id: invoices.id }).from(invoices).where(eq(invoices.id, invoiceId)).for("update");
}

/**
 * Second statement: the batch goes no further unless the invoice is still as the caller saw it. A batch cannot branch,
 * and an update that matches nothing does not stop the statements beside it, so this divides by the number of
 * matching rows: none is an error, and the whole transaction is rolled back.
 */
export function requireInvoiceState(db: Db, invoiceId: string, expected: { status: "draft"; revision?: number }) {
  return db
    .select({ unchanged: sql<number>`1 / count(*)::int` })
    .from(invoices)
    .where(
      and(
        eq(invoices.id, invoiceId),
        eq(invoices.status, expected.status),
        expected.revision === undefined ? undefined : eq(invoices.revision, expected.revision),
      ),
    );
}

/**
 * Whether money has ever been recorded against an invoice: marked paid by hand, or any provider payment row, whatever
 * its refund or dispute state. An invoice with that history is never voided through the ordinary void, because voiding
 * releases its jobs for billing again and the money would then have been taken for work billed twice.
 */
export const PAID_VOID_REFUSAL =
  "This invoice has payment history, so it cannot be voided here. Voiding would release its jobs to be invoiced again. " +
  "A correction to a paid, refunded or disputed invoice needs a separate, supported process that has not been built; " +
  "leave the invoice as it is and deal with the money outside this system.";

export function invoiceHasPaymentHistory(db: Db, invoiceId: string) {
  return db
    .select({
      has: sql<boolean>`(i.status = 'paid' or i.paid_at is not null or exists (select 1 from "payment" p where p.invoice_id = i.id))`,
    })
    .from(sql`invoice i`)
    .where(sql`i.id = ${invoiceId}`);
}
