process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";

import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";
import { setDbForTesting } from "../../src/lib/db/client";
import { scopeFor } from "../../src/lib/auth/scope";
import { getJobAccess } from "../../src/lib/access/service";
import { getAssignedJob, getJobForPrefill, listDayJobs, listUpcomingJobs, nextAssignedJob } from "../../src/lib/jobs/engineer-queries";
import { engineerRemedials } from "../../src/lib/jobs/remedial-actions";

/**
 * Everything an engineer's login can read about a job, written out as a list.
 *
 * The engineer may work for a separate business, so what they are given is a
 * decision about other people's information. A new column here should fail this
 * test and be agreed, not arrive unnoticed. See docs/ENGINEER_ACCESS_REVIEW.md.
 */
let conn: Connection;
let fx: Fixture;
before(async () => { await start(); conn = await connect(); setDbForTesting(conn.db as never); });
after(async () => { setDbForTesting(null); await stop(); });
beforeEach(async () => {
  await reset(conn);
  fx = await seed(conn);
  await q(`insert into tenancy (id, property_id, name, email, phone) values ('00000000-0000-4000-8000-00000000abcd', $1, 'Tina Tenant', 'tina@fixture.example.invalid', '+447700900222') on conflict do nothing`, [fx.propertyId]);
  await q(`update job set assigned_engineer_id = $1, tenancy_id = '00000000-0000-4000-8000-00000000abcd', lifecycle_status = 'engineer_assigned', appointment_start = now() + interval '2 days', appointment_end = now() + interval '2 days 45 minutes' where id = $2`, [fx.engineerUserId, fx.jobId]);
  await q(`update property set access_notes = 'Side gate' where id = $1`, [fx.propertyId]);
});
const q = (sql: string, params: unknown[] = []) => conn.client.query(sql, params).then((r) => r.rows);
const mine = () => scopeFor({ id: fx.engineerUserId, role: "engineer", agentOrganisationId: null });
const stranger = () => scopeFor({ id: fx.adminUserId, role: "engineer", agentOrganisationId: null });

const JOB = ["accessNotes", "appointmentEnd", "appointmentStart", "completedAt", "customerName", "customerPhone", "durationMinutes", "houseOrName", "id", "lifecycleStatus", "postcode", "productId", "reference", "street", "tenantEndedOn", "tenantName", "tenantPhone", "town", "workStartedAt"];

test("the job screens carry these fields and no others: no price, invoice or email address", async () => {
  const job = await getAssignedJob(mine(), fx.jobId);
  assert.deepEqual(Object.keys(job!).sort(), [...JOB, "assignedEngineerId", "completionNotes"].sort());
  const [coming] = await listUpcomingJobs(mine(), new Date());
  assert.deepEqual(Object.keys(coming).sort(), JOB);
  const prefill = await getJobForPrefill(mine(), fx.jobId);
  assert.deepEqual(Object.keys(prefill!).sort(), ["assignedEngineerId", "customerCompany", "customerName", "customerPhone", "engineerName", "houseOrName", "organisationName", "organisationPostcode", "postcode", "reference", "street", "tenantEndedOn", "tenantName", "tenantPhone", "town"]);
  const further = await engineerRemedials(mine(), fx.jobId);
  assert.ok(!/[Pp]ence|£|@/.test(JSON.stringify({ job, coming, prefill, further })));
});

test("a job that is not theirs is not found, by any of them", async () => {
  const start = new Date(0);
  assert.equal(await getAssignedJob(stranger(), fx.jobId), null);
  assert.equal(await getJobForPrefill(stranger(), fx.jobId), null);
  assert.equal(await engineerRemedials(stranger(), fx.jobId), null);
  assert.equal(await nextAssignedJob(stranger(), start), null);
  assert.deepEqual(await listUpcomingJobs(stranger(), start), []);
  assert.equal(await getJobAccess(fx.jobId, { kind: "engineer", userId: fx.adminUserId }), null);
});

/* What happens today, not what has been agreed: how long this should last is the owner's decision. */
test("a finished job stays readable, contact details and access note included, however old", async () => {
  await q(`update job set lifecycle_status = 'completed', completed_at = now() - interval '3 years', appointment_start = '2024-01-10T10:00:00Z', appointment_end = '2024-01-10T10:45:00Z' where id = $1`, [fx.jobId]);
  const job = await getAssignedJob(mine(), fx.jobId);
  assert.deepEqual([job?.tenantPhone, job?.accessNotes], ["+447700900222", "Side gate"]);
  assert.equal((await listDayJobs(mine(), "2024-01-10")).length, 1);
});
