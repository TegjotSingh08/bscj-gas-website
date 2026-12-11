import "server-only";

import { and, eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { propertyImportLinks } from "@/lib/db/schema";
import { mergeLast, parseLast, groupsOfRecord, type GroupKey } from "./updates";
import type { ImportRecord } from "./rows";

/**
 * Remembering what an export said about a property, once it has been applied or found to agree.
 *
 * A failure here never fails the property write it follows: the property is already right, and the worst outcome is
 * that the next upload has less to compare against and so asks for review rather than assuming. The one thing it
 * reports is a reference that another property of this source already holds, which is a real conflict.
 */
export async function recordLink(input: {
  organisationId: string;
  source: string;
  propertyId: string;
  externalRef?: string | null;
  record: ImportRecord;
  groups: readonly GroupKey[];
  importId: string;
}): Promise<{ ok: true } | { ok: false; reason: "reference_in_use" | "failed" }> {
  const db = getDb();
  if (!db) return { ok: false, reason: "failed" };

  try {
    const [existing] = await db
      .select({ id: propertyImportLinks.id, lastValues: propertyImportLinks.lastValues, externalRef: propertyImportLinks.externalRef })
      .from(propertyImportLinks)
      .where(
        and(
          eq(propertyImportLinks.agentOrganisationId, input.organisationId),
          eq(propertyImportLinks.source, input.source),
          eq(propertyImportLinks.propertyId, input.propertyId),
        ),
      )
      .limit(1);

    const lastValues = mergeLast(existing ? parseLast(existing.lastValues) : {}, groupsOfRecord(input.record), input.groups);

    if (existing) {
      // A reference already recorded for this property is never replaced by an import; a conflict was reviewed instead.
      const externalRef = existing.externalRef ?? input.externalRef ?? null;
      await db
        .update(propertyImportLinks)
        .set({ lastValues, externalRef, lastImportId: input.importId, lastSeenAt: new Date() })
        .where(eq(propertyImportLinks.id, existing.id));
    } else {
      await db.insert(propertyImportLinks).values({
        agentOrganisationId: input.organisationId,
        source: input.source,
        propertyId: input.propertyId,
        externalRef: input.externalRef ?? null,
        lastValues,
        lastImportId: input.importId,
      });
    }
    return { ok: true };
  } catch (error) {
    const code = (error as { code?: string; cause?: { code?: string } })?.code ?? (error as { cause?: { code?: string } })?.cause?.code;
    if (code === "23505") return { ok: false, reason: "reference_in_use" };
    return { ok: false, reason: "failed" };
  }
}
