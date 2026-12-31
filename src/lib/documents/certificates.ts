import "server-only";

import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";

import { recordAudit } from "@/lib/audit/record";
import { assertCan } from "@/lib/auth/roles";
import { mayReleaseCertificates } from "@/lib/engineers/lead";
import { nextCopy, readCopyAddress } from "@/lib/notifications/copies";
import { canAccessAssignedJob, type AccessScope } from "@/lib/auth/scope";
import type { Session } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import {
  activities,
  agentOrganisations,
  appUsers,
  certificateDrafts,
  certificates,
  customers,
  documents,
  invoices,
  jobs,
  outboundEmails,
} from "@/lib/db/schema";
import {
  deleteDocument,
  getDocument,
  putDocument,
  storageStatus,
} from "@/lib/storage/documents";
import {
  isIssued as isInvoiceIssued,
  type InvoiceStatus,
} from "@/lib/invoices/model";
import { applyCertificateToCompliance } from "@/lib/compliance/apply";
import { checkPdf } from "./validate";
import {
  canUploadCertificate,
  checkRelease,
  checkReturnReason,
  isCertificateRecipient,
  uploadRefusal,
  type CertificateRecipient,
  type ReleaseInput,
} from "./release";
import { landlordDetailsMissing } from "./draft-summary";
import {
  approvalFromKey,
  certificateFromKey,
  certificateRows,
  OUTBOX_KINDS,
} from "@/lib/notifications/kinds";

/**
 * Certificates: uploaded, reviewed, released, sent.
 *
 * Four separate acts, deliberately. The engineer produces a PDF and puts it
 * against the job; an administrator reads it and releases it; only then is
 * it a record the agency can see; and only then, and only if somebody
 * chooses to, is anybody emailed. Collapsing any two of those would mean a
 * document reaching a customer because a file finished uploading.
 *
 * What holds it together:
 *
 * - **Storage first, database second.** A row is written only once the bytes
 *   are stored, so there is never a record pointing at a document that does
 *   not exist. The reverse — an orphaned blob — is recoverable and harmless.
 * - **An issued certificate is never overwritten.** Releasing over one
 *   creates a new version with a reason, marks the previous `superseded`,
 *   and keeps every row.
 * - **Permission is re-derived here, from the row.** Every function takes a
 *   session, checks the capability, and checks the job — the screen that
 *   called it is not evidence of anything.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type DocumentResult =
  | {
      ok: true;
      message: string;
      documentId?: string;
      /**
       * The certificate is released but its renewal did not move.
       *
       * Set only by `releaseCertificate`, and only when the compliance write
       * failed after the certificate was written. It is what the screen uses to
       * offer the retry rather than leaving the two records quietly disagreeing.
       */
      complianceOutstanding?: boolean;
      /** Set by `releaseCertificate`: the version that was just issued. */
      certificateId?: string;
      /** Set when an email was queued: the rows, so they can be sent straight away. */
      queuedIds?: string[];
    }
  | { ok: false; error: string; errors?: Record<string, string> };

const NOT_FOUND = "That job could not be found.";
const NO_DATABASE = "The database is not available.";
/** A generated record whose submitted data lacks the landlord's (or an identified agent's) name or address. */
const LANDLORD_DETAILS_KNOWN_MISSING =
  "This record is missing the landlord's name or address, so it cannot be released. Send it back to the engineer: the corrected record will carry them. A tick-box cannot override a known gap, and the inspected property's address is not a substitute.";

/** An uploaded document: its contents cannot be read from structured data, so the reviewer must verify them. */
const LANDLORD_DETAILS_UNVERIFIED =
  "This document was not generated from a record, so its contents cannot be checked here. Before release, confirm the PDF shows the landlord's name and address, or an explicitly identified agent's, by ticking the box.";

const RETURNED_REFUSAL =
  "That record was returned to the engineer for correction, so it cannot be released. Release the corrected one when it arrives.";

// ---------------------------------------------------------------------------
// Upload
// ---------------------------------------------------------------------------

/**
 * Putting the generated PDF against the job.
 *
 * The engineer allocated to the job, or an administrator. `job:work` is the
 * capability — producing the record is part of doing the work — and the
 * scope check decides the row, so an engineer cannot upload against
 * somebody else's job.
 *
 * **A second upload does not replace the first.** Both are kept: the
 * administrator reviewing them can see what was superseded and release the
 * one they have read. Nothing here decides which is right.
 */
