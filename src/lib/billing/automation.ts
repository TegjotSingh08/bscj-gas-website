import "server-only";

import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";

import { recordAudit } from "@/lib/audit/record";
import { getDb } from "@/lib/db/client";
import {
  activities,
  customers,
  invoiceLines,
  invoices,
  jobs,
  outboundEmails,
  properties,
} from "@/lib/db/schema";
import {
  createInvoiceDraftAs,
  invoiceConfiguration,
  issueInvoiceAs,
  SYSTEM_ACTOR,
  type Actor,
} from "@/lib/invoices/invoices";
import { jobNeedsOfficeInvoice } from "@/lib/invoices/further-work";
import { jobBilledMonthly, jobOnLiveInvoice, liveInvoicesForJobs } from "@/lib/invoices/claims";
import { hasBillingAddress, parseBillingAddress } from "@/lib/invoices/model";
import { monthlyBillingFor } from "@/lib/invoices/monthly";
import { invoiceRows, OUTBOX_KINDS } from "@/lib/notifications/kinds";
import { getBillingAutomation } from "@/lib/settings/store";
import {
  ATTENTION_CODES,
  jobAttentionKey,
  openAttention,
  resolveAttention,
} from "./attention";
import { activeHoldsFor } from "./holds";
import { categoryOf, type BillingAutomation, type BillingCategory } from "./settings";

/**
 * Automatic invoicing.
 *
 * **It uses the existing invoice, unchanged.** This module creates a draft with
 * `createInvoiceDraftAs`, issues it with `issueInvoiceAs` — the same code, the
 * same number sequence, the same PDF, the same blockers as an administrator
 * pressing the buttons — and queues the existing invoice email. It adds the
 * *decision* to do so, and refuses to do it unless every condition holds.
 *
 * **When it runs.** Only when a job is marked complete (`completeWork` calls
 * `autoInvoiceAfterCompletion`), and from the sweep retrying a job that was
 * completed *after* automation was switched on for its category and did not get
 * through. It never runs because an appointment's end time has passed, and it
 * never looks at a job completed before `enabledSince`: switching the feature
 * on does not touch history. Older jobs are invoiced only by the deliberate
 * action below, one selection at a time.
 *
 * **It never touches monthly billing.** A job billed monthly to its agency is
 * skipped: that invoice is prepared, reviewed and issued by a person.
 *
 * **It never charges further work.** A job with work approved and done, or done
 * on the visit, is left for the office with a reason, whoever pressed what.
 *
 * **It never decides anything commercial.** It does not choose who pays (the
 * job's own billing customer is used), does not set a price (the job's agreed
 * price is what is invoiced, and any difference stops it), and does not invent
 * a term (missing terms block it exactly as they block a person).
 *
 * **Nothing fails silently.** Every reason not to proceed that a person can fix
 * becomes an open attention row naming it; a deliberate hold is a stated
 * reason, not an error, and is shown rather than counted as a failure.
 */

export type AutoTrigger = "completion" | "sweep" | "older_job";

export type AutoInvoiceOutcome =
  | { status: "invoiced"; invoiceId: string; number: string; emailQueued: boolean }
  | {
      status: "skipped";
      reason:
        | "no_database"
        | "not_found"
        | "disabled"
        | "before_enabled"
        | "not_completed"
        | "held"
        | "billed_monthly"
        | "already_invoiced";
    }
  | { status: "attention"; code: string; detail: string };

type Db = NonNullable<ReturnType<typeof getDb>>;

const LIVE = ["draft", "issued", "sent", "paid"] as const;

const FIXABLE_KEYS = [
  ATTENTION_CODES.notReady,
  ATTENTION_CODES.priceChanged,
  ATTENTION_CODES.furtherWork,
  ATTENTION_CODES.draftExists,
  ATTENTION_CODES.automationFailed,
] as const;

async function resolveJobAttention(jobId: string): Promise<void> {
  for (const code of FIXABLE_KEYS) await resolveAttention(jobAttentionKey(jobId, code));
}

async function attention(
  jobId: string,
  code: (typeof FIXABLE_KEYS)[number],
  detail: string,
  error?: string,
): Promise<AutoInvoiceOutcome> {
  await openAttention({
    jobId,
    code,
    detail,
    dedupeKey: jobAttentionKey(jobId, code),
    error: error ?? null,
    countAttempt: code === ATTENTION_CODES.automationFailed,
  });
  return { status: "attention", code, detail };
}

