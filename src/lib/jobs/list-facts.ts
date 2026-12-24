import "server-only";

import { and, eq, inArray, ne, sql } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { certificates, documents, invoices, jobAccess, jobs, properties } from "@/lib/db/schema";
import { includesGasSafetyRecord } from "@/lib/booking/products";
import { METHOD_LABELS, type AccessMethod } from "@/lib/access/model";
import { businessDate } from "@/lib/invoices/dates";
import { INVOICE_CHARGES_JOB } from "@/lib/invoices/claims";

/**
 * The separate states a job is in: its record, its bill, its money, its access.
 *
 * They are kept apart because they are different facts. A finished visit has
 * not necessarily produced a certificate, a released certificate has not been
 * invoiced, and an issued invoice has not been paid. One "status" column that
 * tried to say all four would be wrong about three of them.
 *
 * Read for the jobs already on the page, by id. The ids come from a scoped
 * query, so this decides nothing about who may see what. The access column
 * names the method only; the key-safe details are not read here.
 */

export type StateTone = "neutral" | "info" | "good" | "warn" | "bad";
export type StateLabel = { label: string; tone: StateTone };

export type JobFacts = {
  address: string | null;
  certificate: StateLabel;
  invoice: StateLabel & { id: string | null; number: string | null };
  payment: StateLabel;
  access: StateLabel;
};

export function certificateState(input: {
  productId: string;
  lifecycleStatus: string;
  released: boolean;
  waiting: boolean;
  returned: boolean;
}): StateLabel {
  if (!includesGasSafetyRecord(input.productId)) return { label: "Not needed", tone: "neutral" };
  if (input.waiting) return { label: input.released ? "Correction to review" : "To review", tone: "warn" };
  if (input.released) return { label: "Released", tone: "good" };
  if (input.lifecycleStatus === "cancelled") return { label: "None", tone: "neutral" };
  if (input.returned) return { label: "Back with the engineer", tone: "warn" };
  if (["in_progress", "completed", "remedial_required"].includes(input.lifecycleStatus)) return { label: "Not sent in yet", tone: "warn" };
  return { label: "After the visit", tone: "neutral" };
}

export function billingState(input: {
  lifecycleStatus: string;
  invoice: { status: string; dueDate: string | null } | null;
  today: string;
}): { invoice: StateLabel; payment: StateLabel } {
  const { invoice } = input;
  if (!invoice) {
    return input.lifecycleStatus === "completed"
      ? { invoice: { label: "Not invoiced", tone: "warn" }, payment: { label: "Nothing asked for yet", tone: "neutral" } }
      : { invoice: { label: input.lifecycleStatus === "cancelled" ? "None" : "After the visit", tone: "neutral" }, payment: { label: "None recorded", tone: "neutral" } };
  }
  if (invoice.status === "draft") return { invoice: { label: "Draft", tone: "info" }, payment: { label: "Nothing asked for yet", tone: "neutral" } };
  const issued: StateLabel = { label: invoice.status === "sent" ? "Sent" : "Issued", tone: "info" };
  if (invoice.status === "paid") return { invoice: { label: "Issued", tone: "info" }, payment: { label: "Payment recorded", tone: "good" } };
  const late = invoice.dueDate !== null && invoice.dueDate < input.today;
  return { invoice: issued, payment: late ? { label: "Overdue", tone: "bad" } : { label: "Unpaid", tone: "warn" } };
}

export async function jobFacts(ids: readonly string[], now: Date = new Date()): Promise<Map<string, JobFacts> | null> {
  const db = getDb();
  if (!db) return null;
  if (ids.length === 0) return new Map();
  const wanted = [...ids];
  const today = businessDate(now);

  try {
    const [base, released, docs, bills] = await Promise.all([
      db
        .select({ id: jobs.id, productId: jobs.productId, status: jobs.lifecycleStatus, appointmentStart: jobs.appointmentStart, tenancyId: jobs.tenancyId, organisationId: jobs.agentOrganisationId, method: jobAccess.method, collectionState: jobAccess.collectionState, house: properties.houseOrName, street: properties.street })
        .from(jobs)
        .leftJoin(jobAccess, eq(jobAccess.jobId, jobs.id))
        .leftJoin(properties, eq(properties.id, jobs.propertyId))
        .where(inArray(jobs.id, wanted)),
      db.select({ jobId: certificates.jobId }).from(certificates).where(and(inArray(certificates.jobId, wanted), eq(certificates.status, "issued"))),
      db
        .select({ jobId: documents.jobId, returnedAt: documents.returnedAt, uploadedAt: documents.uploadedAt })
        .from(documents)
        .leftJoin(certificates, eq(certificates.documentId, documents.id))
        .where(and(inArray(documents.jobId, wanted), eq(documents.kind, "certificate"), sql`${certificates.id} is null`)),
      db
        .select({ jobId: jobs.id, id: invoices.id, number: invoices.number, status: invoices.status, dueDate: invoices.dueDate })
        .from(jobs)
        .innerJoin(invoices, INVOICE_CHARGES_JOB)
        .where(and(inArray(jobs.id, wanted), ne(invoices.status, "void"))),
    ]);

    return new Map(
      base.map((job) => {
        const waitingDocs = docs.filter((d) => d.jobId === job.id);
        const bill = bills.find((b) => b.jobId === job.id) ?? null;
        const billing = billingState({ lifecycleStatus: job.status, invoice: bill, today });
        const method = job.method as AccessMethod | null;
        const access: StateLabel = method
          ? { label: METHOD_LABELS[method], tone: method === "collect_keys" && job.collectionState === "requested" ? "warn" : "neutral" }
          : job.tenancyId
            ? { label: "Through the tenant", tone: "neutral" }
            : { label: job.organisationId ? "Not recorded" : "With the customer", tone: job.organisationId ? "warn" : "neutral" };
        return [
          job.id,
          {
            address: [job.house, job.street].filter(Boolean).join(" ") || null,
            certificate: certificateState({
              productId: job.productId,
              lifecycleStatus: job.status,
              released: released.some((c) => c.jobId === job.id),
              waiting: waitingDocs.some((d) => d.returnedAt === null),
              returned: waitingDocs.length > 0 && waitingDocs.every((d) => d.returnedAt !== null),
            }),
            invoice: { ...billing.invoice, id: bill?.id ?? null, number: bill?.number ?? null },
            payment: billing.payment,
            access,
          },
        ] as const;
      }),
    );
  } catch {
    return null;
  }
}
