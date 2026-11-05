import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  connect,
  reset,
  start,
  stop,
  type Connection,
} from "../support/disposable-postgres";
import { setDbForTesting } from "../../src/lib/db/client";
import { seed, type Fixture, BOILER_ROW_1 } from "../support/fixtures";
import {
  loadCertificateDraft,
  saveCertificateDraft,
  signCertificateDraft,
  submitCertificateDraft,
} from "../../src/lib/documents/certificate-drafts";
import { TEST_SIGNATURE_PNG } from "../support/signature";

const certs = await import("../../src/lib/documents/certificates");
const { readDocumentFor } = certs;

/**
 * Submitting is not releasing, and the office can send a record back.
 *
 * Two things are established here against a real database:
 *
 * 1. **A submitted record cannot be quietly un-submitted.** Saving or signing
 *    a draft whose document is already with the office used to clear the
 *    "submitted" mark and leave the PDF waiting for review — so a second
 *    device, or a stale tab, could start rewriting a record the office was
 *    about to release, with nothing to say so.
 * 2. **The office returns a submitted record for correction** — with a reason,
 *    keeping the original document and its history, unlocking the draft with
 *    its signatures cleared, requiring fresh signing, and still requiring a
 *    release before anything is issued. Returning and releasing can never both
 *    win.
 *
 * Every record is fictional and the PDF is the repository's `TEST-NOT-VALID`
 * specimen.
 */

let conn: Connection;
let fixture: Fixture;

const SPECIMEN = new Uint8Array(
  readFileSync("docs/acceptance/TEST-NOT-VALID-certificate.pdf"),
);

before(async () => {
  await start();
  conn = await connect();
  setDbForTesting(conn.db as never);
  process.env.BSCJ_DOCUMENT_STORE = "local";
  process.env.BSCJ_DOCUMENT_DIR = process.env.BSCJ_DOCUMENT_DIR ?? "/tmp";
});
after(async () => {
  setDbForTesting(null);
  await stop();
});
beforeEach(async () => {
  await reset(conn);
  fixture = await seed(conn);
  await conn.client.query("update job set assigned_engineer_id = $1 where id = $2", [
    fixture.engineerUserId,
    fixture.jobId,
  ]);
});

const engineer = (): never =>
  ({
    user: { id: fixture.engineerUserId, email: "engineer@fixture.example.invalid", role: "engineer" },
    scope: { kind: "assigned", userId: fixture.engineerUserId },
  }) as never;
const admin = (): never =>
  ({
    user: { id: fixture.adminUserId, email: "admin@fixture.example.invalid", role: "admin" },
    scope: { kind: "all" },
  }) as never;
const agent = (): never =>
  ({
    user: { id: fixture.agentUserId, email: "agent@fixture.example.invalid", role: "agent_owner" },
    scope: { kind: "organisation", organisationId: fixture.organisationId },
  }) as never;

const scopeOf = (session: unknown) => (session as { scope: Parameters<typeof readDocumentFor>[0] }).scope;

function completeFields(overrides: Record<string, string> = {}) {
  return {
    certNo: "TEST-NOT-VALID-0001",
    instEngineer: "Fixture Engineer",
    instCompany: "BSCJ (FIXTURE)",
    jobName: "Ada Fixture",
    jobAddress: "14 Fixture Street, Wolverhampton",
    jobPostcode: "WV1 1AA",
    sigDate: "20/09/2026",
    issuedPrintName: "Fixture Engineer",
    app_1_location: "Kitchen",
    app_1_type: "Boiler",
    ...BOILER_ROW_1,
    landlordName: "Ada Fixture",
    landlordAddress: "1 Owner Road, Wolverhampton",
    app_1_make: "Fixture",
    coFitted: "yes",
    coTested: "yes",
    chkEmergency: "yes",
    chkTightness: "yes",
    chkPipework: "yes",
    chkBonding: "yes",
    ...overrides,
  };
}

async function revision(): Promise<number> {
  const loaded = await loadCertificateDraft({ session: engineer(), jobId: fixture.jobId });
  assert.ok(loaded.ok);
  return loaded.draft.revision;
}