export async function uploadCertificate(input: {
  session: Session;
  jobId: string;
  bytes: Uint8Array;
  filename: unknown;
  /**
   * Store under this key rather than a fresh one.
   *
   * Used by the connected submission, which derives a key from the attempt so
   * that a retry writes the same object and the unique index below turns the
   * second insert into a lookup of the first. Absent for a manual upload,
   * where every upload is a separate act and a fresh key is right.
   */
  blobKey?: string;
}): Promise<DocumentResult> {
  const { session, jobId } = input;
  assertCan(session.user.role, "certificate:issue");

  const db = getDb();
  if (!db) return { ok: false, error: NO_DATABASE };
  if (!UUID.test(jobId)) return { ok: false, error: NOT_FOUND };

  const storage = storageStatus();
  if (!storage.ready) {
    return {
      ok: false,
      error: `Documents cannot be stored yet. ${storage.requirement ?? ""}`.trim(),
    };
  }

  const [job] = await db
    .select({
      id: jobs.id,
      reference: jobs.reference,
      lifecycleStatus: jobs.lifecycleStatus,
      agentOrganisationId: jobs.agentOrganisationId,
      assignedEngineerId: jobs.assignedEngineerId,
      propertyId: jobs.propertyId,
    })
    .from(jobs)
    .where(eq(jobs.id, jobId))
    .limit(1);

  if (!job) return { ok: false, error: NOT_FOUND };
  if (!canAccessAssignedJob(session.scope, job)) return { ok: false, error: NOT_FOUND };

  if (!canUploadCertificate(job.lifecycleStatus)) {
    return { ok: false, error: uploadRefusal(job.lifecycleStatus) ?? NOT_FOUND };
  }

  const checked = checkPdf(input.bytes, input.filename);
  if (!checked.ok) return { ok: false, error: checked.error };

  /*
    Stored before anything is recorded. A failure here leaves the database
    exactly as it was and the engineer is told to try again — which is the
    only honest outcome, because there is nothing to point a row at.
  */
  const stored = await putDocument(input.bytes, { key: input.blobKey });
  if (!stored.ok) return { ok: false, error: stored.error };

  let documentId: string | null = null;
  try {
    const [row] = await db
      .insert(documents)
      .values({
        jobId: job.id,
        agentOrganisationId: job.agentOrganisationId,
        kind: "certificate",
        blobKey: stored.key,
        filename: checked.filename,
        contentType: "application/pdf",
        sizeBytes: checked.sizeBytes,
        uploadedBy: session.user.id,
      })
      .returning({ id: documents.id });
    documentId = row.id;
  } catch {
    /*
      The insert threw. **That does not mean it did not commit.**

      A timeout, a dropped connection or an aborted request can all leave a
      row committed on the server while the client sees an error. Deleting
      the object on the strength of an exception would, in exactly those
      cases, destroy the bytes a committed row points at — turning a
      recoverable blip into a certificate record with nothing behind it.

      So the row is looked for by its blob key, which is unique-indexed:

      - **found** — it committed after all. Nothing is deleted and the
        upload is reported as the success it was.
      - **definitely absent** — the write did not happen. The object is
        removed, because nothing will ever reference it.
      - **the check itself failed** — the outcome is unknown. The object is
        kept and the uncertainty is recorded. An orphan costs a fraction of
        a penny; a wrong delete cannot be undone.
    */
    let settled: "committed" | "absent" | "unknown";
    try {
      const [existing] = await db
        .select({ id: documents.id })
        .from(documents)
        .where(eq(documents.blobKey, stored.key))
        .limit(1);
      settled = existing ? "committed" : "absent";
      if (existing) documentId = existing.id;
    } catch {
      settled = "unknown";
    }

    if (settled === "absent") {
      const removed = await deleteDocument(stored.key);
      if (!removed.ok) {
        await recordAudit({
          actorUserId: session.user.id,
          actorDescription: session.user.email,
          kind: "document.orphaned",
          subjectType: "document",
          subjectId: null,
          detail: {
            reference: job.reference,
            storageKey: stored.key,
            outcome: "not_recorded",
            note: "Stored but not recorded, and the cleanup failed. Remove by hand.",
          },
        });
      }
      return {
        ok: false,
        error:
          "The certificate could not be recorded. Nothing was saved — please try again.",
      };
    }

    if (settled === "unknown") {
      /*
        Kept deliberately. The record may exist; nobody can say from here.
      */
      await recordAudit({
        actorUserId: session.user.id,
        actorDescription: session.user.email,
        kind: "document.upload_uncertain",
        subjectType: "document",
        subjectId: null,
        detail: {
          reference: job.reference,
          storageKey: stored.key,
          outcome: "unknown",
          note: "The write may or may not have committed. The object was KEPT, not deleted. Check the job before re-uploading.",
        },
      });
      return {
        ok: false,
        error:
          "It is not clear whether the certificate was recorded. Reload the job before uploading again — it may already be there.",
      };
    }

    // Committed after all. Fall through and report it as stored.
  }

  if (!documentId) {
    /*
      Belt and braces: the only path here is "committed" with an id, so a
      null means an assumption above stopped being true. Refuse rather than
      report a success nobody can point at.
    */
    return {
      ok: false,
      error: "The certificate could not be recorded. Please try again.",
    };
  }

  try {
    await db.insert(activities).values({
      jobId: job.id,
      propertyId: job.propertyId,
      agentOrganisationId: job.agentOrganisationId,
      kind: "certificate.uploaded",
      actor: `user:${session.user.id}`,
      // The act and its shape. Never the key, never the contents.
      detail: { filename: checked.filename, sizeBytes: checked.sizeBytes },
    });
  } catch {
    // A gap in the timeline is smaller than a lost upload.
  }

  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind: "certificate.uploaded",
    subjectType: "document",
    subjectId: documentId,
    detail: { reference: job.reference, sizeBytes: checked.sizeBytes },
  });

  return {
    ok: true,
    documentId,
    message: "Uploaded. It is not released until an administrator has reviewed it.",
  };
}

// ---------------------------------------------------------------------------
// Release
// ---------------------------------------------------------------------------

/**
 * An administrator says they have read it.
 *
 * This is the step that turns a stored file into a record. It requires
 * `certificate:issue` **and** to be the office or a lead engineer (the owner's
 * decision, 30 December 2026) — an ordinary engineer may not release, and an
 * agency may read its own released certificates and may never release one.
 *
 * The number and both dates are taken from the form because nothing may
 * invent them: no numbering scheme exists, and the renewal rule, though
 * confirmed, is deliberately not applied here — the date on the record is
 * the date a person read off the PDF.
 */