export async function autoInvoiceJob(
  jobId: string,
  trigger: AutoTrigger,
  actor: Actor = SYSTEM_ACTOR,
): Promise<AutoInvoiceOutcome> {
  const db = getDb();
  if (!db) return { status: "skipped", reason: "no_database" };

  const [job] = await db
    .select({
      id: jobs.id,
      reference: jobs.reference,
      status: jobs.lifecycleStatus,
      completedAt: jobs.completedAt,
      agentOrganisationId: jobs.agentOrganisationId,
      billingCustomerId: jobs.billingCustomerId,
      propertyId: jobs.propertyId,
      priceTotalPence: jobs.priceTotalPence,
    })
    .from(jobs)
    .where(eq(jobs.id, jobId))
    .limit(1);
  if (!job) return { status: "skipped", reason: "not_found" };

  const automation = await getBillingAutomation();
  const category = categoryOf(job);
  const settings = automation[category];

  if (!settings.enabled) return { status: "skipped", reason: "disabled" };
  if (job.status !== "completed" || !job.completedAt) {
    return { status: "skipped", reason: "not_completed" };
  }
  if (
    trigger !== "older_job" &&
    (!settings.enabledSince || job.completedAt.getTime() < Date.parse(settings.enabledSince))
  ) {
    return { status: "skipped", reason: "before_enabled" };
  }

  const holds = await activeHoldsFor({
    jobId: job.id,
    organisationId: job.agentOrganisationId,
    customerId: job.billingCustomerId,
  });
  if (holds.length > 0) return { status: "skipped", reason: "held" };

  // -- What already exists ------------------------------------------------
  const existing = await db
    .select({
      id: invoices.id,
      status: invoices.status,
      number: invoices.number,
      createdBy: invoices.createdBy,
    })
    .from(invoices)
    .where(and(eq(invoices.primaryJobId, job.id), inArray(invoices.status, [...LIVE])))
    .limit(1);
  let live = existing[0] ?? null;

  if (live && live.status !== "draft") {
    // Already issued (by this module on an earlier pass, or by a person). The
    // only thing left that this module owns is the email.
    // One carrying further work was checked and issued by a person, so it is theirs to send.
    const [further] = await db
      .select({ id: invoiceLines.id })
      .from(invoiceLines)
      .where(and(eq(invoiceLines.invoiceId, live.id), isNotNull(invoiceLines.remedialId)))
      .limit(1);
    const queued = await queueEmailIfAutomated(db, job.id, live.id, live.createdBy === null && !further);
    if (queued !== "not_ours") await resolveJobAttention(job.id);
    return queued === "not_ours"
      ? { status: "skipped", reason: "already_invoiced" }
      : { status: "invoiced", invoiceId: live.id, number: live.number ?? "", emailQueued: queued === "queued" };
  }

  if (live && live.createdBy !== null && trigger !== "older_job") {
    return attention(
      job.id,
      ATTENTION_CODES.draftExists,
      "A draft invoice for this job was started by a person. Automatic invoicing has not touched it — finish or discard it.",
    );
  }

  // Billed once a month, by a person. Nothing is drafted, issued or queued here, and no warning is left open.
  if (await monthlyBillingFor(job.id)) {
    await resolveJobAttention(job.id);
    return { status: "skipped", reason: "billed_monthly" };
  }
  // Charged as one item of another invoice (a monthly one, from before the agency changed): it is billed already.
  if (!live && (await liveInvoicesForJobs(db, [job.id])).length > 0) {
    await resolveJobAttention(job.id);
    return { status: "skipped", reason: "already_invoiced" };
  }

  // -- Further work: approved or not, what is charged is for a person ------
  if (await jobNeedsOfficeInvoice(db, job.id)) {
    return attention(
      job.id,
      ATTENTION_CODES.furtherWork,
      live
        ? "This job has further work, so its draft has not been issued automatically. Open the draft, check what is charged, and issue it yourself."
        : "This job has further work, so it has not been invoiced automatically. Raise the invoice from the job page, check what is charged, and issue it yourself.",
    );
  }

  // -- Is everything it needs present? -------------------------------------
  const readiness = await readinessFor(db, job, category, automation);
  if (readiness) return attention(job.id, ATTENTION_CODES.notReady, readiness);

  // -- Draft ----------------------------------------------------------------
  let invoiceId: string | null = live?.id ?? null;
  if (!invoiceId) {
    const drafted = await createInvoiceDraftAs(actor, job.id);
    if (!drafted.ok) {
      // A race with a person or a second pass: whoever won has a live invoice.
      const [again] = await db
        .select({ id: invoices.id })
        .from(invoices)
        .where(and(eq(invoices.primaryJobId, job.id), inArray(invoices.status, [...LIVE])))
        .limit(1);
      if (!again) {
        return attention(
          job.id,
          ATTENTION_CODES.automationFailed,
          "The invoice could not be drafted. It will be tried again.",
          drafted.error.slice(0, 200),
        );
      }
      invoiceId = again.id;
    } else {
      invoiceId = drafted.invoiceId ?? null;
    }
  }
  if (!invoiceId) {
    return attention(job.id, ATTENTION_CODES.automationFailed, "The invoice could not be drafted.");
  }
  live = { id: invoiceId, status: "draft", number: null, createdBy: actor.userId };

  // -- Price: only the agreed price is invoiced automatically ---------------
  const [draft] = await db
    .select({ subtotal: invoices.subtotalPence })
    .from(invoices)
    .where(eq(invoices.id, invoiceId))
    .limit(1);
  if (!draft || draft.subtotal !== job.priceTotalPence) {
    return attention(
      job.id,
      ATTENTION_CODES.priceChanged,
      "The draft does not come to the price this job was agreed at, so it has not been issued automatically. Review the draft and issue it yourself.",
    );
  }

  // -- Issue ----------------------------------------------------------------
  const issued = await issueInvoiceAs(actor, invoiceId);
  if (!issued.ok) {
    return attention(
      job.id,
      ATTENTION_CODES.automationFailed,
      "The invoice was drafted but could not be issued. It will be tried again; if it keeps failing, issue it by hand.",
      issued.error.slice(0, 200),
    );
  }

  const [row] = await db
    .select({ number: invoices.number })
    .from(invoices)
    .where(eq(invoices.id, invoiceId))
    .limit(1);

  const queued = await queueEmailIfAutomated(db, job.id, invoiceId, true);
  await resolveJobAttention(job.id);

  await db
    .insert(activities)
    .values({
      jobId: job.id,
      agentOrganisationId: job.agentOrganisationId,
      kind: "invoice.auto_issued",
      actor: actor.userId ? `user:${actor.userId}` : "system",
      detail: { number: row?.number ?? null, trigger },
    })
    .catch(() => undefined);
  await recordAudit({
    actorUserId: actor.userId,
    actorDescription: actor.description,
    kind: "invoice.auto_issued",
    subjectType: "invoice",
    subjectId: invoiceId,
    detail: { number: row?.number ?? null, reference: job.reference, trigger },
  });

  return {
    status: "invoiced",
    invoiceId,
    number: row?.number ?? "",
    emailQueued: queued === "queued" || queued === "already",
  };
}

