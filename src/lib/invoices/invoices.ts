import "server-only";

import { createHash } from "node:crypto";

import { and, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";

import { recordAudit } from "@/lib/audit/record";
import { getBillingAutomation } from "@/lib/settings/store";
import { categoryOf, effectiveTerms, type BillingCategory } from "@/lib/billing/settings";
import { cancelOpenAttempts } from "@/lib/payments/checkout";
import { assertCan } from "@/lib/auth/roles";
import type { AccessScope } from "@/lib/auth/scope";
import type { Session } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import {
  activities,
  agentOrganisations,
  appUsers,
  customers,
  documents,
  invoiceJobs,
  invoiceLines,
  invoiceRemedials,
  invoices,
  jobs,
  properties,
} from "@/lib/db/schema";
import { ATTENTION_CODES, jobAttentionKey, resolveAttention } from "@/lib/billing/attention";
import { productFor, isProductId } from "@/lib/booking/products";
import { parsePriceSnapshot } from "@/lib/pricing/snapshot";
import {
  buildIdentitySnapshot,
  EMPTY_BUSINESS_IDENTITY,
  EMPTY_INVOICE_TERMS,
  NOT_VAT_REGISTERED,
  invoiceTotals,
  missingInvoiceIdentityFields,
  type BusinessIdentity,
  type InvoiceTerms,
  type VatPosition,
} from "@/lib/settings/business-identity";
import {
  getBusinessIdentity,
  getInvoiceTerms,
  getVatPosition,
} from "@/lib/settings/store";
import {
  deleteDocument,
  putDocument,
  storageStatus,
} from "@/lib/storage/documents";
import { serviceAddressFacts } from "./address-corrections";
import { allocateInvoiceNumber } from "./allocate";
import { parseCorrection } from "./service-address";
import { businessDate, printedIssueDate } from "./dates";
import { PAID_VOID_REFUSAL, invoiceHasPaymentHistory, jobOnLiveInvoice, liveInvoicesForJobs, lockInvoice, releaseVoidedClaims, releaseVoidedRemedialClaims, requireInvoiceState } from "./claims";
import { furtherWorkForJobs, furtherWorkProblems, requireFurtherWorkUnchanged, unchargedLines, type FurtherWorkLine } from "./further-work";
import { monthlyBillingFor, monthlyDraftProblems } from "./monthly";
import { MONTHLY_DUE_DAYS, MONTHLY_PAYMENT_TERMS, periodLabel } from "./monthly-model";
import {
  billingAddressLines,
  compareWithQuote,
  dueDateFrom,
  EMPTY_BILLING_ADDRESS,
  formatInvoiceDate,
  furtherWorkPenceOf,
  isEditable,
  isIssued,
  issueBlockers,
  MAX_LINES,
  parseBillingAddress,
  subtotalOf,
  validateBillingAddress,
  validateLines,
  type BillingAddress,
  type InvoiceStatus,
  type IssueBlocker,
  type LineInput,
  type ValidatedLine,
} from "./model";
import { renderInvoicePdf, renderInvoiceSvg } from "./pdf/render";

/**
 * Invoices: drafted, reviewed, issued, sent, settled.
 *
 * Five separate acts, exactly as certificates are, and for the same reason:
 * collapsing any two of them means a document reaching a customer because
 * somebody finished a form.
 *
 * What holds it together:
 *
 * - **A draft is derived from what was stored, never re-priced.** The job's
 *   `price_snapshot` is what was agreed when the work was taken. Nothing here
 *   calls `resolvePrice`; an invoice built by re-pricing a March job against
 *   September's configuration is not a record of what was agreed, it is
 *   today's guess about it.
 * - **The server owns every figure.** The form posts a description, a
 *   quantity and a unit price. Line totals, the subtotal, VAT and the total
 *   are recomputed here. A browser that can name a total can name zero.
 * - **A number is drawn once.** At issue, never for a draft, and a retry
 *   after a failure reuses the number the first attempt drew — which is what
 *   makes retrying safe rather than a way to burn the series.
 * - **An issued invoice is frozen.** Identity, payer, lines, totals and PDF.
 *   The only way back is to void it, with a reason, keeping the number.
 * - **A job is on one live invoice at most**, per-job or monthly: every draft
 *   claims its jobs in `invoice_job`, in the same transaction.
 * - **Permission is re-derived here, from the row.** Every function takes a
 *   session, checks the capability and checks the scope. The screen that
 *   called it is not evidence of anything, and an engineer carries no
 *   `invoice:read` at all.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type InvoiceResult =
  | { ok: true; message: string; invoiceId?: string; /** An email that was queued: its rows, so they can be sent straight away. */ queuedIds?: string[] }
  | { ok: false; error: string; errors?: Record<string, string> };

/**
 * Who is doing this, for the record.
 *
 * A person (`userId` set) or the system acting on a rule an administrator
 * configured (`userId` null). The capability check belongs to the *caller*:
 * the exported functions that take a session check it and then act as that
 * person; automatic invoicing acts as the system, and is itself gated by the
 * configuration and the completion it is triggered by — never by a request.
 */
export type Actor = { userId: string | null; description: string };

export const SYSTEM_ACTOR: Actor = { userId: null, description: "automatic invoicing" };

const actorOf = (session: Session): Actor => ({
  userId: session.user.id,
  description: session.user.email,
});
const timelineActor = (actor: Actor) => (actor.userId ? `user:${actor.userId}` : "system");
const SYSTEM_SCOPE: AccessScope = { kind: "all" };

const NOT_FOUND = "That invoice could not be found.";
const JOB_NOT_FOUND = "That job could not be found.";
const NO_DATABASE = "The database is not available.";

/** The Postgres unique-violation code, and the index that raises it here. */
const UNIQUE_VIOLATION = "23505";
const ACTIVE_JOB_INDEX = "invoice_active_job_key";

