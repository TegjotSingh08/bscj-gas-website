process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";

import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

const { setDbForTesting } = await import("../../src/lib/db/client");
const { draftSummaryForOffice } = await import("../../src/lib/documents/draft-gaps");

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

describe("the office summary describes the submitted document, not a later edit", () => {
  test("bound to the document the draft was submitted as; none once the record is reopened", async () => {
    await conn.client.query(
      `insert into certificate_draft (job_id, fields, revision, submitted_document_id, submitted_at, submission_key)
       values ($1, '{"certNo":"A-1","app_1_type":"Boiler"}'::jsonb, 3, $2, now(), 'k')`,
      [fx.jobId, fx.documentIds[0]],
    );
    const bound = await draftSummaryForOffice(fx.jobId);
    assert.equal(bound?.documentId, fx.documentIds[0]);
    assert.ok(bound?.summary.requiredForSubmission.some((m) => m.includes("Flue performance test")));

    // The office returns it: the link is cleared and the engineer edits the same draft.
    await conn.client.query(
      `update certificate_draft set submitted_document_id = null, submitted_at = null, fields = fields || '{"app_1_fluePerformance":"Yes"}'::jsonb where job_id = $1`,
      [fx.jobId],
    );
    assert.equal(await draftSummaryForOffice(fx.jobId), null, "an edit in progress describes no document");
  });

  test("no draft at all is null", async () => {
    assert.equal(await draftSummaryForOffice(fx.jobId), null);
  });
});
