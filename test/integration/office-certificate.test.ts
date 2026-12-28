process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";
process.env.BSCJ_DOCUMENT_STORE = "local";
process.env.BSCJ_DOCUMENT_DIR ??= "/tmp";
process.env.TZ = "UTC";

import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { BOILER_ROW_1, seed, type Fixture } from "../support/fixtures";
import { TEST_SIGNATURE_PNG } from "../support/signature";
import { setDbForTesting } from "../../src/lib/db/client";
import type { Session } from "../../src/lib/auth/session";
import { draftSummaryFor, saveCertificateDraft, signCertificateDraft, submitCertificateDraft } from "../../src/lib/documents/certificate-drafts";
import { returnCertificateForCorrection } from "../../src/lib/documents/certificates";
import { officeRecordState } from "../../src/lib/documents/draft-gaps";
import { listOpenCertificates } from "../../src/lib/documents/engineer-certificates";
import { recordVisitFinished } from "../../src/lib/jobs/work-actions";

/**
 * The paper route: the engineer did the visit on paper, the office copies the
 * certificate in, and the engineer signs it on their own phone.
 */
let conn: Connection;
let fx: Fixture;
const q = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => conn.client.query(sql, params).then((r) => r.rows as T[]);
before(async () => { await start(); conn = await connect(); setDbForTesting(conn.db as never); });
after(async () => { setDbForTesting(null); await stop(); });

const HOUR = 3_600_000;
const startedAt = () => new Date(Math.floor(Date.now() / 60_000) * 60_000 - 48 * HOUR);
beforeEach(async () => {
  await reset(conn);
  fx = await seed(conn);
  // The fixture job comes with a PDF already waiting; these visits start with nothing written.
  await q(`delete from document where job_id = $1`, [fx.jobId]);
  await visit(startedAt());
});
const visit = (at: Date, status = "engineer_assigned", engineerId: string | null = fx.engineerUserId) =>
  q(`update job set assigned_engineer_id = $1, lifecycle_status = $2, appointment_start = $3, appointment_end = $4, work_started_at = null, completed_at = null where id = $5`, [engineerId, status, at, new Date(at.getTime() + 45 * 60_000), fx.jobId]);
const as = (role: "admin" | "engineer", id: string): Session =>
  ({ user: { id, name: "Fixture", email: `${role}@fixture.example.invalid`, role }, scope: role === "admin" ? { kind: "all" } : { kind: "assigned", userId: id } }) as never;
const office = () => as("admin", fx.adminUserId);
const engineer = () => as("engineer", fx.engineerUserId);
const job = async () => (await q<{ lifecycle_status: string; completed_at: Date | null; work_started_at: Date | null }>(`select lifecycle_status, completed_at, work_started_at from job where id = $1`, [fx.jobId]))[0]!;
const finish = (session = office(), finishedAt: Date | null = new Date(startedAt().getTime() + HOUR)) => recordVisitFinished({ session, jobId: fx.jobId, finishedAt });
const stage = async (session = engineer()) => (await listOpenCertificates(session.scope))?.find((r) => r.jobId === fx.jobId)?.stage;

const FIELDS = {
  certNo: "TEST-NOT-VALID-0001", instEngineer: "Fixture Person", jobName: "Ada Fixture", jobAddress: "14 Fixture Street, Wolverhampton", jobPostcode: "WV1 1AA",
  sigDate: "20/09/2026", issuedPrintName: "Fixture Person", app_1_location: "Kitchen", app_1_type: "Boiler", app_1_make: "Fixture", ...BOILER_ROW_1,
  landlordName: "Ada Fixture", landlordAddress: "1 Owner Road, Wolverhampton", landlordPostcode: "WV1 1AB",
  coFitted: "yes", coTested: "yes", chkEmergency: "yes", chkTightness: "yes", chkPipework: "yes", chkBonding: "yes",
};
const save = async (session: Session, fields: Record<string, string>, expectedRevision: number) => {
  const saved = await saveCertificateDraft({ session, jobId: fx.jobId, fields, expectedRevision });
  assert.ok(saved.ok, JSON.stringify(saved));
  return saved.revision;
};
const sign = async (expectedRevision: number) => {
  const signed = await signCertificateDraft({ session: engineer(), jobId: fx.jobId, role: "issued", dataUrl: TEST_SIGNATURE_PNG, expectedRevision });
  assert.ok(signed.ok, JSON.stringify(signed));
  return signed.revision;
};
const submit = (session: Session, drawnFromRevision: number, submissionKey: string) =>
  submitCertificateDraft({ session, jobId: fx.jobId, bytes: new Uint8Array(readFileSync("docs/acceptance/TEST-NOT-VALID-certificate.pdf")), filename: "TEST-NOT-VALID-certificate.pdf", submissionKey, drawnFromRevision });

