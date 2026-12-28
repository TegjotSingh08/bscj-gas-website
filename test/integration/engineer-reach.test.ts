process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";

import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";
import { setDbForTesting } from "../../src/lib/db/client";
import { scopeFor } from "../../src/lib/auth/scope";
import { getJobAccess, listKeysHeld, recordKeys } from "../../src/lib/access/service";
import { includesGasSafetyRecord, PRODUCT_IDS } from "../../src/lib/booking/products";
import { engineerSight } from "../../src/lib/jobs/engineer-visibility";
import { parseJobFilters } from "../../src/lib/jobs/filters";
import { listJobs } from "../../src/lib/jobs/queries";
import { getAssignedJob, getJobForPrefill, listDayJobs, listUpcomingJobs, nextAssignedJob } from "../../src/lib/jobs/engineer-queries";
import { listJobCertificates } from "../../src/lib/documents/certificates";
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

const JOB = ["accessNotes", "appointmentEnd", "appointmentStart", "assignedEngineerId", "assignedTo", "completedAt", "customerName", "customerPhone", "detailsClosed", "durationMinutes", "houseOrName", "id", "lifecycleStatus", "postcode", "productId", "reference", "street", "tenantEndedOn", "tenantName", "tenantPhone", "town", "workStartedAt"];

