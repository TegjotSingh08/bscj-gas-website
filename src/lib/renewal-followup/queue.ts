import "server-only";

import { and, eq } from "drizzle-orm";

import { listDueWork, type DueWorkPage, type DueWorkRange, type DueWorkRow } from "@/lib/compliance/due-work";
import { getDb } from "@/lib/db/client";
import { agentOrganisations } from "@/lib/db/schema";
import { OFFICE_GAP } from "@/lib/jobs/batch-request";
import { loadBatchRows } from "@/lib/jobs/batch-service";

/**
 * One agency's renewals, with what stands between each and a visit.
 *
 * The dates, buckets and counts are `listDueWork`'s and the access rules are the
 * batch request's. This only puts the two side by side, so the queue cannot say
 * a property is ready that the request would then refuse.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type FollowUpRow = DueWorkRow & {
  /** What to ask the agency for before this can be requested. */
  missing: string | null;
  /** Said as well, because it changes who does the work, not whether it can be asked for. */
  note: string | null;
};

export type FollowUpPage = Omit<DueWorkPage, "rows"> & { rows: FollowUpRow[] };

export type Agency = { id: string; name: string };

/** An agency work can be requested for. Null for one that is switched off, unknown, or could not be read. */
export async function activeAgency(id: unknown): Promise<Agency | null> {
  const db = getDb();
  if (!db || typeof id !== "string" || !UUID.test(id)) return null;
  try {
    const [row] = await db
      .select({ id: agentOrganisations.id, name: agentOrganisations.name })
      .from(agentOrganisations)
      .where(and(eq(agentOrganisations.id, id), eq(agentOrganisations.isActive, true)))
      .limit(1);
    return row ?? null;
  } catch {
    return null;
  }
}

/** Null when either half could not be read: half a queue would look like a finished one. */
export async function followUpQueue(input: { organisationId: string; range: DueWorkRange; today: string; page?: number }): Promise<FollowUpPage | null> {
  const due = await listDueWork(input);
  if (!due) return null;
  const facts = await loadBatchRows(input.organisationId, [...new Set(due.rows.map((row) => row.propertyId))]);
  if (!facts) return null;
  const byId = new Map(facts.map((row) => [row.propertyId, row]));

  return {
    ...due,
    rows: due.rows.map((row) => {
      const property = byId.get(row.propertyId);
      return {
        ...row,
        missing: !property ? "This property changed while the page was loading. Load the page again." : property.gap ? OFFICE_GAP[property.gap] : null,
        note: !property || property.gap ? null : property.route === "no_email" ? "The tenant has no email, so BSCJ rings them." : property.route === "no_text" ? "The tenant cannot be texted at present, so BSCJ rings them." : null,
      };
    }),
  };
}
