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
const { draftSummaryForOffice } = await import("../../src/lib/documents/draft-gaps");

/**
 * The owner's appliance rules against a real database: what a save normalises, what a submission refuses, and what is
 * left alone. Records written before the rules are not rewritten. Every record is fictional.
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

async function one<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await conn.client.query(sql, params);
  return rows[0] as T;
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

const stored = async () => (await draftRow()).fields;
const save = async (fields: Record<string, string>) => {
  const result = await saveCertificateDraft({ session: engineer(), jobId: fixture.jobId, fields, expectedRevision: await revision() });
  assert.ok(result.ok, JSON.stringify(result));
  return result;
};
const sign = async () => {
  const result = await signCertificateDraft({
    session: engineer(), jobId: fixture.jobId, role: "issued", dataUrl: TEST_SIGNATURE_PNG, expectedRevision: await revision(),
  });
  assert.ok(result.ok, JSON.stringify(result));
};
/** A draft as it could have been saved before the rules: N/A for safe to use, no reason, no heat input. */
const legacy = (): Record<string, string> => {
  const fields: Record<string, string> = completeFields({ app_1_inspected: "No", app_1_safeToUse: "N/A" });
  delete fields.app_1_heatInput;
  return fields;
};
const writeRaw = (fields: Record<string, string>) =>
  conn.client.query("update certificate_draft set fields = $2::jsonb where job_id = $1", [fixture.jobId, JSON.stringify(fields)]);

describe("flueless appliances on save", () => {
  test("a first save and a later save both record N/A for the visual condition, and leave performance alone", async () => {
    await save(completeFields({ app_1_flueType: "FL", app_1_visualFlue: "Yes", app_1_fluePerformance: "" }));
    assert.equal((await stored()).app_1_visualFlue, "N/A");
    assert.equal((await stored()).app_1_fluePerformance, "");
    await save(completeFields({ app_1_flueType: " fl ", app_1_visualFlue: "No" }));
    assert.equal((await stored()).app_1_visualFlue, "N/A");
  });

  test("changing away from FL: a cleared answer stays cleared, and one save may carry the change and a fresh N/A", async () => {
    await save(completeFields({ app_1_flueType: "FL" }));
    await save(completeFields({ app_1_flueType: "RS", app_1_visualFlue: "" }));
    assert.equal((await stored()).app_1_visualFlue, "");
    await save(completeFields({ app_1_flueType: "FL" }));
    await save(completeFields({ app_1_flueType: "RS", app_1_visualFlue: "N/A" }));
    assert.equal((await stored()).app_1_visualFlue, "N/A", "the engineer's own answer is not taken away");
  });
});

describe("an editable draft written before the rules", () => {
  test("is kept as written, cannot be submitted, and says exactly what is needed", async () => {
    await save(completeFields());
    await sign();
    await writeRaw(legacy());
    const loaded = await loadCertificateDraft({ session: engineer(), jobId: fixture.jobId });
    assert.ok(loaded.ok);
    assert.equal(loaded.draft.fields.app_1_safeToUse, "N/A", "opening it changes nothing");

    const refused = await submit(undefined, await revision());
    assert.ok(!refused.ok);
    const missing: readonly string[] = "missing" in refused ? (refused.missing ?? []) : [];
    for (const words of ["Appliance safe to use (Yes, No)", "reason it was not inspected"]) {
      assert.ok(missing.some((m) => m.includes(words)), `${words}: ${JSON.stringify(missing)}`);
    }
    assert.ok(!missing.some((m) => m.includes("Heat input")), "no reading is demanded of an uninspected boiler");
    assert.deepEqual(await stored(), legacy());
    assert.equal((await pendingIds()).length, 0);
  });

  test("can be corrected, signed again and submitted", async () => {
    await save(legacy());
    await save({ ...legacy(), app_1_safeToUse: "Yes", app_1_inspectedReason: "Cupboard locked" });
    await sign();
    const result = await submit(undefined, await revision());
    assert.ok(result.ok, JSON.stringify(result));
  });
});

describe("a record already with the office, written before the rules", () => {
  test("is not rewritten by the summary or a release, and its document keeps the same bytes", async () => {
    await save(completeFields());
    await sign();
    const sent = await submit(undefined, await revision());
    assert.ok(sent.ok, JSON.stringify(sent));
    await writeRaw(legacy());
    const document = () => one<Record<string, unknown>>("select * from document where id = $1", [sent.documentId]);
    const documentBefore = await document();
    const draftBefore = await draftRow();

    const summary = await draftSummaryForOffice(fixture.jobId);
    assert.ok(summary?.summary.requiredForSubmission.some((m) => m.includes("Appliance safe to use")));
    assert.deepEqual(await draftRow(), draftBefore);
    assert.deepEqual(await document(), documentBefore);

    const released = await certs.releaseCertificate({
      session: admin(),
      jobId: fixture.jobId,
      documentId: sent.documentId,
      details: { certificateNumber: "TEST-0001", inspectionDate: "2026-09-20", nextDueDate: "2027-09-19", correctionReason: "", landlordDetailsConfirmed: true },
      today: "2026-09-22",
    });
    assert.ok(released.ok, JSON.stringify(released));
    assert.deepEqual((await draftRow()).fields, legacy());
    const documentAfter = await document();
    for (const column of ["sha256", "storage_key", "size_bytes", "filename"]) {
      assert.equal(documentAfter[column], documentBefore[column], column);
    }
  });
});
