import "server-only";

import { and, eq, or, isNull, sql } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { agentOrganisations, customers } from "@/lib/db/schema";
import type { OrganisationInput } from "./validation";

/**
 * Editing an agency's contact and billing details, office only.
 *
 * **There is one billing record, not two.** The agency's details live on the organisation. The record an agency-paid
 * invoice is addressed to is a `customer` row of type `letting_agent`, made from those details the first time a job
 * is booked on the agency's own account (`agencyPayerCustomerId`). This function keeps the two together without
 * ever overwriting a deliberate change:
 *
 * - each detail on the payer record is updated **only if it still holds what the organisation held before** (or is
 *   empty). A detail that differs — for example a billing address typed on an invoice draft, which is saved to the
 *   payer record — is kept and reported, never silently replaced;
 * - issued invoices are untouched by construction: they are drawn from the snapshot frozen at issue;
 * - landlord records, jobs, the payer preference and other agencies are not touched at all.
 *
 * An invoice draft reads the payer record when it is opened, so saved agency details appear in a draft (a) when the
 * draft is first created, and (b) in an existing draft's next view if the draft's own address was never changed.
 */
export type DetailsResult =
  | { status: "updated"; synced: string[]; kept: string[]; noPayerRecord: boolean }
  | { status: "not_found" }
  | { status: "not_configured" };

const billingLines = (o: { billingLine1: string | null; billingLine2: string | null; billingTown: string | null }) => {
  const lines = [o.billingLine1, o.billingLine2, o.billingTown].map((l) => (l ?? "").trim()).filter(Boolean);
  return lines.length > 0 ? lines : null;
};

export async function updateOrganisationDetails(organisationId: string, input: OrganisationInput): Promise<DetailsResult> {
  const db = getDb();
  if (!db) return { status: "not_configured" };

  const [before] = await db.select().from(agentOrganisations).where(eq(agentOrganisations.id, organisationId)).limit(1);
  if (!before) return { status: "not_found" };

  await db
    .update(agentOrganisations)
    .set({
      name: input.name,
      legalName: input.legalName,
      companyNumber: input.companyNumber,
      email: input.email,
      phone: input.phone,
      billingLine1: input.billingLine1,
      billingLine2: input.billingLine2,
      billingTown: input.billingTown,
      billingPostcode: input.billingPostcode,
      notes: input.notes,
      updatedAt: new Date(),
    })
    .where(eq(agentOrganisations.id, organisationId));

  const [payer] = await db
    .select({ id: customers.id })
    .from(customers)
    .where(and(eq(customers.agentOrganisationId, organisationId), eq(customers.type, "letting_agent"), eq(customers.isActive, true)))
    .orderBy(customers.createdAt)
    .limit(1);
  if (!payer) return { status: "updated", synced: [], kept: [], noPayerRecord: true };

  const synced: string[] = [];
  const kept: string[] = [];
  const on = (id: string) => eq(customers.id, id);

  /** One text detail: written only where the payer record still matches the old organisation value (or is empty). */
  async function text(label: string, column: "name" | "company" | "email" | "phone" | "billingPostcode", oldValue: string | null, newValue: string | null) {
    if ((oldValue ?? null) === (newValue ?? null)) return;
    const col = customers[column];
    const done = await db!
      .update(customers)
      .set({ [column]: newValue, updatedAt: new Date() })
      .where(and(on(payer.id), oldValue === null ? or(isNull(col), eq(col, "")) : or(isNull(col), eq(col, ""), eq(col, oldValue))))
      .returning({ id: customers.id });
    (done.length > 0 ? synced : kept).push(label);
  }

  await text("name", "name", before.name, input.name);
  await text("legal entity", "company", before.legalName, input.legalName);
  await text("email", "email", before.email, input.email);
  await text("phone", "phone", before.phone, input.phone);
  await text("postcode", "billingPostcode", before.billingPostcode, input.billingPostcode);

  const oldLines = billingLines(before);
  const newLines = billingLines(input);
  if (JSON.stringify(oldLines) !== JSON.stringify(newLines)) {
    const done = await db
      .update(customers)
      .set({ billingAddressLines: newLines, updatedAt: new Date() })
      .where(
        and(
          on(payer.id),
          oldLines === null
            ? or(isNull(customers.billingAddressLines), sql`${customers.billingAddressLines} = '[]'::jsonb`)
            : or(isNull(customers.billingAddressLines), sql`${customers.billingAddressLines} = ${JSON.stringify(oldLines)}::jsonb`),
        ),
      )
      .returning({ id: customers.id });
    (done.length > 0 ? synced : kept).push("billing address");
  }

  return { status: "updated", synced, kept, noPayerRecord: false };
}