export async function releaseCertificate(input: {
  session: Session;
  jobId: string;
  documentId: string;
  details: ReleaseInput;
  today: string;
}): Promise<DocumentResult> {
  const { session, jobId, documentId } = input;
  assertCan(session.user.role, "certificate:issue");
  if (!(await mayReleaseCertificates(session))) return { ok: false, error: NOT_FOUND };

  const db = getDb();
  if (!db) return { ok: false, error: NO_DATABASE };
  if (!UUID.test(jobId) || !UUID.test(documentId)) {
    return { ok: false, error: NOT_FOUND };
  }

  const [job] = await db
    .select({
      id: jobs.id,
      reference: jobs.reference,
      propertyId: jobs.propertyId,
      agentOrganisationId: jobs.agentOrganisationId,
      // Which service this job is, so the release moves the right renewal.
      productId: jobs.productId,
    })
    .from(jobs)
    .where(eq(jobs.id, jobId))
    .limit(1);
  if (!job) return { ok: false, error: NOT_FOUND };

  /*
    A record is released with the landlord's (or an explicitly identified agent's)
    name and address on it. Two different situations, kept apart:

    - A **generated** record (its submitted draft is on file) that lacks either is a
      known gap. No confirmation overrides it: the engineer corrects it through the
      return-for-correction flow so the new PDF actually carries the details.
    - A **document with no draft behind it** (an upload) has contents the system
      cannot establish, so the reviewer must say, explicitly, that the PDF shows them.

    Neither case substitutes the inspected property's address, and the application
    cannot tell an agent from a landlord, so it never describes one as the other.
  */
  const [submitted] = await db
    .select({ fields: certificateDrafts.fields })
    .from(certificateDrafts)
    .where(and(eq(certificateDrafts.jobId, jobId), eq(certificateDrafts.submittedDocumentId, documentId)))
    .limit(1);
  if (submitted) {
    if (landlordDetailsMissing(submitted.fields)) return { ok: false, error: LANDLORD_DETAILS_KNOWN_MISSING };
  } else if (input.details.landlordDetailsConfirmed !== true) {
    return { ok: false, error: LANDLORD_DETAILS_UNVERIFIED };
  }

  const [document] = await db
    .select({
      id: documents.id,
      filename: documents.filename,
      returnedAt: documents.returnedAt,
    })
    .from(documents)
    .where(
      and(
        eq(documents.id, documentId),
        eq(documents.jobId, jobId),
        eq(documents.kind, "certificate"),
      ),
    )
    .limit(1);
  if (!document) return { ok: false, error: "That document could not be found." };
  if (document.returnedAt) return { ok: false, error: RETURNED_REFUSAL };

  // Already released? Releasing the same document twice is a double submit.
  const [alreadyThis] = await db
    .select({ id: certificates.id })
    .from(certificates)
    .where(eq(certificates.documentId, documentId))
    .limit(1);
  if (alreadyThis) {
    return { ok: false, error: "That document has already been released." };
  }

  const existing = await db
    .select({
      id: certificates.id,
      version: certificates.version,
      status: certificates.status,
    })
    .from(certificates)
    .where(eq(certificates.jobId, jobId))
    .orderBy(desc(certificates.version));

  const current = existing.find((c) => c.status === "issued") ?? null;
  const isCorrection = current !== null;

  const checked = checkRelease(input.details, { isCorrection, today: input.today });
  if (!checked.ok) {
    return { ok: false, error: "Check the details below.", errors: checked.errors };
  }

  const nextVersion =
    existing.reduce((highest, c) => Math.max(highest, c.version), 0) + 1;

  let certificateId: string;
  try {
    /*
      One batch. The supersede and the new version land together or not at
      all — a job with two `issued` certificates, or none where there was
      one, are both worse than a failed release the administrator can retry.
    */
    const statements = [
      /*
        **Serialised with a return of the same job.** Both this and
        `returnCertificateForCorrection` open their batch by locking the job
        row, so whichever reaches it second waits for the first to commit and
        then runs every later statement against what the first left. Without
        it each could read "not released" and "not returned" at once, and a
        record the office had sent back could also be released.
      */
      db.select({ id: jobs.id }).from(jobs).where(eq(jobs.id, job.id)).for("update"),
      /*
        The re-check, after the lock. Raises (division by zero) when the
        document was returned in the moment since it was read above, which
        rolls the whole batch back — nothing is superseded and nothing is
        inserted. `execute`, not `select` without a table: the live driver
        cannot run the latter in a batch and refuses the whole release.
      */
      db.execute(sql`select 1 / (case when exists (
          select 1 from ${documents}
           where ${documents.id} = ${document.id} and ${documents.returnedAt} is not null
        ) then 0 else 1 end)`),
    ] as unknown[];
    if (current) {
      statements.push(
        db
          .update(certificates)
          .set({ status: "superseded" })
          .where(
            and(eq(certificates.id, current.id), eq(certificates.status, "issued")),
          ),
      );
    }
    statements.push(
      db
        .insert(certificates)
        .values({
          jobId: job.id,
          propertyId: job.propertyId,
          agentOrganisationId: job.agentOrganisationId,
          certificateNumber: checked.details.certificateNumber,
          version: nextVersion,
          supersedesId: current?.id ?? null,
          status: "issued",
          inspectionDate: checked.details.inspectionDate,
          nextDueDate: checked.details.nextDueDate,
          issuedBy: session.user.id,
          correctionReason: checked.details.correctionReason,
          documentId: document.id,
        })
        .returning({ id: certificates.id }),
    );

    const results = await db.batch(
      statements as unknown as Parameters<typeof db.batch>[0],
    );
    const inserted = results[results.length - 1] as { id: string }[];
    certificateId = inserted[0].id;
  } catch {
    /*
      Why it failed, if that is knowable: a record returned a moment ago is a
      different answer from a number that is already in use.
    */
    try {
      const [again] = await db
        .select({ returnedAt: documents.returnedAt })
        .from(documents)
        .where(eq(documents.id, document.id))
        .limit(1);
      if (again?.returnedAt) return { ok: false, error: RETURNED_REFUSAL };
    } catch {
      // Fall through to the general answer.
    }
    return {
      ok: false,
      error:
        "The certificate could not be released. Nothing was changed — check the number is not already used and try again.",
    };
  }

  try {
    await db.insert(activities).values({
      jobId: job.id,
      propertyId: job.propertyId,
      agentOrganisationId: job.agentOrganisationId,
      kind: isCorrection ? "certificate.corrected" : "certificate.released",
      actor: `user:${session.user.id}`,
      detail: {
        certificateNumber: checked.details.certificateNumber,
        version: nextVersion,
        ...(checked.details.correctionReason
          ? { reason: checked.details.correctionReason }
          : {}),
      },
    });
  } catch {
    // Recorded imperfectly is better than refused.
  }

  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind: isCorrection ? "certificate.corrected" : "certificate.released",
    subjectType: "certificate",
    subjectId: certificateId,
    detail: {
      reference: job.reference,
      certificateNumber: checked.details.certificateNumber,
      version: nextVersion,
    },
  });

  /*
    **The renewal, which is the point of the certificate existing.**

    Until this, releasing wrote a `certificate` row and stopped: every screen
    that shows a due date reads `compliance_cycle`, and nothing updated it. An
    administrator could review and release a perfectly good CP12 and the
    property would still show the old date, or none.

    It is a second step rather than part of the batch above because the cycle
    has to point at the certificate's id, which does not exist until the insert
    returns. So it can fail on its own — and when it does, the certificate is
    genuinely released and the renewal genuinely has not moved. That is
    reported rather than swallowed, and `applyCertificateToCompliance` is
    idempotent, so the administrator's retry is safe.
  */
  const applied = await applyCertificateToCompliance({
    organisationId: job.agentOrganisationId,
    propertyId: job.propertyId,
    jobId: job.id,
    jobProductId: job.productId,
    certificate: {
      id: certificateId,
      jobId: job.id,
      inspectionDate: checked.details.inspectionDate,
      nextDueDate: checked.details.nextDueDate,
    },
    actorUserId: session.user.id,
  });

  const released = isCorrection
    ? `Released as version ${nextVersion}. The previous version is kept and marked superseded.`
    : job.agentOrganisationId
      ? "Released. The agency can now see it."
      : "Released.";

  if (applied.status === "failed" || applied.status === "not_configured") {
    return {
      ok: true,
      certificateId,
      message: `${released} The renewal date could not be updated — the certificate is released, but this property's next-due date has not moved. Use "Update the renewal from this certificate" on this job to try again.`,
      complianceOutstanding: true,
    };
  }

  return {
    ok: true,
    certificateId,
    message:
      applied.status === "ok" && applied.message
        ? `${released} ${applied.message}`
        : released,
  };
}