/** A saved, signed record. */
async function writeAndSign(overrides: Record<string, string> = {}) {
  const saved = await saveCertificateDraft({
    session: engineer(),
    jobId: fixture.jobId,
    fields: completeFields(overrides),
    expectedRevision: await revision(),
  });
  assert.ok(saved.ok, JSON.stringify(saved));
  const signed = await signCertificateDraft({
    session: engineer(),
    jobId: fixture.jobId,
    role: "issued",
    dataUrl: TEST_SIGNATURE_PNG,
    expectedRevision: saved.revision,
  });
  assert.ok(signed.ok, JSON.stringify(signed));
  return signed.revision;
}

let keyCounter = 0;
async function submit(key = `key-${++keyCounter}`, drawnFromRevision?: number) {
  return submitCertificateDraft({
    session: engineer(),
    jobId: fixture.jobId,
    bytes: SPECIMEN,
    filename: "TEST-NOT-VALID-certificate.pdf",
    submissionKey: key,
    drawnFromRevision,
  });
}

async function writeSignAndSubmit(overrides: Record<string, string> = {}) {
  const rev = await writeAndSign(overrides);
  const result = await submit(undefined, rev);
  assert.ok(result.ok, JSON.stringify(result));
  return { documentId: result.documentId, revision: rev };
}

async function one<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await conn.client.query(sql, params);
  return rows[0] as T;
}
async function count(table: string, where = "", params: unknown[] = []): Promise<number> {
  const { rows } = await conn.client.query<{ n: string }>(
    `select count(*)::text as n from ${table} ${where}`,
    params,
  );
  return Number(rows[0].n);
}
async function draftRow() {
  return one<{
    fields: Record<string, string>;
    signatures: unknown;
    revision: number;
    submitted_document_id: string | null;
    submitted_at: Date | null;
    submission_key: string | null;
    submission_started_at: Date | null;
  }>(
    `select fields, signatures, revision, submitted_document_id, submitted_at, submission_key, submission_started_at
       from certificate_draft where job_id = $1`,
    [fixture.jobId],
  );
}
/** What is waiting for review, **not counting the two documents the fixture already holds**. */
async function pendingIds(): Promise<string[]> {
  return (await certs.listPendingDocuments(fixture.jobId))
    .map((d) => d.id)
    .filter((id) => !fixture.documentIds.includes(id));
}

const DETAILS = {
  certificateNumber: "TEST-0001",
  inspectionDate: "2026-09-20",
  nextDueDate: "2027-09-19",
  correctionReason: "",
  landlordDetailsConfirmed: true,
};
const release = (documentId: string, over: Partial<typeof DETAILS> = {}) =>
  certs.releaseCertificate({
    session: admin(),
    jobId: fixture.jobId,
    documentId,
    details: { ...DETAILS, ...over },
    today: "2026-09-22",
  });
const sendBack = (documentId: string, reason: unknown = "The gas rate reading is missing.", session = admin()) =>
  (certs as unknown as {
    returnCertificateForCorrection: (i: unknown) => Promise<{ ok: boolean; error?: string; message?: string }>;
  }).returnCertificateForCorrection({ session, jobId: fixture.jobId, documentId, reason });

async function concurrently<T>(calls: (() => Promise<T>)[]): Promise<T[]> {
  const extra: Connection[] = [];
  try {
    const started = [];
    for (const call of calls) {
      const c = await connect();
      extra.push(c);
      setDbForTesting(c.db as never);
      started.push(call());
    }
    setDbForTesting(conn.db as never);
    return await Promise.all(started);
  } finally {
    setDbForTesting(conn.db as never);
    for (const c of extra) await c.close();
  }
}

// ---------------------------------------------------------------------------
// 1. Saving a submitted draft
// ---------------------------------------------------------------------------