describe("the office records that a visit happened", () => {
  test("it is finished at the time given, says the office recorded it, and invents no start", async () => {
    const finishedAt = new Date(startedAt().getTime() + HOUR);
    assert.ok((await finish(office(), finishedAt)).ok);
    const row = await job();
    assert.equal(row.lifecycle_status, "completed");
    assert.equal(new Date(row.completed_at!).getTime(), finishedAt.getTime());
    assert.equal(row.work_started_at, null);
    const [event] = await q<{ detail: { recordedBy: string } }>(`select detail from activity where job_id = $1 and kind = 'job.completed'`, [fx.jobId]);
    assert.equal(event!.detail.recordedBy, "office");
    const [audit] = await q<{ detail: { recordedBy: string } }>(`select detail from audit_event where kind = 'job.completed'`);
    assert.equal(audit!.detail.recordedBy, "office");
    assert.equal((await finish()).ok, false, "not twice");
    assert.equal((await q(`select 1 from activity where job_id = $1 and kind = 'job.completed'`, [fx.jobId])).length, 1);
  });

  test("two presses at once record it once", async () => {
    const results = await Promise.all([finish(), finish()]);
    assert.equal(results.filter((r) => r.ok).length, 1);
    assert.equal((await q(`select 1 from activity where job_id = $1 and kind = 'job.completed'`, [fx.jobId])).length, 1);
  });

  test("an engineer cannot use it, and nothing is recorded before its time or for nobody", async () => {
    await assert.rejects(finish(engineer()));
    assert.equal((await finish(office(), null)).ok, false);
    assert.equal((await finish(office(), new Date(Date.now() + HOUR))).ok, false);
    await visit(new Date(Date.now() + 24 * HOUR));
    assert.equal((await finish()).ok, false);
    await visit(startedAt(), "scheduled", null);
    assert.equal((await finish()).ok, false);
    const row = await job();
    assert.equal(row.lifecycle_status, "scheduled");
    assert.equal(row.completed_at, null);
  });
});

describe("the office copies the paper, and the engineer signs", () => {
  test("nothing can be written until the visit has happened", async () => {
    assert.equal((await saveCertificateDraft({ session: office(), jobId: fx.jobId, fields: FIELDS, expectedRevision: 0 })).ok, false);
    assert.equal(await officeRecordState(fx.jobId), "none");
  });

  test("from half written, to ready to sign, to with the office", async () => {
    assert.ok((await finish()).ok);
    assert.equal(await stage(), "to_write");

    let revision = await save(office(), { ...FIELDS, chkBonding: "" }, 0);
    assert.equal(await stage(), "draft");
    assert.equal(await officeRecordState(fx.jobId), "started");

    revision = await save(office(), FIELDS, revision);
    assert.equal(await stage(), "to_sign");
    assert.equal(await officeRecordState(fx.jobId), "to_sign");
    assert.equal((await draftSummaryFor(engineer(), fx.jobId))?.readyToSign, true);

    // The office cannot send it without the engineer's mark.
    assert.equal((await submit(office(), revision, "office-unsigned")).ok, false);

    revision = await sign(revision);
    assert.equal(await stage(), "draft", "signed, and still to be sent");
    assert.ok((await submit(engineer(), revision, "signed")).ok);
    assert.equal(await stage(), "with_office");
    assert.equal(await officeRecordState(fx.jobId), "sent");
  });

  test("a change by the office after it is signed asks for the signature again", async () => {
    assert.ok((await finish()).ok);
    const revision = await sign(await save(office(), FIELDS, 0));
    await save(office(), { ...FIELDS, app_1_highCO: "14" }, revision);
    assert.equal(await stage(), "to_sign");
  });

  test("one sent back says so, although nothing in it is missing", async () => {
    assert.ok((await finish()).ok);
    const sent = await submit(engineer(), await sign(await save(office(), FIELDS, 0)), "first");
    assert.ok(sent.ok, JSON.stringify(sent));
    const returned = await returnCertificateForCorrection({ session: office(), jobId: fx.jobId, documentId: sent.documentId, reason: "The boiler model is wrong." });
    assert.ok(returned.ok, JSON.stringify(returned));
    assert.equal(await stage(), "sent_back");
  });

  test("another engineer sees none of it", async () => {
    assert.ok((await finish()).ok);
    await save(office(), FIELDS, 0);
    const other = as("engineer", fx.otherEngineerUserId);
    assert.equal(await stage(other), undefined);
    assert.equal(await draftSummaryFor(other, fx.jobId), null);
  });
});
