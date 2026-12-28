import "server-only";

import { eq, sql } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { certificateDrafts } from "@/lib/db/schema";
import { sanitiseDraftFields } from "./certificate-draft-fields";
import { awaitsOnlySignature } from "./certificate-signatures";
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

/**
 * The office's fuller summary of what a *submitted document* left unanswered.
 *
 * Bound to the document: the draft names the document it was submitted as
 * (`submittedDocumentId`) and is locked while that holds, so its fields are what
 * the PDF was drawn from. Once the office returns the record the link is cleared
 * and the engineer edits the draft again; from then on the fields no longer
 * describe any document, so this returns null rather than describe an edit in
 * progress. Admin-only callers.
 */
export async function draftSummaryForOffice(
  jobId: string,
): Promise<{ documentId: string; summary: DraftSummary } | null> {
  const db = getDb();
  if (!db) return null;
  const [row] = await db
    .select({ fields: certificateDrafts.fields, documentId: certificateDrafts.submittedDocumentId })
    .from(certificateDrafts)
    .where(eq(certificateDrafts.jobId, jobId))
    .limit(1);
  if (!row || !row.documentId) return null;
  return { documentId: row.documentId, summary: summariseDraft(row.fields) };
}

export type OfficeRecord = "none" | "started" | "to_sign" | "sent";

/** How far the form for a visit has got, for the office's job page. Null when it could not be read. */
export async function officeRecordState(jobId: string): Promise<OfficeRecord | null> {
  const db = getDb();
  if (!db) return null;
  try {
    const [row] = await db
      .select({ fields: certificateDrafts.fields, submittedAt: certificateDrafts.submittedAt, signedHash: sql<string | null>`${certificateDrafts.signatures} -> 'issued' ->> 'contentHash'` })
      .from(certificateDrafts)
      .where(eq(certificateDrafts.jobId, jobId))
      .limit(1);
    if (!row) return "none";
    if (row.submittedAt) return "sent";
    return awaitsOnlySignature(sanitiseDraftFields(row.fields), row.signedHash) ? "to_sign" : "started";
  } catch {
    return null;
  }
}