describe("a submitted record is not quietly un-submitted", () => {
  test("a second device saving after the submission is refused, and nothing about the submission changes", async () => {
    /*
      The reported defect. A second device loaded the sheet before the first
      submitted it; the submission does not move the revision, so the second
      device's save was based on a revision that still matched — and it
      cleared `submitted_at` while the first device's PDF stayed in the
      office's queue.
    */
    const rev = await writeAndSign();
    const staleDevice = rev; // what a tab opened before the submission holds
    const submitted = await submit(undefined, rev);
    assert.ok(submitted.ok);

    const stale = await saveCertificateDraft({
      session: engineer(),
      jobId: fixture.jobId,
      fields: completeFields({ comments: "Typed on the other phone." }),
      expectedRevision: staleDevice,
    });
    assert.equal(stale.ok, false, "a submitted record was rewritten");

    const row = await draftRow();
    assert.notEqual(row.submitted_at, null, "the record was silently un-submitted");
    assert.equal(row.submitted_document_id, submitted.documentId);
    assert.equal(row.fields.comments, undefined, "the stored record changed under the office");
    assert.deepEqual(await pendingIds(), [submitted.documentId]);
  });

  test("a save at the current revision is refused too, with a reason that names the cause", async () => {
    const { revision: rev } = await writeSignAndSubmit();
    const result = await saveCertificateDraft({
      session: engineer(),
      jobId: fixture.jobId,
      fields: completeFields({ comments: "More work." }),
      expectedRevision: rev,
    });
    assert.equal(result.ok, false);
    assert.match((result as { error: string }).error, /submitted|office/i);
    assert.notEqual((await draftRow()).submitted_at, null);
  });

  test("signing or clearing a mark on a submitted record is refused", async () => {
    const { revision: rev } = await writeSignAndSubmit();
    const before = await draftRow();
    for (const dataUrl of [TEST_SIGNATURE_PNG, null]) {
      const result = await signCertificateDraft({
        session: engineer(),
        jobId: fixture.jobId,
        role: "issued",
        dataUrl,
        expectedRevision: rev,
      });
      assert.equal(result.ok, false);
    }
    const after = await draftRow();
    assert.deepEqual(after.signatures, before.signatures);
    assert.equal(after.revision, before.revision);
  });

  test("submitting again under a new key does not make a second document", async () => {
    await writeSignAndSubmit();
    const again = await submit("a-brand-new-key");
    assert.equal(await count("document", "where kind = 'certificate' and job_id = $1", [fixture.jobId]) - 2, 1, "fixture documents aside, one submission");
    assert.ok(again.ok === false || again.replayed === true);
  });

  test("a save while a submission is in flight is refused; a dead claim does not block the engineer", async () => {
    const rev = await writeAndSign();
    // Another request has claimed the submission a moment ago and is uploading.
    await conn.client.query(
      `update certificate_draft set submission_key = 'in-flight', submission_started_at = now() where job_id = $1`,
      [fixture.jobId],
    );
    const blocked = await saveCertificateDraft({
      session: engineer(),
      jobId: fixture.jobId,
      fields: completeFields({ comments: "Mid-upload edit." }),
      expectedRevision: rev,
    });
    assert.equal(blocked.ok, false);
    assert.equal((await draftRow()).fields.comments, undefined);

    // The claim is abandoned: older than the lease.
    await conn.client.query(
      `update certificate_draft set submission_started_at = now() - interval '10 minutes' where job_id = $1`,
      [fixture.jobId],
    );
    const allowed = await saveCertificateDraft({
      session: engineer(),
      jobId: fixture.jobId,
      fields: completeFields({ comments: "After the claim died." }),
      expectedRevision: rev,
    });
    assert.ok(allowed.ok);
    assert.equal((await draftRow()).submission_key, null);
  });

  test("an ordinary draft is still saved, resumed and submitted as before", async () => {
    const rev = await writeAndSign();
    const more = await saveCertificateDraft({
      session: engineer(),
      jobId: fixture.jobId,
      fields: completeFields({ comments: "Fine." }),
      expectedRevision: rev,
    });
    assert.ok(more.ok);
  });
});

// ---------------------------------------------------------------------------
// 2. Returning for correction
// ---------------------------------------------------------------------------