// ---------------------------------------------------------------------------
// Return for correction
// ---------------------------------------------------------------------------

/**
 * Sending a record back to the engineer instead of releasing it.
 *
 * **What it does, in one transaction:**
 *
 * 1. marks the document returned, with who, when and why — the PDF, its row
 *    and its stored bytes are untouched, so the original and its history stay;
 * 2. if the engineer's connected draft is the record that was submitted,
 *    **opens the draft again** — same readings, *signatures cleared*,
 *    submission claim cleared, revision moved — so the corrected record needs
 *    a fresh signature and a fresh submission;
 * 3. records it on the job's timeline.
 *
 * **What it does not do.** It issues nothing, moves no renewal and emails
 * nobody. The corrected record arrives as a *new* document and has to be read
 * and released like any other.
 *
 * **Only a document waiting for review can be returned.** A released
 * certificate is already a record the agency may hold; correcting that is the
 * existing act of releasing a new version, with a reason.
 *
 * **Return and release cannot both win.** Both open their transaction by
 * locking the job row, so the second to arrive sees what the first left and is
 * refused — rather than each reading "neither has happened" and both landing.
 */
export async function returnCertificateForCorrection(input: {
  session: Session;
  jobId: string;
  documentId: string;
  reason: unknown;
}): Promise<DocumentResult> {
  const { session, jobId, documentId } = input;
  assertCan(session.user.role, "certificate:correct");
  if (session.scope.kind !== "all") return { ok: false, error: NOT_FOUND };

  const db = getDb();
  if (!db) return { ok: false, error: NO_DATABASE };
  if (!UUID.test(jobId) || !UUID.test(documentId)) {
    return { ok: false, error: NOT_FOUND };
  }

  const checked = checkReturnReason(input.reason);
  if (!checked.ok) return { ok: false, error: checked.error };

  const [job] = await db
    .select({
      id: jobs.id,
      reference: jobs.reference,
      propertyId: jobs.propertyId,
      agentOrganisationId: jobs.agentOrganisationId,
    })
    .from(jobs)
    .where(eq(jobs.id, jobId))
    .limit(1);
  if (!job) return { ok: false, error: NOT_FOUND };

  const refusal = async (): Promise<string | null> => {
    const [row] = await db
      .select({
        id: documents.id,
        returnedAt: documents.returnedAt,
        certificateId: certificates.id,
      })
      .from(documents)
      .leftJoin(certificates, eq(certificates.documentId, documents.id))
      .where(
        and(
          eq(documents.id, documentId),
          eq(documents.jobId, jobId),
          eq(documents.kind, "certificate"),
        ),
      )
      .limit(1);
    if (!row) return "That document could not be found.";
    if (row.certificateId) {
      return "That certificate has already been released. A released certificate is corrected by releasing a new version, with the reason.";
    }
    if (row.returnedAt) return "That record has already been returned.";
    return null;
  };

  const before = await refusal();
  if (before) return { ok: false, error: before };

  const now = new Date();
  try {
    await db.batch([
      // Serialise with a release (and another return) of this job.
      db.select({ id: jobs.id }).from(jobs).where(eq(jobs.id, job.id)).for("update"),
      // Re-check under the lock; raises, and rolls everything back, if it changed.
      db.execute(sql`select 1 / (case when exists (
          select 1 from ${documents}
           where ${documents.id} = ${documentId}
             and ${documents.jobId} = ${job.id}
             and ${documents.kind} = 'certificate'
             and ${documents.returnedAt} is null
             and not exists (select 1 from ${certificates} where ${certificates.documentId} = ${documents.id})
        ) then 1 else 0 end)`),
      db
        .update(documents)
        .set({
          returnedAt: now,
          returnedBy: session.user.id,
          returnReason: checked.reason,
        })
        .where(and(eq(documents.id, documentId), isNull(documents.returnedAt))),
      /*
        Open the draft again — only if *this* document is the one it submitted.
        A different, later submission is somebody's current work and is left
        alone. Fields are kept; the signatures are not, because they attested
        to a record the office has said is wrong.
      */
      db
        .update(certificateDrafts)
        .set({
          signatures: null,
          revision: sql`${certificateDrafts.revision} + 1`,
          submittedDocumentId: null,
          submittedAt: null,
          submissionKey: null,
          submissionStartedAt: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(certificateDrafts.jobId, job.id),
            eq(certificateDrafts.submittedDocumentId, documentId),
          ),
        ),
      db.insert(activities).values({
        jobId: job.id,
        propertyId: job.propertyId,
        agentOrganisationId: job.agentOrganisationId,
        kind: "certificate.returned",
        actor: `user:${session.user.id}`,
        detail: { documentId, reason: checked.reason },
      }),
    ] as unknown as Parameters<typeof db.batch>[0]);
  } catch {
    const why = await refusal().catch(() => null);
    return {
      ok: false,
      error:
        why ??
        "The record could not be returned. Nothing was changed — try again.",
    };
  }

  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind: "certificate.returned",
    subjectType: "document",
    subjectId: documentId,
    detail: { reference: job.reference },
  });

  return {
    ok: true,
    documentId,
    message:
      "Returned to the engineer. The original is kept, nothing was issued, and they will see your reason when they open the job. A corrected record will need a fresh signature and your review before it can be released.",
  };
}

/**
 * Moving the renewal for a certificate that is already released.
 *
 * The recovery half of the step above. It exists because the cycle write can
 * fail after the certificate has been written, and an administrator looking at
 * a released certificate whose due date did not move needs something to press
 * rather than a developer. Idempotent, so pressing it when nothing is wrong
 * changes nothing.
 */