test("the job screens carry these fields and no others: no price, invoice or email address", async () => {
  const job = await getAssignedJob(mine(), fx.jobId);
  assert.deepEqual(Object.keys(job!).sort(), [...JOB, "completionNotes"].sort());
  const [coming] = await listUpcomingJobs(mine(), new Date());
  assert.deepEqual(Object.keys(coming).sort(), JOB);
  const prefill = await getJobForPrefill(mine(), fx.jobId);
  assert.deepEqual(Object.keys(prefill!).sort(), ["appointmentStart", "assignedEngineerId", "customerAddressLines", "customerCompany", "customerName", "customerPhone", "customerPostcode", "engineerName", "houseOrName", "organisationName", "organisationPostcode", "postcode", "productId", "reference", "street", "tenantEndedOn", "tenantName", "tenantPhone", "town", "workStartedAt"]);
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

/* Decided by what is left to do. No number of days is chosen here: that is the owner's decision. */
const seen = async () => {
  const j = (await getAssignedJob(mine(), fx.jobId))!;
  const p = (await getJobForPrefill(mine(), fx.jobId))!;
  return { note: j.accessNotes, tenant: [j.tenantName, j.tenantPhone, p.tenantName, p.tenantPhone], customer: [j.customerName, j.customerPhone, p.customerName, p.customerPhone].map(Boolean), closed: j.detailsClosed };
};
const TINA = ["Tina Tenant", "+447700900222", "Tina Tenant", "+447700900222"];
const NOBODY = { note: null, tenant: [null, null, null, null], customer: [false, false, false, false], closed: true };
const finish = (status = "completed") => q(`update job set lifecycle_status = $2, completed_at = now(), appointment_start = '2024-01-10T10:00:00Z', appointment_end = '2024-01-10T10:45:00Z' where id = $1`, [fx.jobId, status]);
const document = async (uploaded: string, returned: string | null = null) =>
  (await q(`insert into document (job_id, kind, filename, blob_key, content_type, size_bytes, uploaded_at, returned_at, return_reason, returned_by) values ($1, 'certificate', 'r.pdf', gen_random_uuid()::text, 'application/pdf', 10, $2::timestamptz, $3::timestamptz, case when $3::timestamptz is null then null else 'A reading is missing' end, case when $3::timestamptz is null then null else $4::uuid end) returning id`, [fx.jobId, uploaded, returned, fx.adminUserId]))[0].id as string;
const release = (documentId: string, number = "FIX-1") =>
  q(`insert into certificate (job_id, property_id, certificate_number, inspection_date, next_due_date, document_id) values ($1, $2, $3, '2024-01-10', '2025-01-09', $4)`, [fx.jobId, fx.propertyId, number, documentId]);

test("while the visit is open the engineer has all of it", async () => {
  for (const status of ["scheduled", "engineer_assigned", "in_progress", "remedial_required"]) {
    await q(`update job set lifecycle_status = $2 where id = $1`, [fx.jobId, status]);
    assert.deepEqual(await seen(), { note: "Side gate", tenant: TINA, customer: [true, true, true, true], closed: false }, status);
  }
});

test("a finished visit closes the access note; names and numbers stay until its record is released", async () => {
  await finish();
  assert.deepEqual(await seen(), { note: null, tenant: TINA, customer: [true, true, true, true], closed: false }, "the record is still owed");
  const sent = await document("2024-01-10T12:00:00Z");
  assert.equal((await seen()).closed, false, "with the office, not yet released");
  await release(sent);
  assert.deepEqual(await seen(), NOBODY);
  assert.equal((await listDayJobs(mine(), "2024-01-10"))[0].tenantPhone, null, "nor on the day's list");
});

const sight = async () => (await engineerSight(fx.jobId))!;
const form = async () => { const p = (await getJobForPrefill(mine(), fx.jobId))!; return { tenant: p.tenantName, tenantPhone: p.tenantPhone, customer: Boolean(p.customerName), customerPhone: p.customerPhone }; };

test("every kind of job, finished: only one that includes a gas safety record stays open for it", async () => {
  for (const product of PRODUCT_IDS) {
    await q(`update job set product_id = $2 where id = $1`, [fx.jobId, product]);
    for (const status of ["engineer_assigned", "in_progress", "remedial_required"]) {
      await finish(status);
      assert.deepEqual([(await seen()).tenant, (await sight()).contacts], [TINA, "visit_open"], `${product} ${status}`);
    }
    await finish();
    const recorded = includesGasSafetyRecord(product);
    assert.equal((await seen()).closed, !recorded, product);
    assert.equal((await sight()).contacts, recorded ? "record_unreleased" : "closed", product);
    await finish("cancelled");
    assert.deepEqual(await seen(), NOBODY, product);
  }
  assert.deepEqual(PRODUCT_IDS.filter((id) => !includesGasSafetyRecord(id)), ["boiler-service"], "a new kind of job: decide whether it has a record");
});

test("a record sent back after a release gives back the names it prints, on its form, and nothing else", async () => {
  await q(`insert into job_access (job_id, occupancy, method, contact_name, contact_phone, notes, access_hours) values ($1, 'vacant', 'arrange_with_person', 'Kit Keyholder', '+447700900333', 'Alarm by the stairs', 'Mornings')`, [fx.jobId]);
  await finish();
  await q(`update document set uploaded_at = '2024-01-09T12:00:00Z'`); // the fixture's own are dated now
  await release(await document("2024-01-10T12:00:00Z"));
  assert.deepEqual(await seen(), NOBODY);
  assert.deepEqual(await sight(), { contacts: "closed", correctionOpen: false, keysOut: false });

  await document("2024-01-11T12:00:00Z", "2024-01-12T12:00:00Z");
  assert.deepEqual(await form(), { tenant: "Tina Tenant", tenantPhone: null, customer: true, customerPhone: null });
  const job = (await getAssignedJob(mine(), fx.jobId))!;
  assert.deepEqual([job.tenantName, job.tenantPhone, job.customerName, job.customerPhone, job.accessNotes, job.detailsClosed], [null, null, null, null, null, true]);
  const access = (await getJobAccess(fx.jobId, { kind: "engineer", userId: fx.engineerUserId }))!;
  assert.deepEqual([access.contactName, access.contactPhone, access.notes, access.accessHours], [null, null, null, null]);
  assert.equal((await sight()).correctionOpen, true);

  // Only for whoever has the job now.
  await q(`update job set assigned_engineer_id = $2 where id = $1`, [fx.jobId, fx.adminUserId]);
  assert.equal(await getJobForPrefill(mine(), fx.jobId), null);
  assert.equal((await getJobForPrefill(stranger(), fx.jobId))!.tenantName, "Tina Tenant");
  await q(`update job set assigned_engineer_id = $2 where id = $1`, [fx.jobId, fx.engineerUserId]);

  await document("2024-01-13T12:00:00Z");
  assert.deepEqual(await seen(), NOBODY, "answered");
  assert.equal((await sight()).correctionOpen, false);
});

test("a finished job whose record is never released is listed for the office, however old, and is not called closed", async () => {
  const listed = async () => (await listJobs({ kind: "all" } as never, parseJobFilters({ view: "record_unreleased" })))!.rows.map((r) => r.id).includes(fx.jobId);
  assert.equal(await listed(), false, "not finished yet");
  await finish(); // the visit was in January 2024
  await q(`update document set uploaded_at = '2024-01-09T12:00:00Z'`);
  assert.equal(await listed(), true, "not sent in");
  await document("2024-01-10T12:00:00Z", "2024-01-11T12:00:00Z");
  assert.equal(await listed(), true, "sent back");
  const answered = await document("2024-01-12T12:00:00Z");
  assert.equal(await listed(), true, "waiting for the office");
  assert.equal((await sight()).contacts, "record_unreleased");
  assert.equal((await seen()).closed, false);
  await release(answered);
  assert.equal(await listed(), false);
  await q(`delete from certificate where job_id = $1`, [fx.jobId]);
  await q(`update job set product_id = 'boiler-service' where id = $1`, [fx.jobId]);
  assert.equal(await listed(), false, "a boiler service alone never has one");
});

test("whoever collected the keys can see where they go back until they are back, though the job is cancelled or somebody else's", async () => {
  await q(`insert into job_access (job_id, occupancy, method, contact_name, contact_phone, collection_address, key_reference, return_instructions, notes, collection_state) values ($1, 'vacant', 'collect_keys', 'Kit Keyholder', '+447700900333', '1 Lettings Row', 'K7', 'Through the door', 'Alarm by the stairs', 'confirmed')`, [fx.jobId]);
  const engineer = { user: { id: fx.engineerUserId, role: "engineer", email: "e@fixture.example.invalid", name: "E" }, scope: mine() } as never;
  const somebody = { user: { id: fx.adminUserId, role: "engineer", email: "s@fixture.example.invalid", name: "S" }, scope: stranger() } as never;
  assert.deepEqual(await listKeysHeld(fx.engineerUserId), []);
  assert.equal((await recordKeys({ session: engineer, jobId: fx.jobId, event: "collected" })).status, "ok");

  for (const change of [`lifecycle_status = 'cancelled', assigned_engineer_id = null, appointment_start = null, appointment_end = null`, `lifecycle_status = 'engineer_assigned', assigned_engineer_id = '${fx.adminUserId}'`]) {
    await q(`update job set ${change} where id = $1`, [fx.jobId]);
    assert.equal(await getAssignedJob(mine(), fx.jobId), null, "the job itself is no longer theirs");
    const [set] = (await listKeysHeld(fx.engineerUserId))!;
    assert.deepEqual(Object.keys(set).sort(), ["collectionAddress", "collectionHours", "contactName", "contactPhone", "jobId", "keyReference", "property", "reference", "returnInstructions"]);
    assert.deepEqual([set.collectionAddress, set.keyReference, set.returnInstructions], ["1 Lettings Row", "K7", "Through the door"]);
    assert.ok(!/Alarm|Tina/.test(JSON.stringify(set)));
    assert.deepEqual(await listKeysHeld(fx.adminUserId), [], "nor does it show to anybody else");
    assert.equal((await sight()).keysOut, true);
  }
  await q(`update job set lifecycle_status = 'cancelled', assigned_engineer_id = null where id = $1`, [fx.jobId]);
  assert.equal((await recordKeys({ session: somebody, jobId: fx.jobId, event: "returned" })).status, "not_found");
  assert.equal((await recordKeys({ session: engineer, jobId: fx.jobId, event: "returned" })).status, "ok");
  assert.deepEqual(await listKeysHeld(fx.engineerUserId), []);
  assert.equal((await sight()).keysOut, false);
});

test("a tenant who has moved out is not offered to ring, on either screen", async () => {
  await q(`update tenancy set ended_on = '2026-12-01' where id = '00000000-0000-4000-8000-00000000abcd'`);
  assert.equal((await getAssignedJob(mine(), fx.jobId))!.tenantPhone, null);
  assert.equal((await listUpcomingJobs(mine(), new Date()))[0].tenantPhone, null);
});

test("closing hides, and deletes nothing: job, address, record, contacts and history are as they were", async () => {
  await finish();
  await release(await document("2024-01-10T12:00:00Z"));
  const everything = () => Promise.all(["job", "tenancy", "customer", "property", "document", "certificate", "audit_event", "activity"].map((table) => q(`select md5(coalesce(string_agg(t::text, '|' order by t::text), '')) as sum, count(*)::int as n from ${table} t`)));
  const before = await everything();
  const job = (await getAssignedJob(mine(), fx.jobId))!;
  assert.ok(job.reference && job.postcode && job.street, "the job is still theirs to look up");
  assert.equal((await listDayJobs(mine(), "2024-01-10")).length, 1);
  assert.deepEqual([(await listJobCertificates(fx.jobId)).length, (await getJobAccess(fx.jobId, { kind: "office" })) === null], [1, true]);
  await seen();
  assert.deepEqual(await everything(), before);
});

test("key details last until the keys are back, then only the method is left", async () => {
  await q(`insert into job_access (job_id, occupancy, method, contact_name, contact_phone, collection_address, return_instructions, notes, access_hours, collection_state, keys_collected_at) values ($1, 'vacant', 'collect_keys', 'Kit Keyholder', '+447700900333', '1 Lettings Row', 'Through the door', 'Alarm by the stairs', 'Mornings', 'confirmed', now())`, [fx.jobId]);
  const view = async () => (await getJobAccess(fx.jobId, { kind: "engineer", userId: fx.engineerUserId }))!;
  const facts = async () => { const a = await view(); return [a.contactPhone, a.collectionAddress, a.returnInstructions, a.notes, a.accessHours, a.detailsClosed]; };
  assert.deepEqual(await facts(), ["+447700900333", "1 Lettings Row", "Through the door", "Alarm by the stairs", "Mornings", false]);
  await finish();
  assert.deepEqual(await facts(), ["+447700900333", "1 Lettings Row", "Through the door", null, null, false], "the keys are still out");
  await q(`update job_access set keys_returned_at = now()`);
  assert.deepEqual(await facts(), [null, null, null, null, null, true]);
  assert.equal((await view()).method, "collect_keys");
  assert.equal((await getJobAccess(fx.jobId, { kind: "office" }))!.notes, "Alarm by the stairs", "the office still has it");
});