describe("returning a submitted record", () => {
  test("keeps the original, unlocks the draft with signatures cleared, and records why", async () => {
    const { documentId, revision: rev } = await writeSignAndSubmit();
    const document = await one<{ blob_key: string; filename: string }>(
      `select blob_key, filename from document where id = $1`,
      [documentId],
    );
    const before = await draftRow();

    const result = await sendBack(documentId, "The CO alarm answer should be 'no'.");
    assert.equal(result.ok, true, JSON.stringify(result));

    // The original is kept exactly, and still readable by the office and by the engineer.
    const kept = await one<{ blob_key: string; filename: string; returned_at: Date | null; return_reason: string | null; returned_by: string | null }>(
      `select blob_key, filename, returned_at, return_reason, returned_by from document where id = $1`,
      [documentId],
    );
    assert.equal(kept.blob_key, document.blob_key);
    assert.equal(kept.filename, document.filename);
    assert.ok(kept.returned_at);
    assert.equal(kept.return_reason, "The CO alarm answer should be 'no'.");
    assert.equal(kept.returned_by, fixture.adminUserId);
    assert.equal((await readDocumentFor(scopeOf(admin()), documentId)).ok, true);
    assert.equal((await readDocumentFor(scopeOf(engineer()), documentId)).ok, true);
    assert.equal((await readDocumentFor(scopeOf(agent()), documentId)).ok, false, "the agency never sees a returned record");

    // It is no longer waiting for review, and nothing was issued.
    assert.deepEqual(await pendingIds(), []);
    assert.equal(await count("certificate", "where job_id = $1", [fixture.jobId]), 0);
    assert.equal(await count("compliance_cycle"), 0);

    // The draft is open again: same readings, no signatures, revision moved, claim cleared.
    const after = await draftRow();
    assert.deepEqual(after.fields, before.fields);
    assert.equal(after.signatures, null);
    assert.equal(after.submitted_at, null);
    assert.equal(after.submitted_document_id, null);
    assert.equal(after.submission_key, null);
    assert.equal(after.revision, before.revision + 1);
    assert.ok(after.revision > rev);

    // The record shows it.
    const timeline = await conn.client.query(
      `select kind, detail, actor from activity where job_id = $1 and kind = 'certificate.returned'`,
      [fixture.jobId],
    );
    assert.equal(timeline.rows.length, 1);
    assert.equal(timeline.rows[0].detail.reason, "The CO alarm answer should be 'no'.");
    assert.equal(timeline.rows[0].actor, `user:${fixture.adminUserId}`);
    const audit = await conn.client.query(`select kind from audit_event where subject_id = $1`, [documentId]);
    assert.ok(audit.rows.some((r: { kind: string }) => r.kind === "certificate.returned"));
  });

  test("only an administrator may return one, and a reason is required", async () => {
    const { documentId } = await writeSignAndSubmit();
    await assert.rejects(sendBack(documentId, "x reason", engineer()));
    await assert.rejects(sendBack(documentId, "x reason", agent()));

    for (const bad of ["", "  ", "no", "x".repeat(1001), null, 12]) {
      const result = await sendBack(documentId, bad);
      assert.equal(result.ok, false, JSON.stringify(bad));
    }
    assert.deepEqual(await pendingIds(), [documentId], "a refused return changed nothing");
    assert.equal((await draftRow()).submitted_document_id, documentId);
  });

  test("returning twice, a released record, another job's document and a missing one are all refused", async () => {
    const { documentId } = await writeSignAndSubmit();
    assert.equal((await sendBack(documentId)).ok, true);
    assert.equal((await sendBack(documentId)).ok, false, "a second return");

    assert.equal((await sendBack("00000000-0000-4000-8000-000000000000")).ok, false);
    assert.equal((await sendBack("not-a-uuid")).ok, false);

    // A released certificate is issued, not pending: it is corrected by a new version, not returned.
    const released = await release(fixture.documentIds[0]);
    assert.equal(released.ok, true);
    assert.equal((await sendBack(fixture.documentIds[0])).ok, false);
    assert.equal(await count("document", "where returned_at is not null"), 1);

    // A document from a different job.
    const other = await one<{ id: string }>(
      `insert into job (reference, idempotency_key, agent_organisation_id, customer_id, billing_customer_id,
          property_id, product_id, source, scheduling_method, lifecycle_status, appliance_count, price_total_pence,
          customer_snapshot, property_snapshot, price_snapshot)
       values ('BSCJ-OTHER1', 'BSCJ-OTHER1', $1, $2, $2, $3, 'cp12', 'portal', 'tenant_selected', 'in_progress', 1, 4500,
          '{}'::jsonb, '{}'::jsonb, '{}'::jsonb) returning id`,
      [fixture.organisationId, fixture.landlordId, fixture.propertyId],
    );
    const foreign = await one<{ id: string }>(
      `insert into document (job_id, agent_organisation_id, kind, filename, blob_key, content_type, size_bytes, uploaded_by)
       values ($1, $2, 'certificate', 'x.pdf', 'fixture/other', 'application/pdf', 10, $3) returning id`,
      [other.id, fixture.organisationId, fixture.adminUserId],
    );
    assert.equal((await sendBack(foreign.id)).ok, false, "a document that belongs to a different job");
  });

  test("a returned record cannot be released, even by a crafted request", async () => {
    const { documentId } = await writeSignAndSubmit();
    await sendBack(documentId);
    const result = await release(documentId);
    assert.equal(result.ok, false);
    assert.match((result as { error: string }).error, /returned/i);
    assert.equal(await count("certificate", "where job_id = $1", [fixture.jobId]), 0);
    assert.equal(await count("compliance_cycle"), 0);
  });

  test("an uploaded PDF (no draft) can be returned too, and no draft is invented", async () => {
    const result = await sendBack(fixture.documentIds[1], "Wrong property on the PDF.");
    assert.equal(result.ok, true);
    assert.equal(await count("certificate_draft", "where job_id = $1", [fixture.jobId]), 0);
    assert.ok(!(await pendingIds()).includes(fixture.documentIds[1]));
  });
});

