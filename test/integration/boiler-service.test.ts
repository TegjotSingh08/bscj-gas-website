import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  connect,
  reset,
  start,
  stop,
  type Connection,
} from "../support/disposable-postgres";
import { setDbForTesting } from "../../src/lib/db/client";
import { seed, type Fixture } from "../support/fixtures";

/**
 * A standalone boiler service is not a gas safety certificate. The server must
 * not offer a record to draft for it, however the request arrives.
 */

let conn: Connection;
let fixture: Fixture;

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
  fixture = await seed(conn);
  await conn.client.query(`update job set assigned_engineer_id = $1 where id = $2`, [
    fixture.engineerUserId,
    fixture.jobId,
  ]);
});

const engineer = () => ({
  user: { id: fixture.engineerUserId, email: "engineer@fixture.example.invalid", role: "engineer" },
  scope: { kind: "assigned" as const, userId: fixture.engineerUserId },
});

describe("the certificate record by product", () => {
  test("a CP12 job opens a draft", async () => {
    const { loadCertificateDraft } = await import("../../src/lib/documents/certificate-drafts");
    const result = await loadCertificateDraft({ session: engineer() as never, jobId: fixture.jobId });
    assert.equal(result.ok, true);
  });

  test("a boiler-service-only job offers no record, draft or submission", async () => {
    await conn.client.query(`update job set product_id = 'boiler-service' where id = $1`, [fixture.jobId]);
    const drafts = await import("../../src/lib/documents/certificate-drafts");

    const loaded = await drafts.loadCertificateDraft({ session: engineer() as never, jobId: fixture.jobId });
    assert.equal(loaded.ok, false);

    const saved = await drafts.saveCertificateDraft({
      session: engineer() as never,
      jobId: fixture.jobId,
      fields: { certNo: "TEST-NOT-VALID" },
      expectedRevision: 0,
    } as never);
    assert.equal(saved.ok, false);

    const { rows } = await conn.client.query(`select 1 from certificate_draft where job_id = $1`, [fixture.jobId]);
    assert.equal(rows.length, 0, "nothing was written");
  });

  test("the bundle still produces one", async () => {
    await conn.client.query(`update job set product_id = 'cp12-boiler-service' where id = $1`, [fixture.jobId]);
    const { loadCertificateDraft } = await import("../../src/lib/documents/certificate-drafts");
    const result = await loadCertificateDraft({ session: engineer() as never, jobId: fixture.jobId });
    assert.equal(result.ok, true);
  });
});