export async function updateRenewalFromCertificate(input: {
  session: Session;
  jobId: string;
  certificateId: string;
}): Promise<DocumentResult> {
  const { session, jobId, certificateId } = input;
  assertCan(session.user.role, "certificate:issue");
  if (session.scope.kind !== "all") return { ok: false, error: NOT_FOUND };

  const db = getDb();
  if (!db) return { ok: false, error: NO_DATABASE };
  if (!UUID.test(jobId) || !UUID.test(certificateId)) {
    return { ok: false, error: NOT_FOUND };
  }

  const [row] = await db
    .select({
      certificateId: certificates.id,
      inspectionDate: certificates.inspectionDate,
      nextDueDate: certificates.nextDueDate,
      status: certificates.status,
      jobId: jobs.id,
      propertyId: jobs.propertyId,
      agentOrganisationId: jobs.agentOrganisationId,
      productId: jobs.productId,
    })
    .from(certificates)
    .innerJoin(jobs, eq(jobs.id, certificates.jobId))
    .where(and(eq(certificates.id, certificateId), eq(certificates.jobId, jobId)))
    .limit(1);

  if (!row) return { ok: false, error: "That certificate could not be found." };
  /*
    Only the certificate that currently stands. Re-applying a superseded
    version would walk the property's renewal backwards to a document that has
    already been corrected.
  */
  if (row.status !== "issued") {
    return {
      ok: false,
      error: "That version has been superseded. Use the current certificate.",
    };
  }

  const applied = await applyCertificateToCompliance({
    organisationId: row.agentOrganisationId,
    propertyId: row.propertyId,
    jobId: row.jobId,
    jobProductId: row.productId,
    certificate: {
      id: row.certificateId,
      jobId: row.jobId,
      inspectionDate: row.inspectionDate,
      nextDueDate: row.nextDueDate,
    },
    actorUserId: session.user.id,
  });

  if (applied.status === "not_applicable") {
    return {
      ok: false,
      error:
        "This job is a boiler service, which has no certificate renewal to update.",
    };
  }
  if (applied.status !== "ok") {
    return {
      ok: false,
      error: "The renewal could not be updated just now. Try again shortly.",
    };
  }

  return {
    ok: true,
    message: applied.message ?? "The renewal already matched this certificate.",
  };
}

// ---------------------------------------------------------------------------
// Email
// ---------------------------------------------------------------------------

/**
 * Queueing the message, to recipients somebody chose.
 *
 * Roles, not addresses: the administrator picks from a list that already
 * shows them the resolved address, and the worker resolves it again when it
 * sends. Nothing puts an address in a queue row, and the row records what
 * was actually used.
 *
 * Queued, not sent. The outbox owns delivery, with its claiming, its lease
 * and its bounded retries — so a provider outage is a row to retry rather
 * than a lost intent, and pressing the button twice cannot send twice
 * because the key is unique on the version and the recipient.
 */
export async function queueCertificateEmail(input: {
  session: Session;
  certificateId: string;
  recipients: unknown;
  /** One more address, typed by the office. See `notifications/copies.ts`. */
  copyTo?: unknown;
}): Promise<DocumentResult> {
  const { session, certificateId } = input;
  assertCan(session.user.role, "message:write");
  if (!(await mayReleaseCertificates(session))) return { ok: false, error: NOT_FOUND };

  const db = getDb();
  if (!db) return { ok: false, error: NO_DATABASE };
  if (!UUID.test(certificateId)) return { ok: false, error: NOT_FOUND };

  const chosen = Array.isArray(input.recipients) ? input.recipients : [];
  const recipients = [...new Set(chosen.filter(isCertificateRecipient))];
  // A typed address is for the office alone; a lead engineer never handles one.
  const copy = session.scope.kind === "all" ? readCopyAddress(input.copyTo) : { ok: true as const, address: null };
  if (!copy.ok) return copy;
  if (recipients.length === 0 && !copy.address) {
    return { ok: false, error: "Choose at least one recipient." };
  }

  const [found] = await db
    .select({
      id: certificates.id,
      jobId: certificates.jobId,
      status: certificates.status,
      certificateNumber: certificates.certificateNumber,
      version: certificates.version,
      reference: jobs.reference,
      propertyId: jobs.propertyId,
      agentOrganisationId: jobs.agentOrganisationId,
    })
    .from(certificates)
    .innerJoin(jobs, eq(jobs.id, certificates.jobId))
    .where(eq(certificates.id, certificateId))
    .limit(1);

  if (!found) return { ok: false, error: NOT_FOUND };
  if (found.status !== "issued") {
    return {
      ok: false,
      error: "That version has been superseded. Send the current one instead.",
    };
  }

  // Refuse before queueing anything if an address is missing — a row that
  // can only ever fail is noise on the reconciliation page.
  const addresses = await certificateRecipientAddresses(found.jobId);
  const missing = recipients.filter(
    (r) => !addresses.find((a) => a.recipient === r)?.address,
  );
  if (missing.length > 0) {
    return {
      ok: false,
      error: `No email address is on file for: ${missing.join(", ")}. Nothing was queued.`,
    };
  }

  /*
    The addresses as they are **now**, frozen onto the rows. These are the
    ones the administrator saw on screen when they chose; the worker sends
    to these and does not re-resolve. A change of address between here and
    the outbox run must not silently redirect an approved document.
  */
  const rows = certificateRows({
    jobId: found.jobId,
    certificateId: found.id,
    recipients: (recipients as CertificateRecipient[]).map((recipient) => ({
      recipient,
      address: addresses.find((a) => a.recipient === recipient)!.address!,
    })),
  });

  // The same address twice would be the same email twice.
  if (copy.address && !rows.some((row) => row.recipientAddress?.toLowerCase() === copy.address!.toLowerCase())) {
    const next = await nextCopy(db, { kind: OUTBOX_KINDS.certificate, jobId: found.jobId, subjectId: found.id, address: copy.address });
    if (!next.ok) return next;
    rows.push(...certificateRows({ jobId: found.jobId, certificateId: found.id, recipients: [{ recipient: "copy", address: copy.address, approval: next.number }] }));
  }
  const roles = rows.map((row) => row.recipient);

  const queuedIds: string[] = [];
  for (const row of rows) {
    try {
      const inserted = await db
        .insert(outboundEmails)
        .values(row)
        .onConflictDoNothing()
        .returning({ id: outboundEmails.id });
      queuedIds.push(...inserted.map((entry) => entry.id));
    } catch {
      // One recipient failing to queue must not lose the others.
    }
  }

  if (queuedIds.length === 0) {
    return {
      ok: false,
      error: "Already queued for those recipients. Nothing was queued twice.",
    };
  }

  try {
    await db.insert(activities).values({
      jobId: found.jobId,
      propertyId: found.propertyId,
      agentOrganisationId: found.agentOrganisationId,
      kind: "certificate.email_queued",
      actor: `user:${session.user.id}`,
      // The roles chosen and the version. Never the addresses.
      detail: { recipients: roles, version: found.version },
    });
  } catch {
    /* ignored */
  }

  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind: "certificate.email_queued",
    subjectType: "certificate",
    subjectId: found.id,
    detail: { reference: found.reference, recipients: roles },
  });

  return {
    ok: true,
    queuedIds,
    message: `Queued for ${queuedIds.length} recipient${queuedIds.length === 1 ? "" : "s"}.`,
  };
}

