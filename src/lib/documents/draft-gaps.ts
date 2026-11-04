import "server-only";

import { eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { certificateDrafts } from "@/lib/db/schema";
import { summariseDraft, type DraftSummary } from "./draft-summary";

/**
 * What a submitted record left blank that a reviewer should know about.
 *
 * Informational only. There is no policy here that a record must carry a
 * landlord address — the application does not hold one for the customer, and
 * a property address is never copied into its place — so this does not block
 * a release. It exists so the person about to say "I have read this" is told
 * about the gap beside the control rather than having to find it in a PDF.
 */
export type DraftGaps = { landlordAddress: boolean; landlordPostcode: boolean };

export function gapsFromFields(fields: unknown): DraftGaps {
  const bag =
    typeof fields === "object" && fields !== null
      ? (fields as Record<string, unknown>)
      : {};
  const blank = (key: string) =>
    typeof bag[key] !== "string" || (bag[key] as string).trim() === "";
  return {
    landlordAddress: blank("landlordAddress"),
    landlordPostcode: blank("landlordPostcode"),
  };
}

/** The gaps in a job's draft, or null when no draft exists. Admin-only callers. */
export async function draftGapsFor(jobId: string): Promise<DraftGaps | null> {
  const db = getDb();
  if (!db) return null;
  const [row] = await db
    .select({ fields: certificateDrafts.fields })
    .from(certificateDrafts)
    .where(eq(certificateDrafts.jobId, jobId))
    .limit(1);
  return row ? gapsFromFields(row.fields) : null;
}

/** The office's fuller summary of a job's draft, or null when no draft exists. Admin-only callers. */
export async function draftSummaryForOffice(jobId: string): Promise<DraftSummary | null> {
  const db = getDb();
  if (!db) return null;
  const [row] = await db
    .select({ fields: certificateDrafts.fields })
    .from(certificateDrafts)
    .where(eq(certificateDrafts.jobId, jobId))
    .limit(1);
  return row ? summariseDraft(row.fields) : null;
}