/**
 * Why this job cannot be invoiced yet, in words an administrator can act on, or
 * null if it can.
 */
async function readinessFor(
  db: Db,
  job: {
    id: string;
    billingCustomerId: string;
    propertyId: string;
    agentOrganisationId: string | null;
    priceTotalPence: number;
  },
  category: BillingCategory,
  automation: BillingAutomation,
): Promise<string | null> {
  const problems: string[] = [];

  if (job.priceTotalPence <= 0) problems.push("the job has no agreed price");

  const [payer] = await db
    .select({
      id: customers.id,
      isActive: customers.isActive,
      name: customers.name,
      email: customers.email,
      lines: customers.billingAddressLines,
      postcode: customers.billingPostcode,
    })
    .from(customers)
    .where(eq(customers.id, job.billingCustomerId))
    .limit(1);

  if (!payer || !payer.isActive) {
    problems.push("the payer is missing or has been deactivated");
  } else {
    if (!payer.email) problems.push("the payer has no email address to send the invoice to");

    const address = parseBillingAddress(payer.lines, payer.postcode);
    if (!hasBillingAddress(address)) {
      if (category === "direct" && automation.directUsePropertyAddress) {
        // The explicit setting: this customer's booked address is their billing
        // address. Written to the customer, so it is typed once and visible.
        const [property] = await db
          .select({
            house: properties.houseOrName,
            street: properties.street,
            town: properties.town,
            postcode: properties.postcode,
          })
          .from(properties)
          .where(eq(properties.id, job.propertyId))
          .limit(1);
        if (property?.postcode && (property.house || property.street)) {
          const lines = [[property.house, property.street].filter(Boolean).join(" "), property.town ?? ""]
            .map((l) => l.trim())
            .filter(Boolean);
          await db
            .update(customers)
            .set({
              billingAddressLines: lines,
              billingPostcode: property.postcode,
              updatedAt: new Date(),
            })
            .where(eq(customers.id, payer.id));
        } else {
          problems.push("there is no billing address and the booked address is incomplete");
        }
      } else {
        problems.push("the payer has no billing address");
      }
    }
  }

  const config = await invoiceConfiguration(category);
  if (config.missing.length > 0) {
    problems.push(
      `business details are missing (${config.missing.join(", ")}) for ${category === "direct" ? "direct bookings" : "agency work"}`,
    );
  }
  if (!config.storageReady) problems.push("no document store is configured");

  return problems.length === 0
    ? null
    : `Not invoiced automatically: ${problems.join("; ")}.`;
}

