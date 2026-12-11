import "server-only";

import { and, eq, like } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { businessSettings } from "@/lib/db/schema";
import { MAPPING_VERSION, parseSavedMapping, type ColumnMapping } from "./mapping";

/**
 * The column meanings an agency confirmed for one of its import sources.
 *
 * Kept in the existing settings table, the same way the BSCJ-written profile is, with the **organisation and the source
 * in the key**: there is no shared row on which a query could forget a `WHERE`. It is what the agency itself confirmed
 * on a preview, and it only changes which heading feeds which field. Everything that decides how a value is read or
 * what may happen to a record (the second-name role, date order, missing-contact policy) stays in BSCJ's profile.
 */
export const mappingKey = (organisationId: string, source: string) => `portfolio-import-mapping:${organisationId}:${source}`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function readMapping(organisationId: string, source: string): Promise<ColumnMapping | null> {
  const db = getDb();
  if (!db || !UUID.test(organisationId)) return null;
  try {
    const [row] = await db
      .select({ value: businessSettings.value })
      .from(businessSettings)
      .where(eq(businessSettings.key, mappingKey(organisationId, source)))
      .limit(1);
    return row ? (parseSavedMapping(row.value)?.columns ?? null) : null;
  } catch {
    return null;
  }
}

/** Saves what the agency confirmed. A failure never fails the import it follows. */
export async function writeMapping(input: {
  organisationId: string;
  source: string;
  columns: ColumnMapping;
  actorUserId: string;
}): Promise<boolean> {
  const db = getDb();
  if (!db || !UUID.test(input.organisationId)) return false;
  const value = { version: MAPPING_VERSION, columns: input.columns, updatedAt: new Date().toISOString() };
  try {
    await db
      .insert(businessSettings)
      .values({ key: mappingKey(input.organisationId, input.source), value, updatedBy: input.actorUserId })
      .onConflictDoUpdate({
        target: businessSettings.key,
        set: { value, updatedBy: input.actorUserId, updatedAt: new Date() },
      });
    return true;
  } catch {
    return false;
  }
}

/** The sources this agency has confirmed a mapping for, for the "which export is this?" choice. */
export async function listSources(organisationId: string): Promise<string[]> {
  const db = getDb();
  if (!db || !UUID.test(organisationId)) return [];
  try {
    const prefix = `portfolio-import-mapping:${organisationId}:`;
    const rows = await db
      .select({ key: businessSettings.key })
      .from(businessSettings)
      .where(and(like(businessSettings.key, `${prefix}%`)));
    return rows.map((row) => row.key.slice(prefix.length)).sort();
  } catch {
    return [];
  }
}