function isDuplicateActiveInvoice(error: unknown): boolean {
  const text = String(
    (error as { code?: string })?.code === UNIQUE_VIOLATION
      ? ACTIVE_JOB_INDEX
      : ((error as Error)?.message ?? ""),
  );
  return text.includes(ACTIVE_JOB_INDEX);
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export type InvoiceConfiguration = {
  identity: BusinessIdentity;
  terms: InvoiceTerms;
  vat: VatPosition;
  /** Settings fields still empty. Empty list means invoices may be issued. */
  missing: string[];
  storageReady: boolean;
  storageRequirement: string | null;
};

/**
 * Everything an invoice needs that is not about a job.
 *
 * Read once per screen rather than three times, and reported as a list of
 * missing fields rather than a boolean, so an administrator is told what to
 * go and fill in instead of being told "no".
 */
export async function invoiceConfiguration(
  category?: BillingCategory,
): Promise<InvoiceConfiguration> {
  const [identity, globalTerms, vat, automation] = await Promise.all([
    getBusinessIdentity(),
    getInvoiceTerms(),
    getVatPosition(),
    category ? getBillingAutomation() : Promise.resolve(null),
  ]);
  /*
    Payment terms differ between a customer who booked directly and a job
    through an agency. The category's own terms win where set and fall back to
    the business-wide ones field by field; with neither set the field is
    missing and issuing is blocked, exactly as before.
  */
  const terms =
    category && automation ? effectiveTerms(globalTerms, automation[category]) : globalTerms;
  const storage = storageStatus();

  return {
    identity,
    terms,
    vat,
    missing: missingInvoiceIdentityFields(identity, terms),
    storageReady: storage.ready,
    storageRequirement: storage.requirement,
  };
}

/**
 * The configuration one invoice is issued with. A monthly agency invoice carries the monthly terms (14 days from the
 * day it is issued) in place of the configured wording and days; how to pay is the agency category's, as before.
 */
export async function configurationFor(invoice: {
  agentOrganisationId: string | null;
  periodStart: string | null;
}): Promise<InvoiceConfiguration> {
  const base = await invoiceConfiguration(categoryOf(invoice));
  if (!invoice.periodStart) return base;
  const terms: InvoiceTerms = {
    paymentTerms: MONTHLY_PAYMENT_TERMS,
    paymentDueDays: MONTHLY_DUE_DAYS,
    paymentInstructions: base.terms.paymentInstructions,
  };
  return { ...base, terms, missing: missingInvoiceIdentityFields(base.identity, terms) };
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

export type InvoiceLineRow = {
  id: string;
  description: string;
  quantity: number;
  unitPricePence: number;
  totalPence: number;
  jobId: string | null;
  /** The approved further work this line charges, when it charges one. */
  remedialId: string | null;
  sortOrder: number;
};

export type LoadedInvoice = {
  id: string;
  number: string | null;
  status: InvoiceStatus;
  agentOrganisationId: string | null;
  organisationName: string | null;
  primaryJobId: string | null;
  jobReference: string | null;
  /** Both set on a monthly invoice, both null on a single-job one. */
  periodStart: string | null;
  periodEnd: string | null;
  revision: number;
  /** The service address. Never the billing address. */
  propertyLine: string | null;
  /**
   * True when `propertyLine` is the service address frozen at issue. False for a draft (the
   * property as it is now) and for an invoice issued before the address was frozen, where it
   * is only the property's current record and says nothing verified about the past.
   */
  propertyLineIsFrozen: boolean;
  payerId: string;
  payerName: string;
  payerCompany: string | null;
  /** False for an invoice issued before the payer was recorded: the name and address shown are today's record. */
  payerIsFrozen: boolean;
  payerEmail: string;
  billingAddress: BillingAddress;
  quotedTotalPence: number | null;
  subtotalPence: number;
  vatPence: number;
  totalPence: number;
  vatRegistered: boolean;
  vatNumber: string | null;
  identitySnapshot: unknown;
  billingSnapshot: unknown;
  issuedAt: Date | null;
  /** The issue date as printed on the document, `YYYY-MM-DD`. Null until issued. */
  issuedOn: string | null;
  issuedByName: string | null;
  dueDate: string | null;
  sentAt: Date | null;
  paidAt: Date | null;
  paidOn: string | null;
  paidNote: string | null;
  voidedAt: Date | null;
  voidReason: string | null;
  documentId: string | null;
  documentFilename: string | null;
  documentSentTo: unknown;
  createdAt: Date;
  lines: InvoiceLineRow[];
};

/**
 * The service address frozen at issue, when there is one. Invoices issued before
 * it was captured have none and fall back to the property as it is now, exactly
 * as they always did; nothing historical is rewritten.
 */
export function issuedPropertyLine(status: string, billingSnapshot: unknown): string | null {
  // Anything past draft was issued once, a voided invoice included, and keeps what it was issued with.
  if (status === "draft") return null;
  if (typeof billingSnapshot !== "object" || billingSnapshot === null) return null;
  const line = (billingSnapshot as { propertyLine?: unknown }).propertyLine;
  return typeof line === "string" && line.trim() !== "" ? line : null;
}

/**
 * The payer name and billing address frozen onto an issued invoice. The PDF has
 * always been drawn from these; the screens now read the same, so editing the
 * customer record afterwards cannot make an issued invoice look like a different
 * document from the one that was sent. Absent on drafts and on invoices issued
 * before the snapshot existed, which keep reading the live record as they always did.
 */
export function frozenPayer(
  status: string,
  billingSnapshot: unknown,
): { name: string; addressLines: string[] } | null {
  if (status === "draft") return null;
  if (typeof billingSnapshot !== "object" || billingSnapshot === null) return null;
  const { payerName, addressLines } = billingSnapshot as { payerName?: unknown; addressLines?: unknown };
  if (typeof payerName !== "string" || payerName.trim() === "") return null;
  const lines = Array.isArray(addressLines)
    ? addressLines.filter((l): l is string => typeof l === "string" && l.trim() !== "")
    : [];
  return { name: payerName, addressLines: lines };
}

/** SQL twin of `frozenPayer(...).name`, for the lists: the frozen name once issued, else the live one. */
const payerNameShown = sql<string | null>`coalesce(case when ${invoices.status} <> 'draft' then ${invoices.billingSnapshot}->>'payerName' end, ${customers.name})`;

function addressOfProperty(row: {
  houseOrName: string | null;
  street: string | null;
  town: string | null;
  postcode: string | null;
}): string | null {
  const parts = [row.houseOrName, row.street, row.town, row.postcode].filter(
    (p): p is string => Boolean(p && p.trim()),
  );
  return parts.length > 0 ? parts.join(", ") : null;
}

/**
 * One invoice, with its lines, for a caller who may see it.
 *
 * The scope decides, from the row:
 *
 * - **BSCJ staff with `invoice:read`** — everything, draft included.
 * - **An agency** — its own organisation's invoices, and **only once
 *   issued**. A draft is BSCJ's working document; showing an agency a figure
 *   nobody has approved invites an argument about a number that was never
 *   sent.
 * - **Nobody else.** An engineer has no `invoice:read` and never reaches
 *   here; a tenant scheduling session is not a session this code recognises.
 */
export async function loadInvoice(
  scope: AccessScope,
  invoiceId: string,
): Promise<LoadedInvoice | null> {
  const db = getDb();
  if (!db || !UUID.test(invoiceId)) return null;

  const [row] = await db
    .select({
      id: invoices.id,
      number: invoices.number,
      status: invoices.status,
      agentOrganisationId: invoices.agentOrganisationId,
      organisationName: agentOrganisations.name,
      primaryJobId: invoices.primaryJobId,
      jobReference: jobs.reference,
      periodStart: invoices.periodStart,
      periodEnd: invoices.periodEnd,
      revision: invoices.revision,
      houseOrName: properties.houseOrName,
      street: properties.street,
      town: properties.town,
      postcode: properties.postcode,
      addressCorrection: jobs.invoiceAddressCorrection,
      payerId: invoices.billingCustomerId,
      payerName: customers.name,
      payerCompany: customers.company,
      payerEmail: customers.email,
      billingLines: customers.billingAddressLines,
      billingPostcode: customers.billingPostcode,
      quotedTotalPence: invoices.quotedTotalPence,
      subtotalPence: invoices.subtotalPence,
      vatPence: invoices.vatPence,
      totalPence: invoices.totalPence,
      vatRegistered: invoices.vatRegistered,
      vatNumber: invoices.vatNumber,
      identitySnapshot: invoices.identitySnapshot,
      billingSnapshot: invoices.billingSnapshot,
      issuedAt: invoices.issuedAt,
      issuedByName: appUsers.name,
      dueDate: invoices.dueDate,
      sentAt: invoices.sentAt,
      paidAt: invoices.paidAt,
      paidOn: invoices.paidOn,
      paidNote: invoices.paidNote,
      voidedAt: invoices.voidedAt,
      voidReason: invoices.voidReason,
      documentId: invoices.documentId,
      documentFilename: documents.filename,
      documentSentTo: documents.sentTo,
      createdAt: invoices.createdAt,
    })
    .from(invoices)
    .leftJoin(customers, eq(customers.id, invoices.billingCustomerId))
    .leftJoin(jobs, eq(jobs.id, invoices.primaryJobId))
    .leftJoin(properties, eq(properties.id, jobs.propertyId))
    .leftJoin(agentOrganisations, eq(agentOrganisations.id, invoices.agentOrganisationId))
    .leftJoin(appUsers, eq(appUsers.id, invoices.issuedBy))
    .leftJoin(documents, eq(documents.id, invoices.documentId))
    .where(eq(invoices.id, invoiceId))
    .limit(1);

  if (!row) return null;

  const status = row.status as InvoiceStatus;

  if (scope.kind === "organisation") {
    if (row.agentOrganisationId !== scope.organisationId) return null;
    // A draft is not theirs to see, and neither is a voided one.
    if (!isIssued(status)) return null;
  }
  if (scope.kind === "assigned") return null;

  const frozen = frozenPayer(status, row.billingSnapshot);

  const lines = await db
    .select({
      id: invoiceLines.id,
      description: invoiceLines.description,
      quantity: invoiceLines.quantity,
      unitPricePence: invoiceLines.unitPricePence,
      totalPence: invoiceLines.totalPence,
      jobId: invoiceLines.jobId,
      remedialId: invoiceLines.remedialId,
      sortOrder: invoiceLines.sortOrder,
    })
    .from(invoiceLines)
    .where(eq(invoiceLines.invoiceId, invoiceId))
    .orderBy(invoiceLines.sortOrder, invoiceLines.id);

  return {
    id: row.id,
    number: row.number,
    status,
    agentOrganisationId: row.agentOrganisationId,
    organisationName: row.organisationName,
    primaryJobId: row.primaryJobId,
    jobReference: row.jobReference,
    periodStart: row.periodStart,
    periodEnd: row.periodEnd,
    revision: row.revision,
    /*
      Issued: what was frozen. A draft: the office's correction, else the property record as it is now. An older
      issued invoice with nothing frozen reads the record, as it always has, and never a later correction.
    */
    propertyLine:
      issuedPropertyLine(status, row.billingSnapshot) ??
      (status === "draft" && row.primaryJobId ? parseCorrection(row.addressCorrection)?.address : undefined) ??
      addressOfProperty(row),
    propertyLineIsFrozen: issuedPropertyLine(status, row.billingSnapshot) !== null,
    payerId: row.payerId,
    payerName: frozen?.name ?? row.payerName ?? "",
    payerCompany: frozen ? null : row.payerCompany,
    payerIsFrozen: frozen !== null,
    /* The live address is kept for where a reminder or receipt goes today; the screens label it as such. */
    payerEmail: row.payerEmail ?? "",
    billingAddress: frozen
      ? { lines: frozen.addressLines, postcode: null }
      : parseBillingAddress(row.billingLines, row.billingPostcode),
    quotedTotalPence: row.quotedTotalPence,
    subtotalPence: row.subtotalPence,
    vatPence: row.vatPence,
    totalPence: row.totalPence,
    vatRegistered: row.vatRegistered,
    vatNumber: row.vatNumber,
    identitySnapshot: row.identitySnapshot,
    billingSnapshot: row.billingSnapshot,
    issuedAt: row.issuedAt,
    issuedOn: printedIssueDate(row),
    issuedByName: row.issuedByName,
    dueDate: row.dueDate,
    sentAt: row.sentAt,
    paidAt: row.paidAt,
    paidOn: row.paidOn,
    paidNote: row.paidNote,
    voidedAt: row.voidedAt,
    voidReason: row.voidReason,
    documentId: row.documentId,
    documentFilename: row.documentFilename,
    documentSentTo: row.documentSentTo,
    createdAt: row.createdAt,
    lines,
  };
}

export type InvoiceSummary = {
  id: string;
  number: string | null;
  status: InvoiceStatus;
  totalPence: number;
  payerName: string | null;
  organisationName: string | null;
  jobReference: string | null;
  /** Set on a monthly invoice. */
  periodStart: string | null;
  issuedAt: Date | null;
  /** The issue date as printed on the document. */
  issuedOn: string | null;
  dueDate: string | null;
  paidOn: string | null;
  createdAt: Date;
  documentId: string | null;
};

/**
 * The list, newest first.
 *
 * An agency sees its own issued invoices and nothing else — no drafts, no
 * voided rows, no other organisation. The filter is a `WHERE`, not a check
 * after the fact, so a mistake in a later refactor cannot widen it silently.
 */
export async function listInvoices(
  scope: AccessScope,
  options: { status?: InvoiceStatus; limit?: number } = {},
): Promise<InvoiceSummary[]> {
  const db = getDb();
  if (!db) return [];
  if (scope.kind === "assigned") return [];

  const conditions = [];
  if (scope.kind === "organisation") {
    conditions.push(eq(invoices.agentOrganisationId, scope.organisationId));
    conditions.push(inArray(invoices.status, ["issued", "sent", "paid"]));
  }
  if (options.status) conditions.push(eq(invoices.status, options.status));

  return db
    .select({
      id: invoices.id,
      number: invoices.number,
      status: invoices.status,
      totalPence: invoices.totalPence,
      payerName: payerNameShown,
      organisationName: agentOrganisations.name,
      jobReference: jobs.reference,
      periodStart: invoices.periodStart,
      issuedAt: invoices.issuedAt,
      billingSnapshot: invoices.billingSnapshot,
      dueDate: invoices.dueDate,
      paidOn: invoices.paidOn,
      createdAt: invoices.createdAt,
      documentId: invoices.documentId,
    })
    .from(invoices)
    .leftJoin(customers, eq(customers.id, invoices.billingCustomerId))
    .leftJoin(agentOrganisations, eq(agentOrganisations.id, invoices.agentOrganisationId))
    .leftJoin(jobs, eq(jobs.id, invoices.primaryJobId))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(invoices.createdAt))
    .limit(Math.min(options.limit ?? 100, 200))
    .then(withPrintedDates);
}

/** Adds the printed issue date to list rows and drops the snapshot it was read from. */
function withPrintedDates(
  rows: (Omit<InvoiceSummary, "issuedOn" | "status"> & { status: string; billingSnapshot: unknown })[],
): InvoiceSummary[] {
  return rows.map(({ billingSnapshot, ...row }) => ({
    ...row,
    status: row.status as InvoiceStatus,
    issuedOn: printedIssueDate({ ...row, billingSnapshot }),
  }));
}

/** Every invoice raised against one job, for the job page. Admin-scoped. */
export async function listJobInvoices(jobId: string): Promise<InvoiceSummary[]> {
  const db = getDb();
  if (!db || !UUID.test(jobId)) return [];

  return db
    .select({
      id: invoices.id,
      number: invoices.number,
      status: invoices.status,
      totalPence: invoices.totalPence,
      payerName: payerNameShown,
      organisationName: agentOrganisations.name,
      jobReference: jobs.reference,
      periodStart: invoices.periodStart,
      issuedAt: invoices.issuedAt,
      billingSnapshot: invoices.billingSnapshot,
      dueDate: invoices.dueDate,
      paidOn: invoices.paidOn,
      createdAt: invoices.createdAt,
      documentId: invoices.documentId,
    })
    .from(invoices)
    .leftJoin(customers, eq(customers.id, invoices.billingCustomerId))
    .leftJoin(agentOrganisations, eq(agentOrganisations.id, invoices.agentOrganisationId))
    .leftJoin(jobs, eq(jobs.id, invoices.primaryJobId))
    .where(
      or(
        eq(invoices.primaryJobId, jobId),
        sql`exists (select 1 from invoice_line jl where jl.invoice_id = "invoice"."id" and jl.job_id = ${jobId})`,
      ),
    )
    .orderBy(desc(invoices.createdAt))
    .then(withPrintedDates);
}

// ---------------------------------------------------------------------------
// Payers
// ---------------------------------------------------------------------------

export type EligiblePayer = {
  id: string;
  name: string;
  company: string | null;
  /**
   * Null when this payer has no address on file.
   *
   * **They remain eligible.** Who pays is a question about the commercial
   * relationship, not about whether we happen to hold an email — an invoice
   * raised against a landlord we cannot yet email is still correctly
   * addressed, and the number, the PDF and the payer identity are all valid.
   * What the missing address blocks is *delivery by email*, and it blocks it
   * at the point of delivery, by name, rather than by quietly removing the
   * right payer from the list and inviting somebody to pick the wrong one.
   */
  email: string | null;
  /** Why this customer is on the list at all. */
  relationship: string;
  hasBillingAddress: boolean;
};

/**
 * Who this job could legitimately be billed to.
 *
 * Three relationships, and only three: whoever commissioned the work, whoever
 * the job says is billed, and whoever owns the property. **Not "every customer
 * in the agency"** — a picker over the whole customer table is how an invoice
 * ends up addressed to the wrong landlord, and no relationship would justify
 * it.
 *
 * The job's own `billing_customer_id` is the initial selection everywhere.
 * Choosing differently is a deliberate act on one invoice; it does **not**
 * change the job's billing policy, which stays whatever the portfolio says.
 */
export async function eligiblePayers(jobId: string): Promise<EligiblePayer[]> {
  const db = getDb();
  if (!db || !UUID.test(jobId)) return [];

  const [job] = await db
    .select({
      customerId: jobs.customerId,
      billingCustomerId: jobs.billingCustomerId,
      propertyOwnerId: properties.customerId,
    })
    .from(jobs)
    .leftJoin(properties, eq(properties.id, jobs.propertyId))
    .where(eq(jobs.id, jobId))
    .limit(1);

  if (!job) return [];

  const relationships = new Map<string, string>();
  const note = (id: string | null, label: string) => {
    if (!id) return;
    const existing = relationships.get(id);
    relationships.set(id, existing ? `${existing}, ${label}` : label);
  };
  note(job.billingCustomerId, "billed for this job");
  note(job.customerId, "commissioned the work");
  note(job.propertyOwnerId, "owns the property");

  const ids = [...relationships.keys()];
  if (ids.length === 0) return [];

  const rows = await db
    .select({
      id: customers.id,
      name: customers.name,
      company: customers.company,
      email: customers.email,
      billingLines: customers.billingAddressLines,
      billingPostcode: customers.billingPostcode,
    })
    .from(customers)
    .where(inArray(customers.id, ids));

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    company: row.company,
    email: row.email,
    relationship: relationships.get(row.id) ?? "related to this job",
    hasBillingAddress:
      parseBillingAddress(row.billingLines, row.billingPostcode).lines.length > 0,
  }));
}

