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

describe("a generated record with a known gap cannot be released, whatever is posted", () => {
  test("a direct request carrying the confirmation is still refused; nothing is issued", async () => {
    await submitted({ certNo: "FIX-1", jobAddress: "14 Fixture Street", landlordName: "Ada Fixture" });
    for (const confirmed of [undefined, false, true]) {
      const refused = await release(confirmed);
      assert.equal(refused.ok, false, `confirmed=${String(confirmed)}`);
      assert.match(refused.ok ? "" : refused.error, /cannot be released[\s\S]*Send it back/);
    }
    assert.equal((await conn.client.query(`select count(*)::int as n from certificate`)).rows[0].n, 0, "nothing was issued");
  });

  test("the property address is never accepted in place of the landlord's", async () => {
    await submitted({ certNo: "FIX-1", jobAddress: "14 Fixture Street, Wolverhampton", landlordName: "Ada Fixture" });
    assert.equal((await release(true)).ok, false);
  });

  test("once corrected so the record carries a landlord name and address, it releases without any tick-box", async () => {
    await submitted({ certNo: "FIX-1", landlordName: "Ada Fixture", landlordAddress: "1 Owner Road" });
    const result = await release();
    assert.equal(result.ok, true, result.ok ? "" : result.error);
  });

  test("an agent's name and address, identified as such by the engineer, satisfy the same fields", async () => {
    await submitted({ certNo: "FIX-1", landlordName: "Northgate Lettings (agent for Ada Fixture)", landlordAddress: "1 High Street" });
    assert.equal((await release()).ok, true);
  });
});

describe("a document with no record behind it needs the reviewer's explicit verification", () => {
  test("refused without the tick, released with it; the message says why", async () => {
    const refused = await release();
    assert.equal(refused.ok, false);
    assert.match(refused.ok ? "" : refused.error, /not generated from a record/);
    const allowed = await release(true);
    assert.equal(allowed.ok, true, allowed.ok ? "" : allowed.error);
  });
});