/**
 * Queues the existing invoice email to the payer, once. Only for an invoice this
 * automation issued (or when told it may): a person's invoice is theirs to send.
 */
async function queueEmailIfAutomated(
  db: Db,
  jobId: string,
  invoiceId: string,
  ours: boolean,
): Promise<"queued" | "already" | "not_ours" | "no_address"> {
  if (!ours) return "not_ours";

  const [row] = await db
    .select({ email: customers.email, status: invoices.status })
    .from(invoices)
    .innerJoin(customers, eq(customers.id, invoices.billingCustomerId))
    .where(eq(invoices.id, invoiceId))
    .limit(1);
  if (!row?.email) return "no_address";
  if (row.status === "paid" || row.status === "void") return "already";

  const [rowToQueue] = invoiceRows({
    jobId,
    invoiceId,
    recipients: [{ recipient: "customer", address: row.email }],
  });
  try {
    const inserted = await db
      .insert(outboundEmails)
      .values(rowToQueue!)
      .onConflictDoNothing()
      .returning({ id: outboundEmails.id });
    if (inserted.length > 0) {
      await db
        .insert(activities)
        .values({
          jobId,
          kind: "invoice.email_queued",
          actor: "system",
          detail: { recipients: ["customer"], automatic: true },
        })
        .catch(() => undefined);
      return "queued";
    }
    return "already";
  } catch {
    return "already";
  }
}

/** Called by `completeWork` after the job is committed. Never throws. */
export async function autoInvoiceAfterCompletion(jobId: string): Promise<void> {
  try {
    await autoInvoiceJob(jobId, "completion");
  } catch {
    // Completion has already been recorded and must not be undone by billing.
    // The sweep will find the job again: it is completed, after `enabledSince`,
    // and has no live invoice.
    await openAttention({
      jobId,
      code: ATTENTION_CODES.automationFailed,
      detail: "Automatic invoicing hit an unexpected error. It will be tried again.",
      dedupeKey: jobAttentionKey(jobId, ATTENTION_CODES.automationFailed),
      countAttempt: true,
    });
  }
}

// ---------------------------------------------------------------------------
// The sweep
// ---------------------------------------------------------------------------

export type BillingSweepReport = {
  considered: number;
  invoiced: number;
  stillBlocked: number;
  emailsQueued: number;
};

/**
 * Retries what the completion hook did not finish. **Only jobs completed after
 * automation was switched on for their category** — the cut-off is in the
 * query, so a job from before it is never even read.
 */
export async function runBillingSweep(limit = 25): Promise<BillingSweepReport> {
  const report: BillingSweepReport = { considered: 0, invoiced: 0, stillBlocked: 0, emailsQueued: 0 };
  const db = getDb();
  if (!db) return report;

  const automation = await getBillingAutomation();

  for (const category of ["direct", "agency"] as const) {
    const settings = automation[category];
    if (!settings.enabled || !settings.enabledSince) continue;
    const since = new Date(settings.enabledSince);

    const candidates = await db
      .select({ id: jobs.id })
      .from(jobs)
      .where(
        and(
          eq(jobs.lifecycleStatus, "completed"),
          gte(jobs.completedAt, since),
          category === "agency" ? sql`${jobs.agentOrganisationId} is not null` : isNull(jobs.agentOrganisationId),
          or(
            // No live invoice at all, and not left for a monthly one…
            sql`not ${jobOnLiveInvoice()} and not ${jobBilledMonthly()}`,
            // …or one this automation started and did not finish: a draft, or
            // an issued invoice whose email was never queued.
            sql`exists (select 1 from ${invoices} where ${invoices.primaryJobId} = ${jobs.id} and ${invoices.createdBy} is null and (
                  (${invoices.status} = 'draft' and not ${jobBilledMonthly()})
                  or (${invoices.status} in ('issued', 'sent')
                      and not exists (select 1 from invoice_line fl where fl.invoice_id = ${invoices.id} and fl.remedial_id is not null)
                      and not exists (
                        select 1 from ${outboundEmails}
                         where ${outboundEmails.kind} = ${OUTBOX_KINDS.invoice}
                           and ${outboundEmails.recipient} <> 'copy'
                           and ${outboundEmails.jobId} = ${jobs.id}))))`,
          ),
        ),
      )
      .orderBy(asc(jobs.completedAt))
      .limit(limit);

    for (const candidate of candidates) {
      report.considered += 1;
      let outcome: AutoInvoiceOutcome;
      try {
        outcome = await autoInvoiceJob(candidate.id, "sweep");
      } catch {
        report.stillBlocked += 1;
        continue;
      }
      if (outcome.status === "invoiced") {
        report.invoiced += 1;
        if (outcome.emailQueued) report.emailsQueued += 1;
      } else if (outcome.status === "attention") {
        report.stillBlocked += 1;
      }
    }
  }
  return report;
}