// ---------------------------------------------------------------------------
// Drafting
// ---------------------------------------------------------------------------

/**
 * Raising a draft from a completed job.
 *
 * Everything on it comes from what was **stored**: the product the job was
 * taken for, the appliance count recorded against it, and the price snapshot
 * frozen when it was booked. Nothing calls the pricing resolver, so a tier
 * renegotiated last week cannot change what a job taken in March is invoiced
 * for.
 *
 * **Only a completed job.** Invoicing work that has not happened is a
 * decision nobody has asked for, and the lifecycle already records when it
 * did.
 *
 * Approved further work that has been done goes on as lines of its own, at the
 * approved figures. The quote stays the job's own price.
 *
 * The duplicate check is the partial unique index, not a read: two
 * administrators pressing this at the same moment is exactly the case a
 * read-then-write does not cover.
 */
export async function createInvoiceDraft(input: {
  session: Session;
  jobId: string;
}): Promise<InvoiceResult> {
  const { session, jobId } = input;
  assertCan(session.user.role, "invoice:write");
  if (session.scope.kind !== "all") return { ok: false, error: JOB_NOT_FOUND };
  return createInvoiceDraftAs(actorOf(session), jobId);
}

export async function createInvoiceDraftAs(
  actor: Actor,
  jobId: string,
): Promise<InvoiceResult> {
  const db = getDb();
  if (!db) return { ok: false, error: NO_DATABASE };
  if (!UUID.test(jobId)) return { ok: false, error: JOB_NOT_FOUND };

  const [job] = await db
    .select({
      id: jobs.id,
      reference: jobs.reference,
      agentOrganisationId: jobs.agentOrganisationId,
      billingCustomerId: jobs.billingCustomerId,
      propertyId: jobs.propertyId,
      productId: jobs.productId,
      applianceCount: jobs.applianceCount,
      priceTotalPence: jobs.priceTotalPence,
      priceSnapshot: jobs.priceSnapshot,
      lifecycleStatus: jobs.lifecycleStatus,
      completedAt: jobs.completedAt,
    })
    .from(jobs)
    .where(eq(jobs.id, jobId))
    .limit(1);

  if (!job) return { ok: false, error: JOB_NOT_FOUND };

  if (job.lifecycleStatus !== "completed") {
    return {
      ok: false,
      error:
        "That job is not completed. An invoice is raised for work that has been done.",
    };
  }

  const monthly = await monthlyBillingFor(job.id);
  if (monthly) {
    return {
      ok: false,
      error: `This job is billed monthly to ${monthly.organisationName}. It goes on that agency's invoice for the month it was completed.`,
    };
  }

  const alreadyBilled =
    "This job already has an invoice that has not been voided. Open that one instead of raising a second.";
  if ((await liveInvoicesForJobs(db, [job.id])).length > 0) {
    return { ok: false, error: alreadyBilled };
  }

  const lines = draftLinesFor(job);
  let further: FurtherWorkLine[];
  try {
    // An invoice holds so many lines; anything past that is shown on the draft as left off.
    further = unchargedLines(await furtherWorkForJobs(db, [job.id])).slice(0, MAX_LINES - lines.length);
  } catch {
    return { ok: false, error: "The further work on this job could not be read, so no draft was made. Try again." };
  }
  const furtherWorkPence = further.reduce((sum, item) => sum + item.pence, 0);
  const subtotalPence = subtotalOf(lines) + furtherWorkPence;

  /*
    VAT is applied at draft time from the *current* position and again at
    issue from the position frozen onto the invoice. Both give zero while
    registration is off; the second is the one that counts.
  */
  const vat = await getVatPosition();
  const totals = invoiceTotals(subtotalPence, vat);

  const invoiceId = crypto.randomUUID();

  try {
    await db.batch([
      db.insert(invoices).values({
        id: invoiceId,
        agentOrganisationId: job.agentOrganisationId,
        billingCustomerId: job.billingCustomerId,
        primaryJobId: job.id,
        // No number. A draft that is abandoned must not leave a gap.
        number: null,
        status: "draft",
        quotedTotalPence: job.priceTotalPence,
        subtotalPence: totals.subtotalPence,
        vatPence: totals.vatPence,
        totalPence: totals.totalPence,
        vatRegistered: totals.vatRegistered,
        vatNumber: totals.vatNumber,
        createdBy: actor.userId,
      }),
      releaseVoidedClaims(db, [job.id]),
      // The claim: refused by its primary key if another live invoice took this job a moment ago.
      db.insert(invoiceJobs).values({ jobId: job.id, invoiceId }),
      ...(further.length > 0
        ? [
            releaseVoidedRemedialClaims(db, [job.id]),
            db.insert(invoiceRemedials).values(further.map((item) => ({ remedialId: item.remedialId, invoiceId }))),
          ]
        : []),
      db.insert(invoiceLines).values([
        ...lines.map((line) => ({
          invoiceId,
          jobId: line.jobId,
          description: line.description,
          quantity: line.quantity,
          unitPricePence: line.unitPricePence,
          totalPence: line.totalPence,
          sortOrder: line.sortOrder,
        })),
        ...further.map((item, index) => ({
          invoiceId,
          jobId: job.id,
          remedialId: item.remedialId,
          description: item.description,
          quantity: 1,
          unitPricePence: item.pence,
          totalPence: item.pence,
          sortOrder: lines.length + index,
        })),
      ]),
      db.insert(activities).values({
        jobId: job.id,
        propertyId: job.propertyId,
        agentOrganisationId: job.agentOrganisationId,
        kind: "invoice.drafted",
        actor: timelineActor(actor),
        detail: { totalPence: totals.totalPence, quotedPence: job.priceTotalPence, ...(further.length > 0 ? { furtherWorkPence } : {}) },
      }),
    ] as unknown as Parameters<typeof db.batch>[0]);
  } catch (error) {
    if (isDuplicateActiveInvoice(error) || (await liveInvoicesForJobs(db, [job.id])).length > 0) {
      return { ok: false, error: alreadyBilled };
    }
    return {
      ok: false,
      error: "The draft could not be created. Nothing was recorded.",
    };
  }

  await recordAudit({
    actorUserId: actor.userId,
    actorDescription: actor.description,
    kind: "invoice.drafted",
    subjectType: "invoice",
    subjectId: invoiceId,
    detail: { reference: job.reference, totalPence: totals.totalPence, ...(further.length > 0 ? { furtherWork: further.length, furtherWorkPence } : {}) },
  });

  return { ok: true, message: "Draft created.", invoiceId };
}