/**
 * Approving a send again, to the address as it now stands.
 *
 * **This creates a new intent, not a retry of the old one.** The two are
 * genuinely different things and conflating them was a defect:
 *
 * - A **retry** is the worker trying the *same* message again after a
 *   failure or an ambiguous outcome. Same row, same payload, same provider
 *   key — which is exactly what makes it safe, because the provider
 *   recognises it and does not send twice.
 * - A **re-approval** is a person saying "send it to this address", and
 *   the address may be different from the one that was approved before.
 *   Reusing the key would have the provider recognise it as the message it
 *   already accepted and quietly send nothing at all — the new address
 *   would never hear.
 *
 * So a new row is inserted with the next approval number, which produces a
 * new key, and **the earlier row is left exactly as it was**. What was
 * attempted to the old address is history: an email that may well have
 * arrived, and rewriting the row would hide it.
 */
export async function requeueCertificateEmail(input: {
  session: Session;
  certificateId: string;
  recipient: unknown;
}): Promise<DocumentResult> {
  const { session, certificateId } = input;
  assertCan(session.user.role, "message:write");
  if (session.scope.kind !== "all") return { ok: false, error: NOT_FOUND };

  const db = getDb();
  if (!db) return { ok: false, error: NO_DATABASE };
  if (!UUID.test(certificateId)) return { ok: false, error: NOT_FOUND };
  if (!isCertificateRecipient(input.recipient)) {
    return { ok: false, error: "That is not a recipient." };
  }
  const recipient = input.recipient;

  const [found] = await db
    .select({
      id: certificates.id,
      jobId: certificates.jobId,
      status: certificates.status,
      version: certificates.version,
      reference: jobs.reference,
      propertyId: jobs.propertyId,
      agentOrganisationId: jobs.agentOrganisationId,
    })
    .from(certificates)
    .innerJoin(jobs, eq(jobs.id, certificates.jobId))
    .where(eq(certificates.id, certificateId))
    .limit(1);

  if (!found) return { ok: false, error: NOT_FOUND };
  if (found.status !== "issued") {
    return {
      ok: false,
      error: "That version has been superseded. Send the current one instead.",
    };
  }

  // The address as it stands now — this is a fresh approval, not a replay.
  const addresses = await certificateRecipientAddresses(found.jobId);
  const address = addresses.find((a) => a.recipient === recipient)?.address;
  if (!address) {
    return {
      ok: false,
      error: "There is still no email address on file for that recipient.",
    };
  }

  /*
    Every approval so far for this certificate and recipient. The next one
    is one higher — including when the address happens to be the same as
    before, because a person approving again is a new decision and should
    produce a message that actually goes.
  */
  const existing = await db
    .select({
      key: outboundEmails.idempotencyKey,
      state: outboundEmails.state,
    })
    .from(outboundEmails)
    .where(
      and(
        eq(outboundEmails.kind, OUTBOX_KINDS.certificate),
        eq(outboundEmails.jobId, found.jobId),
        eq(outboundEmails.recipient, recipient),
      ),
    );

  const mine = existing.filter(
    (row) => certificateFromKey(row.key) === found.id,
  );
  if (mine.length === 0) {
    return { ok: false, error: "There is nothing to retry for that recipient." };
  }

  /*
    Refused while one is still in flight. A pending row is going to be
    tried again on its own, and adding a second intent beside it is how one
    recipient gets two emails.
  */
  if (mine.some((row) => row.state === "pending")) {
    return {
      ok: false,
      error: "That recipient already has a send waiting. Let it finish first.",
    };
  }
  if (mine.some((row) => row.state === "sent")) {
    return {
      ok: false,
      error:
        "That version has already been accepted by the provider for this recipient.",
    };
  }

  const nextApproval =
    mine.reduce((highest, row) => Math.max(highest, approvalFromKey(row.key) ?? 1), 0) + 1;

  const [row] = certificateRows({
    jobId: found.jobId,
    certificateId: found.id,
    recipients: [{ recipient, address, approval: nextApproval }],
  });

  let inserted: { id: string }[];
  try {
    inserted = await db
      .insert(outboundEmails)
      .values(row)
      .onConflictDoNothing()
      .returning({ id: outboundEmails.id });
  } catch {
    return { ok: false, error: "That could not be queued. Please try again." };
  }

  if (inserted.length === 0) {
    return { ok: false, error: "That approval is already queued." };
  }

  try {
    await db.insert(activities).values({
      jobId: found.jobId,
      propertyId: found.propertyId,
      agentOrganisationId: found.agentOrganisationId,
      kind: "certificate.email_reapproved",
      actor: `user:${session.user.id}`,
      // The decision and which attempt it is. Never the address.
      detail: { recipient, version: found.version, approval: nextApproval },
    });
  } catch {
    /* ignored */
  }

  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind: "certificate.email_reapproved",
    subjectType: "certificate",
    subjectId: found.id,
    detail: { reference: found.reference, recipient, approval: nextApproval },
  });

  return {
    ok: true,
    queuedIds: inserted.map((entry) => entry.id),
    message:
      "Approved again, to the address shown. It is a new send — the earlier attempt is kept in the history.",
  };
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export type RecipientAddress = {
  recipient: CertificateRecipient;
  label: string;
  address: string | null;
};

/**
 * The addresses the chosen roles resolve to, right now.
 *
 * Shown to the administrator **before** they send, because "email the
 * agency" is not something anybody can check and "email
 * lettings@example.com" is. The worker resolves the same way at send time
 * and records what it actually used, so a change in between is visible
 * rather than silent.
 */