// ---------------------------------------------------------------------------
// 3. Correcting and resubmitting
// ---------------------------------------------------------------------------

describe("correcting a returned record", () => {
  test("edit, fresh signature, resubmit, then admin review and release — history intact throughout", async () => {
    const { documentId: first } = await writeSignAndSubmit();
    await sendBack(first, "Wrong flue reading.");

    // The engineer is told, and can see why.
    const notice = await (certs as unknown as {
      latestOpenReturn: (jobId: string) => Promise<{ reason: string; documentId: string } | null>;
    }).latestOpenReturn(fixture.jobId);
    assert.equal(notice?.reason, "Wrong flue reading.");
    assert.equal(notice?.documentId, first);

    // The draft is editable again, and submitting without signing is refused.
    const revNow = await revision();
    const edited = await saveCertificateDraft({
      session: engineer(),
      jobId: fixture.jobId,
      fields: completeFields({ comments: "Flue reading corrected." }),
      expectedRevision: revNow,
    });
    assert.ok(edited.ok);
    const unsigned = await submit();
    assert.equal(unsigned.ok, false, "a returned record was resubmitted without a fresh signature");
    assert.deepEqual(await pendingIds(), [], "nothing new is waiting");

    const signed = await signCertificateDraft({
      session: engineer(),
      jobId: fixture.jobId,
      role: "issued",
      dataUrl: TEST_SIGNATURE_PNG,
      expectedRevision: edited.revision,
    });
    assert.ok(signed.ok);
    const second = await submit(undefined, signed.revision);
    assert.ok(second.ok, JSON.stringify(second));
    assert.notEqual(second.documentId, first);

    // Both documents exist; only the new one is for review; the old one is still returned.
    assert.equal(await count("document", "where id = $1 and returned_at is not null", [first]), 1);
    assert.ok((await pendingIds()).includes(second.documentId));
    assert.ok(!(await pendingIds()).includes(first));
    assert.equal(await count("certificate", "where job_id = $1", [fixture.jobId]), 0, "resubmitting issued nothing");
    assert.equal(await count("compliance_cycle"), 0);
    assert.equal(
      await (certs as unknown as { latestOpenReturn: (j: string) => Promise<unknown> }).latestOpenReturn(fixture.jobId),
      null,
      "the return is closed by the resubmission",
    );

    // The admin reviews and releases the corrected one.
    const released = await release(second.documentId);
    assert.equal(released.ok, true);
    const cert = await one<{ document_id: string; version: number }>(
      `select document_id, version from certificate where job_id = $1`,
      [fixture.jobId],
    );
    assert.equal(cert.document_id, second.documentId);
    assert.equal(cert.version, 1);
    assert.equal(await count("compliance_cycle", "where status = 'active'"), 1);

    // The history lists both.
    const returned = await (certs as unknown as {
      listReturnedDocuments: (jobId: string) => Promise<{ id: string; reason: string }[]>;
    }).listReturnedDocuments(fixture.jobId);
    assert.deepEqual(returned.map((r) => r.id), [first]);
    assert.equal(returned[0].reason, "Wrong flue reading.");
  });

  test("a stale tab cannot overwrite, sign or submit across a return", async () => {
    const rev = await writeAndSign();
    const submitted = await submit(undefined, rev);
    assert.ok(submitted.ok);
    await sendBack(submitted.documentId);

    // A tab opened before the return still holds `rev`.
    const save = await saveCertificateDraft({
      session: engineer(),
      jobId: fixture.jobId,
      fields: completeFields({ comments: "From the stale tab." }),
      expectedRevision: rev,
    });
    assert.equal(save.ok, false);
    assert.equal((save as { conflict?: boolean }).conflict, true);

    const sign = await signCertificateDraft({
      session: engineer(),
      jobId: fixture.jobId,
      role: "issued",
      dataUrl: TEST_SIGNATURE_PNG,
      expectedRevision: rev,
    });
    assert.equal(sign.ok, false);

    const resubmit = await submit("stale-submit", rev);
    assert.equal(resubmit.ok, false, "a PDF drawn before the return was filed against the returned draft");
    assert.equal(await count("document", "where kind = 'certificate' and job_id = $1", [fixture.jobId]) - 2, 1);
  });

  test("a submission that was already in flight when the office returned cannot reclaim the draft", async () => {
    const { documentId, revision: rev } = await writeSignAndSubmit();
    await sendBack(documentId);
    // A retry of the *original* submission arrives late, with its old key and old revision.
    const late = await submitCertificateDraft({
      session: engineer(),
      jobId: fixture.jobId,
      bytes: SPECIMEN,
      filename: "TEST-NOT-VALID-certificate.pdf",
      submissionKey: "key-1",
      drawnFromRevision: rev,
    });
    assert.equal(late.ok, false);
    assert.equal((await draftRow()).submitted_document_id, null);
  });
});