/**
 * The lines a job prefills.
 *
 * Read out of the stored snapshot, and described in the words the product
 * registry uses — the same words the customer saw when they booked. The
 * appliance extra is a **separate line** rather than folded into the price,
 * because "£45 plus two appliances at £15" is what happened and an invoice
 * that says "£75, gas safety certificate" is one nobody can check.
 */
function draftLinesFor(job: {
  id: string;
  productId: string;
  applianceCount: number | null;
  priceTotalPence: number;
  priceSnapshot: unknown;
}): ValidatedLine[] {
  const snapshot = parsePriceSnapshot(job.priceSnapshot);
  const productName = isProductId(job.productId)
    ? productFor(job.productId).name
    : job.productId;

  if (!snapshot) {
    // No readable snapshot: one line for the total the job actually holds.
    // Still not a re-price — `price_total_pence` is what was agreed.
    return [
      {
        description: productName,
        quantity: 1,
        unitPricePence: job.priceTotalPence,
        totalPence: job.priceTotalPence,
        jobId: job.id,
        sortOrder: 0,
      },
    ];
  }

  const lines: ValidatedLine[] = [
    {
      description: productName,
      quantity: 1,
      unitPricePence: snapshot.unitPricePence,
      totalPence: snapshot.unitPricePence,
      jobId: job.id,
      sortOrder: 0,
    },
  ];

  if (snapshot.extraAppliances > 0 && snapshot.extraAppliancePence > 0) {
    lines.push({
      description: "Additional appliance",
      quantity: snapshot.extraAppliances,
      unitPricePence: snapshot.extraAppliancePence,
      totalPence: snapshot.extraAppliances * snapshot.extraAppliancePence,
      jobId: job.id,
      sortOrder: 1,
    });
  }

  return lines;
}

/**
 * Editing a draft.
 *
 * Descriptions, quantities and charges, the payer, and the payer's billing
 * address. Everything is revalidated and every total recomputed; the form's
 * own arithmetic is ignored entirely.
 *
 * **The job's price is never touched.** `job.price_total_pence` and
 * `job.price_snapshot` stay exactly as they were: they record what was
 * agreed, and an invoice that differs from them is an adjustment somebody
 * made — which is recorded as a difference, not by rewriting the agreement.
 */