// ---------------------------------------------------------------------------
// Older jobs, deliberately
// ---------------------------------------------------------------------------

export type OlderJob = {
  id: string;
  reference: string;
  completedAt: Date;
  category: BillingCategory;
  pricePence: number;
  payerName: string | null;
};

/**
 * Completed jobs from **before** automation was switched on, with no live
 * invoice, in a category where it is on. They are listed, never processed: each
 * needs somebody to select it.
 */
export async function listOlderJobs(limit = 50): Promise<OlderJob[]> {
  const db = getDb();
  if (!db) return [];
  const automation = await getBillingAutomation();
  const out: OlderJob[] = [];

  for (const category of ["direct", "agency"] as const) {
    const settings = automation[category];
    if (!settings.enabled || !settings.enabledSince) continue;

    const rows = await db
      .select({
        id: jobs.id,
        reference: jobs.reference,
        completedAt: jobs.completedAt,
        pricePence: jobs.priceTotalPence,
        payerName: customers.name,
      })
      .from(jobs)
      .leftJoin(customers, eq(customers.id, jobs.billingCustomerId))
      .where(
        and(
          eq(jobs.lifecycleStatus, "completed"),
          lt(jobs.completedAt, new Date(settings.enabledSince)),
          category === "agency" ? sql`${jobs.agentOrganisationId} is not null` : isNull(jobs.agentOrganisationId),
          sql`not ${jobOnLiveInvoice()} and not ${jobBilledMonthly()}`,
        ),
      )
      .orderBy(desc(jobs.completedAt))
      .limit(limit);

    for (const row of rows) {
      if (row.completedAt) out.push({ ...row, completedAt: row.completedAt, category });
    }
  }
  return out.slice(0, limit);
}

export const OLDER_JOBS_PER_PRESS = 20;

export type OlderJobsResult = {
  invoiced: number;
  blocked: number;
  skipped: number;
  outcomes: { jobId: string; outcome: string }[];
};

/**
 * The deliberate action: invoice the older jobs somebody selected.
 *
 * **Idempotent.** A job that already has a live invoice is skipped; pressing it
 * twice, or twice at once, cannot produce a second invoice (the partial unique
 * index) or a second email (the outbox key). A job not in the older set — one
 * still inside automation, or in a category where it is off — is refused rather
 * than processed.
 */
export async function invoiceOlderJobs(input: {
  actor: Actor;
  jobIds: readonly string[];
}): Promise<OlderJobsResult> {
  const result: OlderJobsResult = { invoiced: 0, blocked: 0, skipped: 0, outcomes: [] };
  const ids = [...new Set(input.jobIds)].slice(0, OLDER_JOBS_PER_PRESS);
  const older = new Map((await listOlderJobs(500)).map((j) => [j.id, j]));

  for (const jobId of ids) {
    if (!older.has(jobId)) {
      result.skipped += 1;
      result.outcomes.push({ jobId, outcome: "not_eligible" });
      continue;
    }
    const outcome = await autoInvoiceJob(jobId, "older_job", input.actor);
    if (outcome.status === "invoiced") result.invoiced += 1;
    else if (outcome.status === "attention") result.blocked += 1;
    else result.skipped += 1;
    result.outcomes.push({
      jobId,
      outcome: outcome.status === "skipped" ? outcome.reason : outcome.status,
    });
  }
  return result;
}

