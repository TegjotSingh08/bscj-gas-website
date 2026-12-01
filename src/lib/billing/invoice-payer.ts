import "server-only";

import { and, asc, eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { agentOrganisations, customers } from "@/lib/db/schema";

/**
 * Who is invoiced for work an agency books.
 *
 * `landlord` is what every agency has had since the product began and remains the default for any agency
 * the office has not changed. `agency` bills the agency itself. The choice is per agency, set by the
 * office, and it is read **only when a job is created**: a job's billing customer is fixed at booking, so
 * changing an agency's setting never touches an existing job, an issued invoice, or any other agency.
 */
export type InvoicePayer = "landlord" | "agency";

export const INVOICE_PAYERS: readonly InvoicePayer[] = ["landlord", "agency"];

export function parseInvoicePayer(value: unknown): InvoicePayer | null {
  return typeof value === "string" && (INVOICE_PAYERS as readonly string[]).includes(value) ? (value as InvoicePayer) : null;
}

type Db = NonNullable<ReturnType<typeof getDb>>;

/**
 * The customer record that represents the agency as a payer: found if one exists for this organisation, made
 * from the organisation's own details if not. Never a customer belonging to another organisation, and never
 * invented details: a missing billing address stays missing, and issuing an invoice already refuses without one.
 */
export async function agencyPayerCustomerId(db: Db, organisationId: string): Promise<string | null> {
  const [existing] = await db
    .select({ id: customers.id })
    .from(customers)
    .where(and(eq(customers.agentOrganisationId, organisationId), eq(customers.type, "letting_agent"), eq(customers.isActive, true)))
    .orderBy(asc(customers.createdAt))
    .limit(1);
  if (existing) return existing.id;

  const [org] = await db.select().from(agentOrganisations).where(eq(agentOrganisations.id, organisationId)).limit(1);
  if (!org) return null;

  const lines = [org.billingLine1, org.billingLine2, org.billingTown].map((l) => (l ?? "").trim()).filter(Boolean);
  const [created] = await db
    .insert(customers)
    .values({
      agentOrganisationId: organisationId,
      type: "letting_agent",
      name: org.name,
      company: org.legalName ?? null,
      email: org.email,
      phone: org.phone ?? null,
      billingAddressLines: lines.length > 0 ? lines : null,
      billingPostcode: org.billingPostcode ?? null,
    })
    .returning({ id: customers.id });
  return created?.id ?? null;
}

/** The billing customer for a job about to be created: the landlord unless this agency is set to be invoiced itself. */
export async function billingCustomerForNewJob(db: Db, organisationId: string, landlordId: string): Promise<string> {
  const [org] = await db
    .select({ invoicePayer: agentOrganisations.invoicePayer })
    .from(agentOrganisations)
    .where(eq(agentOrganisations.id, organisationId))
    .limit(1);
  if (parseInvoicePayer(org?.invoicePayer) !== "agency") return landlordId;
  return (await agencyPayerCustomerId(db, organisationId)) ?? landlordId;
}

/** An agency's current setting. A missing or unreadable value is the long-standing default, never a guess. */
export async function invoicePayerFor(organisationId: string): Promise<InvoicePayer> {
  const db = getDb();
  if (!db) return "landlord";
  const [org] = await db
    .select({ invoicePayer: agentOrganisations.invoicePayer })
    .from(agentOrganisations)
    .where(eq(agentOrganisations.id, organisationId))
    .limit(1);
  return parseInvoicePayer(org?.invoicePayer) ?? "landlord";
}

/**
 * Sets who is invoiced for this agency's **new** jobs. Returns the previous and new values, or null when the
 * organisation does not exist. Existing jobs and invoices are deliberately not touched.
 */
export async function setInvoicePayer(organisationId: string, payer: InvoicePayer): Promise<{ from: InvoicePayer; to: InvoicePayer } | null> {
  const db = getDb();
  if (!db) return null;
  const from = await invoicePayerFor(organisationId);
  const updated = await db
    .update(agentOrganisations)
    .set({ invoicePayer: payer, updatedAt: new Date() })
    .where(eq(agentOrganisations.id, organisationId))
    .returning({ id: agentOrganisations.id });
  return updated.length > 0 ? { from, to: payer } : null;
}

/**
 * How the work an agency pays for is invoiced: one invoice per job (the default), or once a month where the agency has
 * agreed to it. Landlord-paid work is invoiced per job whatever this says.
 */
export type BillingCycle = "per_job" | "monthly";

export function parseBillingCycle(value: unknown): BillingCycle | null {
  return value === "per_job" || value === "monthly" ? value : null;
}

export type SetBillingCycleResult =
  | { status: "set"; from: BillingCycle; to: BillingCycle }
  | { status: "not_found" }
  /** Monthly billing starts only for an agency that is invoiced itself. */
  | { status: "agency_not_payer" };

/**
 * Sets the agency's billing cycle. No invoice is changed: an existing draft or issued invoice keeps its jobs, and
 * the new setting decides how jobs that no invoice holds are billed from now on.
 */
export async function setBillingCycle(organisationId: string, cycle: BillingCycle): Promise<SetBillingCycleResult> {
  const db = getDb();
  if (!db) return { status: "not_found" };
  const [org] = await db
    .select({ cycle: agentOrganisations.billingCycle, payer: agentOrganisations.invoicePayer })
    .from(agentOrganisations)
    .where(eq(agentOrganisations.id, organisationId))
    .limit(1);
  if (!org) return { status: "not_found" };
  if (cycle === "monthly" && org.payer !== "agency") return { status: "agency_not_payer" };
  await db
    .update(agentOrganisations)
    .set({ billingCycle: cycle, updatedAt: new Date() })
    .where(eq(agentOrganisations.id, organisationId));
  return { status: "set", from: parseBillingCycle(org.cycle) ?? "per_job", to: cycle };
}