export async function certificateRecipientAddresses(
  jobId: string,
): Promise<RecipientAddress[]> {
  const db = getDb();
  if (!db || !UUID.test(jobId)) return [];

  const [row] = await db
    .select({
      organisationName: agentOrganisations.name,
      organisationEmail: agentOrganisations.email,
      customerName: customers.name,
      customerEmail: customers.email,
    })
    .from(jobs)
    .leftJoin(
      agentOrganisations,
      eq(agentOrganisations.id, jobs.agentOrganisationId),
    )
    .leftJoin(customers, eq(customers.id, jobs.billingCustomerId))
    .where(eq(jobs.id, jobId))
    .limit(1);

  if (!row) return [];

  const out: RecipientAddress[] = [];
  if (row.organisationName) {
    out.push({
      recipient: "agent",
      label: `Agency — ${row.organisationName}`,
      address: row.organisationEmail ?? null,
    });
  }
  if (row.customerName) {
    out.push({
      recipient: "customer",
      label: `Customer — ${row.customerName}`,
      address: row.customerEmail ?? null,
    });
  }
  return out;
}

export type JobCertificate = {
  id: string;
  certificateNumber: string;
  version: number;
  status: string;
  inspectionDate: string;
  nextDueDate: string;
  correctionReason: string | null;
  issuedAt: Date;
  issuedByName: string | null;
  documentId: string | null;
  filename: string | null;
  sizeBytes: number | null;
  /** What the worker actually sent, and to which address. Never a guess. */
  sentTo: unknown;
};

/** Every certificate for a job, newest version first. Admin-scoped callers. */
export async function listJobCertificates(
  jobId: string,
): Promise<JobCertificate[]> {
  const db = getDb();
  if (!db || !UUID.test(jobId)) return [];

  return db
    .select({
      id: certificates.id,
      certificateNumber: certificates.certificateNumber,
      version: certificates.version,
      status: certificates.status,
      inspectionDate: certificates.inspectionDate,
      nextDueDate: certificates.nextDueDate,
      correctionReason: certificates.correctionReason,
      issuedAt: certificates.issuedAt,
      issuedByName: appUsers.name,
      documentId: certificates.documentId,
      filename: documents.filename,
      sizeBytes: documents.sizeBytes,
      sentTo: documents.sentTo,
    })
    .from(certificates)
    .leftJoin(appUsers, eq(appUsers.id, certificates.issuedBy))
    .leftJoin(documents, eq(documents.id, certificates.documentId))
    .where(eq(certificates.jobId, jobId))
    .orderBy(desc(certificates.version));
}

export type PendingDocument = {
  id: string;
  filename: string;
  sizeBytes: number;
  uploadedAt: Date;
  uploadedByName: string | null;
};

/**
 * Uploaded and not yet released.
 *
 * The review queue for one job. A document with no certificate row has been
 * put there and read by nobody.
 */
export async function listPendingDocuments(
  jobId: string,
): Promise<PendingDocument[]> {
  const db = getDb();
  if (!db || !UUID.test(jobId)) return [];

  return db
    .select({
      id: documents.id,
      filename: documents.filename,
      sizeBytes: documents.sizeBytes,
      uploadedAt: documents.uploadedAt,
      uploadedByName: appUsers.name,
    })
    .from(documents)
    .leftJoin(appUsers, eq(appUsers.id, documents.uploadedBy))
    .leftJoin(certificates, eq(certificates.documentId, documents.id))
    .where(
      and(
        eq(documents.jobId, jobId),
        eq(documents.kind, "certificate"),
        isNull(certificates.id),
        // Sent back for correction: not waiting for review any more.
        isNull(documents.returnedAt),
      ),
    )
    .orderBy(asc(documents.uploadedAt));
}

export type ReturnedDocument = {
  id: string;
  filename: string;
  sizeBytes: number;
  uploadedAt: Date;
  returnedAt: Date;
  reason: string;
  returnedByName: string | null;
};

/**
 * Records the office sent back, oldest first. Never deleted, never released:
 * this is the history of what was wrong and who said so.
 */
export async function listReturnedDocuments(
  jobId: string,
): Promise<ReturnedDocument[]> {
  const db = getDb();
  if (!db || !UUID.test(jobId)) return [];

  const rows = await db
    .select({
      id: documents.id,
      filename: documents.filename,
      sizeBytes: documents.sizeBytes,
      uploadedAt: documents.uploadedAt,
      returnedAt: documents.returnedAt,
      reason: documents.returnReason,
      returnedByName: appUsers.name,
    })
    .from(documents)
    .leftJoin(appUsers, eq(appUsers.id, documents.returnedBy))
    .where(
      and(
        eq(documents.jobId, jobId),
        eq(documents.kind, "certificate"),
        sql`${documents.returnedAt} is not null`,
      ),
    )
    .orderBy(asc(documents.returnedAt));

  return rows.flatMap((row) =>
    row.returnedAt && row.reason ? [{ ...row, returnedAt: row.returnedAt, reason: row.reason }] : [],
  );
}

/**
 * The return the engineer still has to answer, if there is one.
 *
 * **Derived, not stored.** A return is open while the most recent returned
 * document has no certificate document uploaded after it — resubmitting (or
 * uploading a replacement) is what closes it. Nothing has to remember to clear
 * a flag, so there is no flag to get out of step.
 */
export async function latestOpenReturn(
  jobId: string,
): Promise<{ documentId: string; reason: string; returnedAt: Date } | null> {
  const db = getDb();
  if (!db || !UUID.test(jobId)) return null;

  const [latest] = await db
    .select({
      id: documents.id,
      reason: documents.returnReason,
      returnedAt: documents.returnedAt,
    })
    .from(documents)
    .where(
      and(
        eq(documents.jobId, jobId),
        eq(documents.kind, "certificate"),
        sql`${documents.returnedAt} is not null`,
      ),
    )
    .orderBy(desc(documents.returnedAt))
    .limit(1);
  if (!latest || !latest.returnedAt || !latest.reason) return null;

  const [answered] = await db
    .select({ id: documents.id })
    .from(documents)
    .where(
      and(
        eq(documents.jobId, jobId),
        eq(documents.kind, "certificate"),
        sql`${documents.uploadedAt} > ${latest.returnedAt}`,
      ),
    )
    .limit(1);
  if (answered) return null;

  return { documentId: latest.id, reason: latest.reason, returnedAt: latest.returnedAt };
}

/**
 * How many certificate documents are waiting for review, across the board.
 *
 * For the administrator's dashboard. A count, nothing else.
 */
export async function countPendingReview(): Promise<number> {
  const db = getDb();
  if (!db) return 0;
  try {
    const [row] = await db
      .select({ n: sql<number>`COUNT(*)` })
      .from(documents)
      .leftJoin(certificates, eq(certificates.documentId, documents.id))
      .where(
        and(
          eq(documents.kind, "certificate"),
          isNull(certificates.id),
          isNull(documents.returnedAt),
        ),
      );
    return Number(row?.n ?? 0);
  } catch {
    return 0;
  }
}