export async function updateInvoiceDraft(input: {
  session: Session;
  invoiceId: string;
  lines: readonly LineInput[];
  payerId: unknown;
  billingAddressText: unknown;
  billingPostcode: unknown;
}): Promise<InvoiceResult> {
  const { session, invoiceId } = input;
  assertCan(session.user.role, "invoice:write");
  if (session.scope.kind !== "all") return { ok: false, error: NOT_FOUND };

  const db = getDb();
  if (!db) return { ok: false, error: NO_DATABASE };
  if (!UUID.test(invoiceId)) return { ok: false, error: NOT_FOUND };

  const [existing] = await db
    .select({
      id: invoices.id,
      status: invoices.status,
      primaryJobId: invoices.primaryJobId,
      billingCustomerId: invoices.billingCustomerId,
      agentOrganisationId: invoices.agentOrganisationId,
      quotedTotalPence: invoices.quotedTotalPence,
      periodStart: invoices.periodStart,
      revision: invoices.revision,
    })
    .from(invoices)
    .where(eq(invoices.id, invoiceId))
    .limit(1);

  if (!existing) return { ok: false, error: NOT_FOUND };
  if (existing.periodStart) {
    return {
      ok: false,
      error:
        "The items on a monthly invoice come from its jobs and are not edited. Take a job off, or discard the draft and prepare it again.",
    };
  }
  if (!isEditable(existing.status as InvoiceStatus)) {
    return {
      ok: false,
      error:
        "That invoice has been issued. Void it and raise a new one — an issued invoice is never edited.",
    };
  }

  // Approved further work stays exactly as it is, whatever the form carries. Read after the revision it is guarded by.
  const kept = await db
    .select()
    .from(invoiceLines)
    .where(and(eq(invoiceLines.invoiceId, invoiceId), sql`${invoiceLines.remedialId} is not null`))
    .orderBy(invoiceLines.sortOrder, invoiceLines.id);

  const validated = validateLines(input.lines);
  const address = validateBillingAddress(input.billingAddressText, input.billingPostcode);

  const errors: Record<string, string> = {
    ...(validated.ok ? {} : validated.errors),
    ...(address.ok ? {} : address.errors),
  };
  if (validated.ok && validated.lines.length + kept.length > MAX_LINES) {
    errors.lines = `An invoice takes at most ${MAX_LINES} lines, and ${kept.length} of them ${kept.length === 1 ? "is" : "are"} approved further work.`;
  }

  // The payer has to be one of the job's own related customers. A posted id
  // is a claim, not a permission.
  let payerId = existing.billingCustomerId;
  const posted = typeof input.payerId === "string" ? input.payerId : "";
  if (posted && posted !== existing.billingCustomerId) {
    const permitted = existing.primaryJobId
      ? await eligiblePayers(existing.primaryJobId)
      : [];
    if (!permitted.some((p) => p.id === posted)) {
      errors.payerId = "That payer is not related to this job.";
    } else {
      payerId = posted;
    }
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, error: "Some of that could not be saved.", errors };
  }
  if (!validated.ok || !address.ok) {
    return { ok: false, error: "Some of that could not be saved." };
  }

  const subtotalPence = subtotalOf([...validated.lines, ...kept]);
  const vat = await getVatPosition();
  const totals = invoiceTotals(subtotalPence, vat);

  try {
    await db.batch([
      // Still a draft when the write lands, or none of it lands: lines and billing address included.
      lockInvoice(db, invoiceId),
      requireInvoiceState(db, invoiceId, { status: "draft", revision: existing.revision }),
      db.delete(invoiceLines).where(eq(invoiceLines.invoiceId, invoiceId)),
      db.insert(invoiceLines).values([
        ...validated.lines.map((line) => ({
          invoiceId,
          // Never the form's claim: a single-job invoice's lines are about its job.
          jobId: existing.primaryJobId,
          description: line.description,
          quantity: line.quantity,
          unitPricePence: line.unitPricePence,
          totalPence: line.totalPence,
          sortOrder: line.sortOrder,
        })),
        ...kept.map((line, index) => ({ ...line, sortOrder: validated.lines.length + index })),
      ]),
      db
        .update(invoices)
        .set({
          billingCustomerId: payerId,
          subtotalPence: totals.subtotalPence,
          vatPence: totals.vatPence,
          totalPence: totals.totalPence,
          vatRegistered: totals.vatRegistered,
          vatNumber: totals.vatNumber,
          revision: sql`${invoices.revision} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(invoices.id, invoiceId)),
      db
        .update(customers)
        .set({
          billingAddressLines: address.address.lines,
          billingPostcode: address.address.postcode,
          updatedAt: new Date(),
        })
        .where(eq(customers.id, payerId)),
    ] as unknown as Parameters<typeof db.batch>[0]);
  } catch {
    return { ok: false, error: "That could not be saved." };
  }

  const comparison = compareWithQuote(existing.quotedTotalPence, totals.totalPence, subtotalOf(kept));

  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind: "invoice.edited",
    subjectType: "invoice",
    subjectId: invoiceId,
    detail: {
      lines: validated.lines.length + kept.length,
      totalPence: totals.totalPence,
      quotedPence: existing.quotedTotalPence,
      adjusted: comparison?.adjusted ?? false,
      payerChanged: payerId !== existing.billingCustomerId,
    },
  });

  return { ok: true, message: "Draft saved." };
}

/** Deleting a draft. Only a draft, and only one that drew no number. */
export async function discardInvoiceDraft(input: {
  session: Session;
  invoiceId: string;
}): Promise<InvoiceResult> {
  const { session, invoiceId } = input;
  assertCan(session.user.role, "invoice:write");
  if (session.scope.kind !== "all") return { ok: false, error: NOT_FOUND };

  const db = getDb();
  if (!db) return { ok: false, error: NO_DATABASE };
  if (!UUID.test(invoiceId)) return { ok: false, error: NOT_FOUND };

  const [existing] = await db
    .select({ status: invoices.status, number: invoices.number })
    .from(invoices)
    .where(eq(invoices.id, invoiceId))
    .limit(1);

  if (!existing) return { ok: false, error: NOT_FOUND };
  if (existing.status !== "draft") {
    return { ok: false, error: "Only a draft can be discarded. Void it instead." };
  }
  if (existing.number) {
    /*
      A number was drawn, so an issue was attempted. Deleting the row now
      would leave a gap nobody could account for, and would lose the fact
      that an attempt happened at all. Void it — that keeps both.
    */
    return {
      ok: false,
      error:
        "This draft already drew an invoice number when an issue was attempted. Void it rather than deleting it.",
    };
  }

  /*
    One statement, on the draft as it is now. Its lines and its hold on its jobs go with it by cascade, so an issue
    that landed in the meantime keeps everything.
  */
  const removed = await db
    .delete(invoices)
    .where(and(eq(invoices.id, invoiceId), eq(invoices.status, "draft"), sql`${invoices.number} IS NULL`))
    .returning({ id: invoices.id });
  if (removed.length === 0) {
    return { ok: false, error: "That draft changed a moment ago. Reload the page." };
  }

  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind: "invoice.discarded",
    subjectType: "invoice",
    subjectId: invoiceId,
  });

  return { ok: true, message: "Draft discarded." };
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

/** Only the throwaway demonstration and test database sets this; no deployment does (see `lib/db/disposable.ts`). */
const isDemonstration = () => process.env.BSCJ_DISPOSABLE_DB === "1";

type RenderSource = {
  invoice: LoadedInvoice;
  identity: BusinessIdentity;
  terms: InvoiceTerms;
  vat: VatPosition;
  /** The issue date as `YYYY-MM-DD`, or null for an unissued draft. */
  issuedOn: string | null;
};

/**
 * The data the painter is given.
 *
 * For an **issued** invoice this is built from the frozen snapshots, not from
 * the live settings or the live customer row — that is the whole point of
 * freezing them. For a **draft** it is built from what is current, because a
 * draft has nothing frozen and the preview is there to show what issuing now
 * would produce.
 */
function renderInputFor(source: RenderSource) {
  const { invoice } = source;
  /*
    Anything past draft has been issued once, including a voided invoice, so it is drawn from what was frozen at issue
    and never from today's settings or today's customer row.
  */
  const frozen = invoice.status !== "draft";
  const issued = isIssued(invoice.status);

  const snapshot =
    frozen && invoice.identitySnapshot && typeof invoice.identitySnapshot === "object"
      ? (invoice.identitySnapshot as {
          layout?: 1 | 2;
          identity?: BusinessIdentity;
          terms?: InvoiceTerms;
          vat?: VatPosition;
        })
      : null;

  const billing =
    frozen && invoice.billingSnapshot && typeof invoice.billingSnapshot === "object"
      ? (invoice.billingSnapshot as {
          payerName?: string;
          addressLines?: string[];
        })
      : null;

  /*
    An invoice issued before the issuer was recorded has no snapshot. It is **not** drawn with today's business
    details: that would put a company on a document it did not issue. Its issuer lines stay empty, it keeps the
    original layout, and the stored PDF is the record.
  */
  const legacyIssuer = frozen && !snapshot?.identity;

  /* A draft previews the date it would be due if it were issued on the day shown, where days are configured. */
  const dueDate =
    invoice.dueDate ?? (!frozen && source.issuedOn ? dueDateFrom(source.issuedOn, source.terms.paymentDueDays) : null);

  return {
    layout: (snapshot?.layout ?? (frozen ? 1 : 2)) as 1 | 2,
    legacyIssuer,
    identity: snapshot?.identity ?? (frozen ? EMPTY_BUSINESS_IDENTITY : source.identity),
    terms: snapshot?.terms ?? (frozen ? EMPTY_INVOICE_TERMS : source.terms),
    vat: snapshot?.vat ?? (frozen ? NOT_VAT_REGISTERED : source.vat),
    data: {
      number: invoice.number,
      date: source.issuedOn ? formatInvoiceDate(source.issuedOn) : null,
      dueDate: dueDate ? formatInvoiceDate(dueDate) : null,
      billingPeriod:
        invoice.periodStart && invoice.periodEnd ? periodLabel(invoice.periodStart, invoice.periodEnd) : null,
      payerName: billing?.payerName ?? invoice.payerCompany ?? invoice.payerName,
      billingAddressLines:
        billing?.addressLines ?? billingAddressLines(invoice.billingAddress),
      /* An issued invoice with no frozen address omits it rather than print today's property as history. */
      propertyLine: frozen && !invoice.propertyLineIsFrozen ? null : invoice.propertyLine,
      lines: invoice.lines.map((line) => ({
        description: line.description,
        quantity: line.quantity,
        unitPricePence: line.unitPricePence,
        totalPence: line.totalPence,
      })),
      subtotalPence: invoice.subtotalPence,
      vatPence: invoice.vatPence,
      totalPence: invoice.totalPence,
      draft: !issued && invoice.status !== "void",
      voided: invoice.status === "void",
      demonstration: isDemonstration(),
    },
  };
}

export type InvoicePreview = {
  svg: string;
  /** True for an invoice issued before the issuer was recorded: its preview carries no issuer details. */
  legacyIssuer: boolean;
  warnings: string[];
  blockers: IssueBlocker[];
  /**
   * For a monthly draft: a fingerprint of exactly what this preview shows. Issuing requires it back, so what is
   * issued is what somebody looked at. Null for every other invoice.
   */
  reviewToken: string | null;
};

/** Everything a person reviews on a monthly draft. The dates are left out: they follow the day it is issued. */
async function reviewTokenFor(invoice: LoadedInvoice, config: InvoiceConfiguration): Promise<string> {
  // The address comparisons shown beside the items are part of what was reviewed.
  const addresses = await serviceAddressFacts(invoice.lines.flatMap((l) => (l.jobId ? [l.jobId] : [])));
  return createHash("sha256")
    .update(
      JSON.stringify([
        invoice.id,
        invoice.revision,
        invoice.periodStart,
        invoice.periodEnd,
        invoice.lines.map((l) => [l.jobId, l.remedialId, l.description, l.quantity, l.unitPricePence, l.totalPence]),
        [invoice.subtotalPence, invoice.vatPence, invoice.totalPence],
        [invoice.payerCompany ?? invoice.payerName, billingAddressLines(invoice.billingAddress)],
        [config.identity, config.terms, config.vat],
        invoice.lines.map((l) => {
          const found = l.jobId ? addresses.get(l.jobId) : undefined;
          return found ? [found.booked, found.record, found.correction?.address ?? null] : null;
        }),
      ]),
    )
    .digest("hex");
}

/** What stops this draft being issued, from the row and, for a monthly one, from its jobs as they are now. */
async function blockersFor(invoice: LoadedInvoice, config: InvoiceConfiguration, now: Date): Promise<IssueBlocker[]> {
  const blockers = issueBlockers({
    status: invoice.status,
    lineCount: invoice.lines.length,
    totalPence: invoice.totalPence,
    billingAddress: invoice.billingAddress,
    missingSettings: config.missing,
    storageReady: config.storageReady,
  });
  if (invoice.periodStart && invoice.status === "draft") {
    const problems = await monthlyDraftProblems({ ...invoice, periodStart: invoice.periodStart }, now);
    if (problems.length > 0) blockers.push({ code: "monthly", message: problems.join(" ") });
  }
  if (invoice.status === "draft") {
    const problems = await furtherWorkProblems(invoice);
    if (problems.length > 0) blockers.push({ code: "further_work", message: problems.join(" ") });
  }
  return blockers;
}

/**
 * The preview, rendered from the same instructions as the PDF.
 *
 * Not a mock-up of the invoice in HTML. The same `paintInvoice` call, the same
 * wrapping and the same overflow warnings, so what an administrator approves
 * is what is issued — a separately built preview drifts, and the first anybody
 * hears of it is a customer holding a page with text over the footer.
 */
export async function previewInvoice(input: {
  session: Session;
  invoiceId: string;
}): Promise<InvoicePreview | null> {
  const { session, invoiceId } = input;
  assertCan(session.user.role, "invoice:read");

  const invoice = await loadInvoice(session.scope, invoiceId);
  if (!invoice) return null;

  const config = await configurationFor(invoice);

  const now = new Date();
  // A draft shows the date it would carry if it were issued now.
  const issuedOn = invoice.issuedOn ?? businessDate(now);

  const renderInput = renderInputFor({
    invoice,
    identity: config.identity,
    terms: config.terms,
    vat: config.vat,
    issuedOn,
  });
  const { svg, warnings } = renderInvoiceSvg(renderInput);

  return {
    svg,
    legacyIssuer: renderInput.legacyIssuer,
    warnings,
    blockers: await blockersFor(invoice, config, now),
    reviewToken: invoice.periodStart && invoice.status === "draft" ? await reviewTokenFor(invoice, config) : null,
  };
}

// ---------------------------------------------------------------------------
// Issuing
// ---------------------------------------------------------------------------

/**
 * Turning a draft into an invoice.
 *
 * The order matters, and each step is recoverable from the state the one
 * before it leaves:
 *
 * 1. **Re-check every blocker**, from the row. What the screen showed a
 *    minute ago is not evidence.
 * 2. **Draw the number**, once, and write it to the row. A retry finds the
 *    number already there and reuses it — which is what stops a failing
 *    provider or a dropped connection burning a value per attempt. This is
 *    also why a draft that has attempted issue keeps its number and can no
 *    longer simply be deleted.
 * 3. **Render the PDF** from the identity, terms and VAT position as they
 *    stand now, and freeze all three onto the invoice.
 * 4. **Store the bytes**, then write the document row and the status change
 *    together. Storage first, database second: a row pointing at a document
 *    that does not exist is unrecoverable, an orphaned object costs a
 *    fraction of a penny.
 * 5. **If the database write fails**, look for the row by its unique blob key
 *    before removing anything — a timeout can leave a committed row behind an
 *    error, and deleting then would destroy the bytes a real invoice points
 *    at. Certificates learned this the hard way (§20.f); the same rule
 *    applies here.
 */
export async function issueInvoice(input: {
  session: Session;
  invoiceId: string;
  /** Required for a monthly invoice: the `reviewToken` of the preview the person checked. */
  reviewed?: unknown;
}): Promise<InvoiceResult> {
  const { session, invoiceId } = input;
  assertCan(session.user.role, "invoice:write");
  if (session.scope.kind !== "all") return { ok: false, error: NOT_FOUND };
  return issueInvoiceAs(actorOf(session), invoiceId, input.reviewed);
}

export async function issueInvoiceAs(
  actor: Actor,
  invoiceId: string,
  reviewed?: unknown,
): Promise<InvoiceResult> {
  const db = getDb();
  if (!db) return { ok: false, error: NO_DATABASE };
  if (!UUID.test(invoiceId)) return { ok: false, error: NOT_FOUND };

  const invoice = await loadInvoice(SYSTEM_SCOPE, invoiceId);
  if (!invoice) return { ok: false, error: NOT_FOUND };

  // Never by the system: a monthly invoice is issued by a person who has just reviewed it.
  if (invoice.periodStart && !actor.userId) {
    return { ok: false, error: "A monthly invoice is only issued by the office, after review." };
  }

  // Nor anything with further work on it: whether that is charged is for a person to check.
  if (!actor.userId && invoice.lines.some((line) => line.remedialId !== null)) {
    return { ok: false, error: "An invoice with approved further work is only issued by the office." };
  }

  const config = await configurationFor(invoice);
  const issuedAt = new Date();

  const blockers = await blockersFor(invoice, config, issuedAt);

  if (blockers.length > 0) {
    return {
      ok: false,
      error: blockers.map((b) => b.message).join(" "),
      errors: Object.fromEntries(blockers.map((b) => [b.code, b.message])),
    };
  }

  if (invoice.periodStart && reviewed !== (await reviewTokenFor(invoice, config))) {
    const message =
      typeof reviewed === "string" && reviewed !== ""
        ? "This draft has changed since you reviewed it. Check it again, then issue. Nothing was issued."
        : "Review the draft and tick that you have checked it. Nothing was issued.";
    return { ok: false, error: message, errors: { reviewed: message } };
  }

  // -- What the document will say -----------------------------------------
  const issuedOn = businessDate(issuedAt);
  const dueDate = dueDateFrom(issuedOn, config.terms.paymentDueDays);
  const identitySnapshot = buildIdentitySnapshot(
    config.identity,
    config.vat,
    config.terms,
    issuedAt,
  );
  const billingSnapshot = {
    payerId: invoice.payerId,
    payerName: invoice.payerCompany ?? invoice.payerName,
    contactName: invoice.payerName,
    email: invoice.payerEmail,
    addressLines: billingAddressLines(invoice.billingAddress),
    /*
      The service address as it was when this invoice was issued, frozen with the
      payer. The property row stays editable, and an issued invoice must keep
      describing the address its PDF was drawn with.
    */
    propertyLine: invoice.propertyLine,
    /* The date printed on the document, so no screen has to work it out again. */
    issuedOn,
    capturedAt: issuedAt.toISOString(),
  };

  const draw = (number: string) =>
    renderInvoicePdf({
      layout: 2,
      identity: config.identity,
      terms: config.terms,
      vat: config.vat,
      data: {
        number,
        date: formatInvoiceDate(issuedOn),
        dueDate: dueDate ? formatInvoiceDate(dueDate) : null,
        billingPeriod:
          invoice.periodStart && invoice.periodEnd ? periodLabel(invoice.periodStart, invoice.periodEnd) : null,
        payerName: billingSnapshot.payerName,
        billingAddressLines: billingSnapshot.addressLines,
        propertyLine: invoice.propertyLine,
        lines: invoice.lines.map((line) => ({
          description: line.description,
          quantity: line.quantity,
          unitPricePence: line.unitPricePence,
          totalPence: line.totalPence,
        })),
        subtotalPence: invoice.subtotalPence,
        vatPence: invoice.vatPence,
        totalPence: invoice.totalPence,
        draft: false,
        voided: false,
        demonstration: isDemonstration(),
      },
    });

  /*
    Anything that would not print properly is refused **before a number is drawn**, so a draft that cannot be issued
    stays one that can simply be corrected or discarded.
  */
  const trial = draw(invoice.number ?? "BSCJ-000000");
  if (trial.warnings.length > 0) {
    return { ok: false, error: `${trial.warnings.join(" ")} Nothing was issued.` };
  }

  // -- The number, once ---------------------------------------------------
  let number = invoice.number;
  if (!number) {
    try {
      number = await allocateInvoiceNumber();
    } catch {
      return {
        ok: false,
        error: "An invoice number could not be allocated. Nothing was issued.",
      };
    }

    const claimed = await db
      .update(invoices)
      .set({ number, updatedAt: new Date() })
      .where(
        and(
          eq(invoices.id, invoiceId),
          eq(invoices.status, "draft"),
          sql`${invoices.number} IS NULL`,
        ),
      )
      .returning({ id: invoices.id });

    if (claimed.length === 0) {
      /*
        Somebody else got there first, between the load and here. Re-read
        rather than guess: if they allocated a number this attempt carries
        on with theirs, and the one drawn above is simply never used. A gap
        in the series is expected and documented; two invoices sharing a
        number is not.
      */
      const [current] = await db
        .select({ number: invoices.number, status: invoices.status })
        .from(invoices)
        .where(eq(invoices.id, invoiceId))
        .limit(1);

      if (!current?.number || current.status !== "draft") {
        return {
          ok: false,
          error:
            "That invoice was issued by somebody else a moment ago. Reload the page.",
        };
      }
      number = current.number;
    }
  }

  // -- The document -------------------------------------------------------
  const { bytes, warnings } = draw(number);

  if (warnings.length > 0) {
    /*
      Something would not fit on the page. Refused rather than issued
      truncated: the number is kept on the row, so correcting the
      description and pressing again reuses it.
    */
    return {
      ok: false,
      error: `${warnings.join(" ")} Nothing was issued; the invoice number is held for when you press again.`,
    };
  }

  const stored = await putDocument(bytes);
  if (!stored.ok) {
    return {
      ok: false,
      error: `${stored.error} Nothing was issued.`,
    };
  }

  const documentId = crypto.randomUUID();
  const filename = `${number}.pdf`;

  try {
    await db.batch([
      /*
        Still the same draft that was just rendered, or nothing lands. Two clicks racing, or a job taken off between
        the preview and here, produce one refusal and never a document that disagrees with its invoice.
      */
      lockInvoice(db, invoiceId),
      requireInvoiceState(db, invoiceId, { status: "draft", revision: invoice.revision }),
      ...(invoice.lines.some((line) => line.remedialId !== null) ? [requireFurtherWorkUnchanged(db, invoiceId)] : []),
      db.insert(documents).values({
        id: documentId,
        jobId: invoice.primaryJobId,
        agentOrganisationId: invoice.agentOrganisationId,
        kind: "invoice",
        blobKey: stored.key,
        filename,
        contentType: "application/pdf",
        sizeBytes: bytes.byteLength,
        uploadedBy: actor.userId,
      }),
      db
        .update(invoices)
        .set({
          status: "issued",
          number,
          issuedAt,
          issuedBy: actor.userId,
          dueDate,
          identitySnapshot,
          billingSnapshot,
          documentId,
          updatedAt: issuedAt,
        })
        .where(eq(invoices.id, invoiceId)),
      // One timeline entry per job charged: one for a single-job invoice.
      db.insert(activities).values(
        (invoice.periodStart ? [...new Set(invoice.lines.map((line) => line.jobId))] : [invoice.primaryJobId]).map((jobId) => ({
          jobId,
          agentOrganisationId: invoice.agentOrganisationId,
          kind: "invoice.issued",
          actor: timelineActor(actor),
          detail: { number, totalPence: invoice.totalPence },
        })),
      ),
    ] as unknown as Parameters<typeof db.batch>[0]);
  } catch {
    await cleanUpStoredInvoice(stored.key, actor, invoiceId);
    return {
      ok: false,
      error:
        "The invoice could not be recorded, or it changed or was issued a moment ago. Reload the page; any number drawn is held for it.",
    };
  }

  const comparison = compareWithQuote(invoice.quotedTotalPence, invoice.totalPence, furtherWorkPenceOf(invoice.lines));
  // The office has now decided what this job is charged, further work included.
  if (invoice.primaryJobId) await resolveAttention(jobAttentionKey(invoice.primaryJobId, ATTENTION_CODES.furtherWork));

  await recordAudit({
    actorUserId: actor.userId,
    actorDescription: actor.description,
    kind: "invoice.issued",
    subjectType: "invoice",
    subjectId: invoiceId,
    detail: {
      number,
      reference: invoice.jobReference,
      totalPence: invoice.totalPence,
      quotedPence: invoice.quotedTotalPence,
      adjusted: comparison?.adjusted ?? false,
      payerId: invoice.payerId,
      sizeBytes: bytes.byteLength,
    },
  });

  return { ok: true, message: `Issued as ${number}.`, invoiceId };
}

/**
 * What to do with the bytes when the row that should point at them failed.
 *
 * Never a blind delete. A timeout, a dropped connection or an aborted request
 * can leave the row **committed** while the client sees an error, and deleting
 * then destroys the document a real invoice points at.
 */
async function cleanUpStoredInvoice(
  blobKey: string,
  actor: Actor,
  invoiceId: string,
): Promise<void> {
  const db = getDb();
  if (!db) return;

  let found: { id: string }[] | null = null;
  try {
    found = await db
      .select({ id: documents.id })
      .from(documents)
      .where(eq(documents.blobKey, blobKey))
      .limit(1);
  } catch {
    found = null;
  }

  if (found === null) {
    // The check itself failed. Keep the object: an orphan costs a fraction
    // of a penny and a wrong delete cannot be undone.
    await recordAudit({
      actorUserId: actor.userId,
      actorDescription: actor.description,
      kind: "invoice.issue_uncertain",
      subjectType: "invoice",
      subjectId: invoiceId,
      detail: { blobKeyKept: true },
    });
    return;
  }

  if (found.length > 0) return; // It committed. Nothing to undo.

  await deleteDocument(blobKey);
}

// ---------------------------------------------------------------------------
// Settlement
// ---------------------------------------------------------------------------

/** How long a payment note may be. A sentence, not a ledger. */
export const MAX_PAID_NOTE = 300;
/** A void has to say why, and somebody has to be able to read it later. */
export const MAX_VOID_REASON = 500;

/**
 * Recording that the money arrived.
 *
 * **V2 takes no payments.** This is an administrator stating a fact they
 * observed somewhere else — a bank statement, a transfer, cash on the day —
 * and it is stored as exactly that: a date they give, a note they write, and
 * who recorded it.
 *
 * Only an issued or sent invoice can be paid. A draft has not been asked for,
 * and a voided one was withdrawn.
 */
export async function markInvoicePaid(input: {
  session: Session;
  invoiceId: string;
  paidOn: unknown;
  note: unknown;
}): Promise<InvoiceResult> {
  const { session, invoiceId } = input;
  assertCan(session.user.role, "invoice:write");
  if (session.scope.kind !== "all") return { ok: false, error: NOT_FOUND };

  const db = getDb();
  if (!db) return { ok: false, error: NO_DATABASE };
  if (!UUID.test(invoiceId)) return { ok: false, error: NOT_FOUND };

  const paidOn = typeof input.paidOn === "string" ? input.paidOn.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) {
    return {
      ok: false,
      error: "Enter the date the payment arrived.",
      errors: { paidOn: "A date, as YYYY-MM-DD." },
    };
  }

  const parsed = new Date(`${paidOn}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return { ok: false, error: "That is not a date.", errors: { paidOn: "Not a date." } };
  }
  // A payment cannot have arrived tomorrow, by the business's calendar.
  if (paidOn > businessDate(new Date())) {
    return {
      ok: false,
      error: "That date is in the future.",
      errors: { paidOn: "A payment cannot arrive in the future." },
    };
  }

  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (note.length > MAX_PAID_NOTE) {
    return {
      ok: false,
      error: "That note is too long.",
      errors: { note: `Keep it under ${MAX_PAID_NOTE} characters.` },
    };
  }

  const updated = await db
    .update(invoices)
    .set({
      status: "paid",
      paidOn,
      paidAt: new Date(),
      paidBy: session.user.id,
      paidNote: note === "" ? null : note,
      paidVia: "manual",
      updatedAt: new Date(),
    })
    .where(and(eq(invoices.id, invoiceId), inArray(invoices.status, ["issued", "sent"])))
    .returning({ id: invoices.id, number: invoices.number, jobId: invoices.primaryJobId });

  if (updated.length === 0) {
    return {
      ok: false,
      error:
        "Only an issued invoice can be marked paid. Reload the page to see where this one is.",
    };
  }

  try {
    await db.insert(activities).values({
      jobId: updated[0]!.jobId,
      kind: "invoice.paid",
      actor: `user:${session.user.id}`,
      detail: { number: updated[0]!.number, paidOn },
    });
  } catch {
    /* A missing timeline entry is not worth failing a recorded payment. */
  }

  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind: "invoice.paid",
    subjectType: "invoice",
    subjectId: invoiceId,
    detail: { number: updated[0]!.number, paidOn, hasNote: note !== "" },
  });

  /*
    A hosted payment page may still be open for this invoice. Closing it is
    best effort and cannot fail the payment just recorded; if it stays open and
    somebody pays through it, that money is recorded and flagged for a person.
  */
  await cancelOpenAttempts(invoiceId);

  return { ok: true, message: "Payment recorded." };
}

/**
 * Withdrawing an invoice.
 *
 * The only way to undo an issue, and it is deliberately not an edit: the row,
 * the number, the lines and the PDF all stay exactly as they were, and the
 * invoice reads `void` with a reason attached. Correcting an invoice means
 * voiding this one and raising another — which the partial unique index then
 * permits, because it ignores voided rows.
 *
 * **The number is never reused.** Two documents claiming to be `BSCJ-001004`
 * is a problem no amount of explanation fixes.
 */
export async function voidInvoice(input: {
  session: Session;
  invoiceId: string;
  reason: unknown;
}): Promise<InvoiceResult> {
  const { session, invoiceId } = input;
  assertCan(session.user.role, "invoice:write");
  if (session.scope.kind !== "all") return { ok: false, error: NOT_FOUND };

  const db = getDb();
  if (!db) return { ok: false, error: NO_DATABASE };
  if (!UUID.test(invoiceId)) return { ok: false, error: NOT_FOUND };

  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < 4) {
    return {
      ok: false,
      error: "Say why this invoice is being voided.",
      errors: { reason: "A short reason, which stays on the record." },
    };
  }
  if (reason.length > MAX_VOID_REASON) {
    return {
      ok: false,
      error: "That reason is too long.",
      errors: { reason: `Keep it under ${MAX_VOID_REASON} characters.` },
    };
  }

  /*
    Voided and its jobs released together, so a withdrawn invoice never keeps a job from being billed again — and never
    when money has been recorded against it. The lock comes first: a payment is recorded under the same lock, so one of
    the two wins cleanly, and the update below is evaluated after the lock is held, seeing the other's committed result.
  */
  const noPayment = sql`not exists (select 1 from "payment" vp where vp.invoice_id = ${invoiceId})`;
  const [, [updated]] = (await db.batch([
    lockInvoice(db, invoiceId),
    db
      .update(invoices)
      .set({
        status: "void",
        voidedAt: new Date(),
        voidedBy: session.user.id,
        voidReason: reason,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(invoices.id, invoiceId),
          ne(invoices.status, "void"),
          ne(invoices.status, "paid"),
          isNull(invoices.paidAt),
          noPayment,
        ),
      )
      .returning({ id: invoices.id, number: invoices.number, jobId: invoices.primaryJobId }),
    db
      .delete(invoiceJobs)
      .where(
        and(
          eq(invoiceJobs.invoiceId, invoiceId),
          sql`exists (select 1 from invoice vi where vi.id = ${invoiceId} and vi.status = 'void')`,
        ),
      ),
    // Further work is released with its job. Its line keeps `remedial_id`, as evidence of what was charged.
    db
      .delete(invoiceRemedials)
      .where(
        and(
          eq(invoiceRemedials.invoiceId, invoiceId),
          sql`exists (select 1 from invoice vi where vi.id = ${invoiceId} and vi.status = 'void')`,
        ),
      ),
  ] as unknown as Parameters<typeof db.batch>[0])) as unknown as [
    unknown,
    { id: string; number: string | null; jobId: string | null }[],
    unknown,
  ];

  if (!updated) {
    const [history] = await invoiceHasPaymentHistory(db, invoiceId);
    if (history?.has) return { ok: false, error: PAID_VOID_REFUSAL };
    return { ok: false, error: "That invoice is already void." };
  }

  try {
    // On a monthly invoice, every job it charged hears that it was withdrawn.
    const charged = updated.jobId
      ? [updated.jobId]
      : (await db.selectDistinct({ jobId: invoiceLines.jobId }).from(invoiceLines).where(eq(invoiceLines.invoiceId, invoiceId))).map(
          (line) => line.jobId,
        );
    await db.insert(activities).values(
      charged.map((jobId) => ({
        jobId,
        kind: "invoice.voided",
        actor: `user:${session.user.id}`,
        detail: { number: updated.number, reason },
      })),
    );
  } catch {
    /* ignored */
  }

  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind: "invoice.voided",
    subjectType: "invoice",
    subjectId: invoiceId,
    detail: { number: updated.number, reason },
  });

  await cancelOpenAttempts(invoiceId);

  return { ok: true, message: "Invoice voided. The number stays with it." };
}

/** For the invoice page: whether the ordinary void is closed because money has been recorded against it. */
export async function invoiceHasPaymentRecord(invoiceId: string): Promise<boolean> {
  const db = getDb();
  if (!db || !UUID.test(invoiceId)) return false;
  const [row] = await invoiceHasPaymentHistory(db, invoiceId);
  return row?.has === true;
}

// ---------------------------------------------------------------------------
// Counters
// ---------------------------------------------------------------------------

/** Completed jobs with no live invoice — the "to invoice" queue. */
export async function countJobsAwaitingInvoice(): Promise<number> {
  const db = getDb();
  if (!db) return 0;

  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(jobs)
    .where(and(eq(jobs.lifecycleStatus, "completed"), sql`not ${jobOnLiveInvoice()}`));

  return row?.count ?? 0;
}

/** Issued or sent, and not yet paid. */
export async function countUnpaidInvoices(): Promise<number> {
  const db = getDb();
  if (!db) return 0;

  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(invoices)
    .where(inArray(invoices.status, ["issued", "sent"]));

  return row?.count ?? 0;
}

export { EMPTY_BILLING_ADDRESS, isIssued, isEditable };
export type { BillingAddress };
