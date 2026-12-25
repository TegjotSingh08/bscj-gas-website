import "server-only";

import { and, eq, inArray, isNull } from "drizzle-orm";

import { recordAudit } from "@/lib/audit/record";
import { assertCan } from "@/lib/auth/roles";
import type { Session } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { activities, invoiceLines, invoices, jobs, properties, remedials } from "@/lib/db/schema";
import { liveInvoicesForJobs, lockInvoice, requireInvoiceState } from "./claims";
import type { InvoiceResult } from "./invoices";
import { furtherWorkDescription } from "./further-work-model";
import { monthlyFurtherWorkDescription, monthlyLineFor } from "./monthly-model";
import { parseCorrection, snapshotAddress, validateCorrection, type AddressCorrection } from "./service-address";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ServiceAddressFacts = {
  jobId: string;
  reference: string;
  /** Saved on the job when the work was taken. */
  booked: string | null;
  /** The property record as it is now. */
  record: string | null;
  correction: AddressCorrection | null;
};

const columns = {
  jobId: jobs.id,
  reference: jobs.reference,
  snapshot: jobs.propertySnapshot,
  correction: jobs.invoiceAddressCorrection,
  houseOrName: properties.houseOrName,
  street: properties.street,
  town: properties.town,
  postcode: properties.postcode,
};

/** What is known about the address of each job, for the office to compare. */
export async function serviceAddressFacts(jobIds: readonly string[]): Promise<Map<string, ServiceAddressFacts>> {
  const db = getDb();
  const ids = jobIds.filter((id) => UUID.test(id));
  if (!db || ids.length === 0) return new Map();
  const rows = await db
    .select(columns)
    .from(jobs)
    .leftJoin(properties, eq(properties.id, jobs.propertyId))
    .where(inArray(jobs.id, ids));
  return new Map(
    rows.map((row) => [
      row.jobId,
      {
        jobId: row.jobId,
        reference: row.reference,
        booked: snapshotAddress(row.snapshot),
        record: snapshotAddress(row),
        correction: parseCorrection(row.correction),
      },
    ]),
  );
}

/**
 * Setting or clearing the address invoices for a job must print.
 *
 * `mode`: `typed` (an address and a reason), `record` (use the property record as it is now) or `clear`.
 *
 * The job keeps its property and what was booked. An open draft that holds the job is brought up to date in the same
 * transaction, so what was reviewed before no longer counts. **An issued invoice is never touched**: to bill the
 * corrected address, it is voided and a replacement prepared.
 */
export async function setInvoiceAddress(input: {
  session: Session;
  jobId: string;
  mode: unknown;
  address?: unknown;
  reason?: unknown;
}): Promise<InvoiceResult> {
  const { session, jobId } = input;
  assertCan(session.user.role, "invoice:write");
  const notFound: InvoiceResult = { ok: false, error: "That job could not be found." };
  if (session.scope.kind !== "all") return notFound;
  const db = getDb();
  if (!db) return { ok: false, error: "The database is not available." };
  if (!UUID.test(jobId)) return notFound;
  const mode = input.mode;
  if (mode !== "typed" && mode !== "record" && mode !== "clear") return { ok: false, error: "Choose what to do." };

  const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId)).limit(1);
  if (!job) return notFound;
  const facts = (await serviceAddressFacts([jobId])).get(jobId);
  if (!facts) return notFound;

  let correction: AddressCorrection | null = null;
  if (mode !== "clear") {
    if (mode === "record" && !facts.record) return { ok: false, error: "The property record has no complete address." };
    const checked = validateCorrection(
      mode === "record" ? facts.record : input.address,
      mode === "record" ? (typeof input.reason === "string" && input.reason.trim() ? input.reason : "The property record is correct.") : input.reason,
    );
    if (!checked.ok) return { ok: false, error: "That address could not be saved.", errors: checked.errors };
    correction = { address: checked.address, reason: checked.reason, setBy: session.user.id, setAt: new Date().toISOString() };
  } else if (!facts.correction) {
    return { ok: false, error: "There is no correction to remove." };
  }

  const links = await liveInvoicesForJobs(db, [jobId]);
  const draftLink = links.find((link) => link.status === "draft");
  const issuedLink = links.find((link) => link.status !== "draft");
  const update = db.update(jobs).set({ invoiceAddressCorrection: correction, updatedAt: new Date() }).where(eq(jobs.id, jobId));

  try {
    if (!draftLink) {
      await update;
    } else {
      const [draft] = await db.select({ revision: invoices.revision }).from(invoices).where(eq(invoices.id, draftLink.invoiceId)).limit(1);
      if (!draft) return { ok: false, error: "That draft changed a moment ago. Reload the page." };
      const statements: unknown[] = [
        lockInvoice(db, draftLink.invoiceId),
        requireInvoiceState(db, draftLink.invoiceId, { status: "draft", revision: draft.revision }),
        update,
      ];
      if (draftLink.periodStart) {
        // A monthly item carries its address in its description, so the item is written again.
        const line = job.completedAt
          ? monthlyLineFor({ ...job, completedAt: job.completedAt, invoiceAddressCorrection: correction })
          : null;
        if (!line?.ok) {
          return {
            ok: false,
            error: "Without that correction this job cannot be shown on the monthly draft. Take it off the draft first.",
          };
        }
        statements.push(
          db
            .update(invoiceLines)
            .set({ description: line.description })
            .where(and(eq(invoiceLines.invoiceId, draftLink.invoiceId), eq(invoiceLines.jobId, jobId), isNull(invoiceLines.remedialId))),
        );
        // Its further work carries the same address, each on a line of its own.
        const further = await db
          .select({ lineId: invoiceLines.id, description: remedials.description })
          .from(invoiceLines)
          .innerJoin(remedials, eq(remedials.id, invoiceLines.remedialId))
          .where(and(eq(invoiceLines.invoiceId, draftLink.invoiceId), eq(invoiceLines.jobId, jobId)));
        for (const item of further) {
          const description = monthlyFurtherWorkDescription(line.description, furtherWorkDescription(item.description));
          if (description) statements.push(db.update(invoiceLines).set({ description }).where(eq(invoiceLines.id, item.lineId)));
        }
      }
      statements.push(
        db.update(invoices).set({ revision: draft.revision + 1, updatedAt: new Date() }).where(eq(invoices.id, draftLink.invoiceId)),
      );
      await db.batch(statements as unknown as Parameters<typeof db.batch>[0]);
    }
  } catch {
    return { ok: false, error: "That could not be saved, or the draft changed or was issued a moment ago. Reload the page." };
  }

  const kind = correction ? "invoice.address_corrected" : "invoice.address_correction_removed";
  await db
    .insert(activities)
    .values({
      jobId,
      propertyId: job.propertyId,
      // Office history only: an agency's timeline does not carry billing corrections.
      kind,
      actor: `user:${session.user.id}`,
      detail: { reason: correction?.reason ?? null },
    })
    .catch(() => undefined);
  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind,
    subjectType: "job",
    subjectId: jobId,
    detail: {
      reference: job.reference,
      from: facts.correction?.address ?? null,
      to: correction?.address ?? null,
      reason: correction?.reason ?? null,
    },
  });

  const saved = correction ? "Address saved for this job's invoices." : "Correction removed.";
  return {
    ok: true,
    message: issuedLink
      ? `${saved} The invoice already issued is unchanged: to bill this address, void it and prepare a replacement.`
      : saved,
  };
}