/**
 * The certificates an agency may see for one of its jobs.
 *
 * **Released only, and their own only.** The organisation is matched in the
 * `WHERE`, and a document with no certificate row is invisible here — which
 * is what "released" means in practice. The scope is passed by the caller
 * from `requireAgent()`; there is no unscoped variant of this function.
 */
export async function listAgencyJobCertificates(
  organisationId: string,
  jobId: string,
): Promise<JobCertificate[]> {
  const db = getDb();
  if (!db || !UUID.test(jobId) || !UUID.test(organisationId)) return [];

  return db
    .select({
      id: certificates.id,
      certificateNumber: certificates.certificateNumber,
      version: certificates.version,
      status: certificates.status,
      inspectionDate: certificates.inspectionDate,
      nextDueDate: certificates.nextDueDate,
      correctionReason: certificates.correctionReason,
      issuedAt: certificates.issuedAt,
      issuedByName: sql<string | null>`NULL`,
      documentId: certificates.documentId,
      filename: documents.filename,
      sizeBytes: documents.sizeBytes,
      /* An agency sees that it was issued, not our delivery bookkeeping. */
      sentTo: sql`NULL`,
    })
    .from(certificates)
    .innerJoin(jobs, eq(jobs.id, certificates.jobId))
    .leftJoin(documents, eq(documents.id, certificates.documentId))
    .where(
      and(
        eq(certificates.jobId, jobId),
        eq(jobs.agentOrganisationId, organisationId),
        eq(certificates.agentOrganisationId, organisationId),
      ),
    )
    .orderBy(desc(certificates.version));
}

// ---------------------------------------------------------------------------
// Reading the bytes
// ---------------------------------------------------------------------------

export type DocumentAccess =
  | { ok: true; filename: string; bytes: Uint8Array }
  | { ok: false; status: 404 | 503; error: string };

/**
 * A document's bytes, for a caller who has proved they may have them.
 *
 * The permission is decided here, from the database, for every request, and
 * it depends on what **kind** of document it is:
 *
 * - **A certificate** — BSCJ staff, or the engineer the job is assigned to
 *   (an engineer who is not on the job is a stranger to it), or the owning
 *   agency once it has been released. An uploaded, unreviewed PDF is not
 *   theirs to see.
 * - **An invoice** — BSCJ staff, or the owning agency once it has been
 *   issued. **Never an engineer**, on or off the job: an engineer carries no
 *   `invoice:read` anywhere in this application, and a restricted interface
 *   that happens to hand over an agency's negotiated rate is not restricted.
 *   A draft or voided invoice is BSCJ's working document and reaches nobody
 *   else.
 * - **Nobody else.** A tenant's scheduling session is a token for choosing
 *   an appointment; it has never been an identity and it grants nothing
 *   here.
 *
 * Every refusal is the same 404. Distinguishing "not yours" from "not
 * there" turns a document id into a probe for which documents exist.
 */
export async function readDocumentFor(
  scope: AccessScope,
  documentId: string,
  /** The office made this engineer a lead: any job's certificate, and still never an invoice. */
  leadEngineer = false,
): Promise<DocumentAccess> {
  const db = getDb();
  if (!db || !UUID.test(documentId)) {
    return { ok: false, status: 404, error: "Not found." };
  }

  const [row] = await db
    .select({
      id: documents.id,
      filename: documents.filename,
      blobKey: documents.blobKey,
      agentOrganisationId: documents.agentOrganisationId,
      jobId: documents.jobId,
      assignedEngineerId: jobs.assignedEngineerId,
      jobOrganisationId: jobs.agentOrganisationId,
      kind: documents.kind,
      certificateId: certificates.id,
      certificateStatus: certificates.status,
      invoiceId: invoices.id,
      invoiceStatus: invoices.status,
      invoiceOrganisationId: invoices.agentOrganisationId,
      invoicePeriodStart: invoices.periodStart,
    })
    .from(documents)
    .leftJoin(jobs, eq(jobs.id, documents.jobId))
    .leftJoin(certificates, eq(certificates.documentId, documents.id))
    .leftJoin(invoices, eq(invoices.documentId, documents.id))
    .where(eq(documents.id, documentId))
    .limit(1);

  if (!row) return { ok: false, status: 404, error: "Not found." };

  const isInvoice = row.kind === "invoice";

  /*
    "Released" means a different thing for each kind, and both are read from
    the row that owns the document rather than from the document itself:

    - a **certificate** is released once a certificate row points at it;
    - an **invoice** is released once its invoice row is issued, sent or
      paid. A draft has been approved by nobody and a voided one was
      withdrawn.
  */
  const released = isInvoice
    ? row.invoiceId !== null &&
      isInvoiceIssued((row.invoiceStatus ?? "draft") as InvoiceStatus)
    : row.certificateId !== null;

  let permitted = false;

  switch (scope.kind) {
    case "all":
      // BSCJ sees everything, released or not. Reviewing requires it.
      permitted = true;
      break;
    case "assigned":
      /*
        The engineer on the job — for a certificate, which is the record of
        work they did. **Never for an invoice.** They have no `invoice:read`
        capability anywhere in this application, and being assigned to a job
        is not a route around that.
      */
      permitted = row.kind === "certificate" && (leadEngineer || row.assignedEngineerId === scope.userId);
      break;
    case "organisation":
      /*
        Their own organisation, and only what has been released. Both
        columns are checked: the document carries the organisation so an
        access check never has to join, and the job is checked too so a
        mismatch between them fails closed rather than open.
      */
      /*
        A monthly invoice covers many jobs, so its document names none. Its second witness is the invoice itself,
        which must be a monthly one belonging to the same organisation; every other document still needs its job.
      */
      permitted =
        released &&
        row.agentOrganisationId !== null &&
        row.agentOrganisationId === scope.organisationId &&
        (row.jobId === null
          ? isInvoice && row.invoicePeriodStart !== null && row.invoiceOrganisationId === scope.organisationId
          : row.jobOrganisationId === scope.organisationId);
      break;
  }

  if (!permitted) return { ok: false, status: 404, error: "Not found." };

  const stored = await getDocument(row.blobKey);
  if (!stored.ok) {
    // The row exists and the bytes do not. Say so; do not pretend it is
    // missing, because that would hide a storage fault.
    return { ok: false, status: 503, error: "That document could not be read." };
  }

  return { ok: true, filename: row.filename, bytes: stored.bytes };
}
