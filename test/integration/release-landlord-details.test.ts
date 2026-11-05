process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";

import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

const { setDbForTesting } = await import("../../src/lib/db/client");
const { releaseCertificate } = await import("../../src/lib/documents/certificates");

let conn: Connection;
let fx: Fixture;

before(async () => {
  await start();
  conn = await connect();
  setDbForTesting(conn.db as never);
});
after(async () => {
  setDbForTesting(null);
  await stop();
});
beforeEach(async () => {
  await reset(conn);
  fx = await seed(conn);
});

const admin = () => ({ user: { id: fx.adminUserId, email: "admin@fixture.example.invalid", role: "admin" }, scope: { kind: "all" } }) as never;

async function submitted(fields: Record<string, string>) {
  await conn.client.query(
    `insert into certificate_draft (job_id, fields, revision, submitted_document_id, submitted_at, submission_key)
     values ($1, $2::jsonb, 3, $3, now(), 'k')`,
    [fx.jobId, JSON.stringify(fields), fx.documentIds[0]],
  );
}

const release = (confirmed?: boolean) =>
  releaseCertificate({
    session: admin(),
    jobId: fx.jobId,
    documentId: fx.documentIds[0],
    details: { certificateNumber: "FIX-1", inspectionDate: "2026-11-01", nextDueDate: "2027-11-01", correctionReason: null, landlordDetailsConfirmed: confirmed },
    today: "2026-11-05",
  });

describe("releasing a record that has no landlord name or address", () => {
  test("is refused until the reviewer confirms the PDF carries them; nothing is substituted", async () => {
    await submitted({ certNo: "FIX-1", jobAddress: "14 Fixture Street", landlordName: "Ada Fixture" });
    const refused = await release();
    assert.equal(refused.ok, false);
    assert.match(refused.ok ? "" : refused.errors?.landlordDetailsConfirmed ?? "", /landlord name or address/);
    assert.equal((await conn.client.query(`select count(*)::int as n from certificate`)).rows[0].n, 0, "nothing was issued");

    const allowed = await release(true);
    assert.equal(allowed.ok, true, allowed.ok ? "" : allowed.error);
  });

  test("a record with a landlord name and address releases without the extra confirmation", async () => {
    await submitted({ certNo: "FIX-1", landlordName: "Ada Fixture", landlordAddress: "1 Owner Road" });
    const result = await release();
    assert.equal(result.ok, true, result.ok ? "" : result.error);
  });
});
