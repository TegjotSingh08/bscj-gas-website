import "server-only";

import { and, desc, eq, inArray, ne } from "drizzle-orm";

import type { Session } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { certificateDrafts, outboundEmails } from "@/lib/db/schema";
import { certificateFromKey, OUTBOX_KINDS } from "@/lib/notifications/kinds";
import { readCopyAddress } from "@/lib/notifications/copies";
import { sendNow } from "@/lib/notifications/send-now";
import { mayReleaseCertificates } from "@/lib/engineers/lead";
import { ukToIso } from "./certificate-editor";
import { certificateRecipientAddresses, queueCertificateEmail, releaseCertificate, type DocumentResult } from "./certificates";
import { defaultRecipient } from "./release";

/**
 * Releasing a certificate and emailing it, in one press.
 *
 * The release is the record and comes first. An email that cannot go never undoes it:
 * the certificate stays issued, the message says what happened, and the row (when there
 * is one) is tried again by the timer.
 */
export async function releaseAndSend(
  input: Parameters<typeof releaseCertificate>[0] & { recipients: readonly string[]; copyTo?: unknown },
): Promise<DocumentResult> {
  const { recipients, copyTo, ...release } = input;
  // Checked before anything is issued, so a slip in the address does not split one decision in two.
  const copy = readCopyAddress(copyTo);
  if (!copy.ok) return copy;
  const released = await releaseCertificate(release);
  if (!released.ok || (recipients.length === 0 && !copy.address) || !released.certificateId) return released;

  const queued = await queueCertificateEmail({ session: input.session, certificateId: released.certificateId, recipients, copyTo: copy.address });
  const email = queued.ok ? (await sendNow(queued.queuedIds ?? [])).message : `It was not emailed. ${queued.error}`;
  return { ...released, message: `${released.message} ${email}` };
}

export type RecordDetails = { certificateNumber: string; inspectionDate: string; nextDueDate: string };

/**
 * What a record made in the app says about itself, so nobody types it a second time.
 * Null for a PDF that was uploaded, or a record missing one of them: only a person can
 * read those off the page.
 */
export async function recordDetailsFor(jobId: string, documentId: string): Promise<RecordDetails | null> {
  const db = getDb();
  if (!db) return null;
  const [draft] = await db
    .select({ fields: certificateDrafts.fields })
    .from(certificateDrafts)
    .where(and(eq(certificateDrafts.jobId, jobId), eq(certificateDrafts.submittedDocumentId, documentId)))
    .limit(1);
  if (!draft) return null;
  const fields = (draft.fields ?? {}) as Record<string, unknown>;
  const text = (key: string) => (typeof fields[key] === "string" ? (fields[key] as string).trim() : "");
  const details = { certificateNumber: text("certNo"), inspectionDate: ukToIso(text("sigDate")), nextDueDate: ukToIso(text("nextInspection")) };
  return Object.values(details).every(Boolean) ? details : null;
}

/** What became of the emails about each certificate, in words, for somebody who may not see addresses. */
export async function certificateEmailNotes(jobId: string): Promise<Map<string, string> | null> {
  const notes = new Map<string, string>();
  const db = getDb();
  if (!db) return null;
  try {
    const rows = await db
      .select({ key: outboundEmails.idempotencyKey, recipient: outboundEmails.recipient, state: outboundEmails.state, sentAt: outboundEmails.sentAt })
      .from(outboundEmails)
      .where(and(eq(outboundEmails.jobId, jobId), eq(outboundEmails.kind, OUTBOX_KINDS.certificate), ne(outboundEmails.recipient, "copy"), inArray(outboundEmails.state, ["sent", "pending", "failed"])))
      .orderBy(desc(outboundEmails.createdAt));
    for (const row of rows) {
      const id = certificateFromKey(row.key);
      if (!id || notes.has(id)) continue;
      const who = row.recipient === "agent" ? "the agency" : "the customer";
      const at = row.sentAt?.toLocaleString("en-GB", { timeZone: "Europe/London", dateStyle: "medium", timeStyle: "short" });
      notes.set(id, row.state === "sent" ? `Emailed to ${who}${at ? `, ${at}` : ""}. If they cannot find it, ask them to look in junk.` : row.state === "pending" ? `The email to ${who} has not gone yet. It is tried again on its own.` : `The email to ${who} did not go. Ask the office to send it.`);
    }
  } catch {
    // Said nowhere rather than guessed at.
    return null;
  }
  return notes;
}

/**
 * The same, from a lead engineer's phone.
 *
 * The number and dates come from the signed record itself, whatever the form says; only
 * an uploaded PDF needs them typed. It goes to whoever asked for the work. A lead never
 * sees email addresses, so a missing one is reported and left for the office.
 */
export async function releaseFromPhone(input: Parameters<typeof releaseCertificate>[0]): Promise<DocumentResult> {
  if (!(await mayReleaseCertificates(input.session))) return { ok: false, error: "That job could not be found." };
  const recorded = await recordDetailsFor(input.jobId, input.documentId).catch(() => null);
  const to = defaultRecipient(await certificateRecipientAddresses(input.jobId));
  const result = await releaseAndSend({ ...input, details: { ...input.details, ...(recorded ?? {}) }, recipients: to ? [to] : [] });
  if (!result.ok || to) return result;
  return { ...result, message: `${result.message} It was not emailed, because there is no email address on file. Ask the office to send it.` };
}