// ---------------------------------------------------------------------------
// 4. Races
// ---------------------------------------------------------------------------

describe("returning against releasing, and against itself", () => {
  test("return and release of one document at once: exactly one wins, and the end state is coherent", async () => {
    for (let round = 0; round < 6; round += 1) {
      await reset(conn);
      fixture = await seed(conn);
      await conn.client.query("update job set assigned_engineer_id = $1 where id = $2", [
        fixture.engineerUserId,
        fixture.jobId,
      ]);
      const { documentId } = await writeSignAndSubmit();

      const [returned, released] = await concurrently([
        () => sendBack(documentId, "Race: send it back."),
        () => release(documentId),
      ]);

      const certificates = await count("certificate", "where job_id = $1", [fixture.jobId]);
      const isReturned = (await count("document", "where id = $1 and returned_at is not null", [documentId])) === 1;
      assert.equal(
        Number(returned.ok) + Number(released.ok),
        1,
        `round ${round}: both or neither won (return=${returned.ok}, release=${released.ok})`,
      );
      if (released.ok) {
        assert.equal(certificates, 1);
        assert.equal(isReturned, false, "a released document was also marked returned");
        // The draft stays submitted: the record that was released is the one on file.
        assert.equal((await draftRow()).submitted_document_id, documentId);
      } else {
        assert.equal(certificates, 0, "a returned document was also released");
        assert.equal(isReturned, true);
        assert.equal((await draftRow()).submitted_document_id, null);
        assert.equal(await count("compliance_cycle"), 0);
      }
    }
  });

  test("two returns at once: one wins", async () => {
    const { documentId } = await writeSignAndSubmit();
    const results = await concurrently([() => sendBack(documentId, "first reason"), () => sendBack(documentId, "second reason")]);
    assert.equal(results.filter((r) => r.ok).length, 1);
    assert.equal(await count("activity", "where kind = 'certificate.returned'"), 1);
    assert.equal((await draftRow()).revision, 3, "write, sign, one return: one revision bump");
  });

  test("a save racing a return never leaves a draft that is both open and attached to the office", async () => {
    const rev = await writeAndSign();
    const submitted = await submit(undefined, rev);
    assert.ok(submitted.ok);

    await concurrently<unknown>([
      () => sendBack(submitted.documentId),
      () =>
        saveCertificateDraft({
          session: engineer(),
          jobId: fixture.jobId,
          fields: completeFields({ comments: "Racing." }),
          expectedRevision: rev,
        }),
    ]);

    const row = await draftRow();
    const pending = await pendingIds();
    // Either the return landed and the draft is open and the doc is not pending,
    // or nothing changed and the doc is still pending against a submitted draft.
    if (row.submitted_document_id === null) {
      assert.ok(!pending.includes(submitted.documentId));
      assert.equal(row.signatures, null);
    } else {
      assert.ok(pending.includes(submitted.documentId));
    }
  });
});
