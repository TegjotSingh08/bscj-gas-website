process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";

import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

/**
 * Access without a tenant, against a real database.
 *
 * What these protect: a missing tenant never means vacant or "come in"; a vacant
 * job invites nobody; key-safe details are sealed at rest and visible only to the
 * office and the engineer currently assigned; an existing job's tenancy and
 * appointment are never rewritten quietly; and key collection is a request until
 * the office confirms it.
 */

const { setDbForTesting } = await import("../../src/lib/db/client");
const { createAgentJob } = await import("../../src/lib/jobs/create-agent-job");
const { declareOccupancy, getJobAccess, updateJobAccess, updateJobAccessForAgency, confirmCollection, recordKeys } = await import(
  "../../src/lib/access/service"
);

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

const q = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  conn.client.query(sql, params).then((r) => r.rows as T[]);

const admin = () => ({ user: { id: fx.adminUserId, email: "admin@fixture.example.invalid", role: "admin" }, scope: {} }) as never;
const engineer = (id: string) => ({ user: { id, email: "eng@fixture.example.invalid", role: "engineer" }, scope: {} }) as never;

let counter = 0;
async function newProperty(opts: { tenant?: { phone?: string; email?: string } | null; organisationId?: string } = {}) {
  counter += 1;
  const org = opts.organisationId ?? fx.organisationId;
  const [p] = await q<{ id: string }>(
    `insert into property (agent_organisation_id, customer_id, house_or_name, street, postcode)
     values ($1, $2, $3, 'Vacant Street', 'WV1 1AA') returning id`,
    [org, fx.landlordId, String(counter)],
  );
  if (opts.tenant) {
    await q(`insert into tenancy (property_id, name, phone, email) values ($1, 'Fixture Tenant', $2, $3)`, [
      p.id,
      opts.tenant.phone ?? null,
      opts.tenant.email ?? null,
    ]);
  }
  return p.id;
}

const SAFE = { occupancy: "vacant", method: "key_safe", safeLocation: "Grey box by the meter", safeCode: "48213" };

async function book(propertyId: string, access?: Record<string, unknown>, organisationId = fx.organisationId) {
  counter += 1;
  return createAgentJob(
    organisationId,
    {
      propertyId,
      productId: "cp12",
      applianceCount: 1,
      requestedAsap: true,
      completeByDate: null,
      notes: null,
      submissionKey: `k-${counter}`,
      access: access as never,
    },
    fx.agentUserId,
  );
}

async function jobRow(jobId: string) {
  const [row] = await q<{ lifecycle_status: string; scheduling_method: string }>(
    `select lifecycle_status, scheduling_method from job where id = $1`,
    [jobId],
  );
  return row;
}

describe("occupied booking is unchanged", () => {
  test("a tenant with a mobile is invited, exactly as before", async () => {
    const property = await newProperty({ tenant: { phone: "07700 900123" } });
    const result = await book(property);
    assert.equal(result.status, "created");
    if (result.status !== "created") return;
    assert.equal((await jobRow(result.jobId)).lifecycle_status, "tenant_outreach");
    assert.equal((await q(`select 1 from outbound_email where job_id = $1 and kind = 'tenant-scheduling-invitation'`, [result.jobId])).length, 1);
    assert.equal((await q(`select 1 from scheduling_token where job_id = $1`, [result.jobId])).length, 1);
    assert.equal((await q(`select 1 from job_access where job_id = $1`, [result.jobId])).length, 0);
  });
});

describe("a missing tenant never means vacant or permission to enter", () => {
  test("no tenant and no access answer: refused, nothing written", async () => {
    const property = await newProperty();
    const result = await book(property);
    assert.equal(result.status, "access_required");
    assert.equal((await q(`select 1 from job where property_id = $1`, [property])).length, 0);
    assert.equal((await q(`select occupancy_status from property where id = $1`, [property]))[0].occupancy_status, "unconfirmed");
  });

  test("keys or a key safe at an unconfirmed or occupied property need the occupier's agreement", async () => {
    const property = await newProperty();
    for (const occupancy of ["unconfirmed", "occupied"]) {
      const result = await book(property, { ...SAFE, occupancy });
      assert.equal(result.status, "invalid", occupancy);
      if (result.status === "invalid") assert.ok(result.errors.occupierEntryConfirmed);
    }
    const ok = await book(property, { ...SAFE, occupancy: "occupied", occupierEntryConfirmed: "yes" });
    assert.equal(ok.status, "created");
  });

  test("declaring a property vacant while a tenant is on file is refused, and ends nothing", async () => {
    const property = await newProperty({ tenant: { phone: "07700 900123" } });
    assert.equal((await book(property, SAFE)).status, "tenant_on_file");
    assert.equal((await q(`select 1 from tenancy where property_id = $1 and ended_on is null`, [property])).length, 1);
    assert.equal((await q(`select 1 from job where property_id = $1`, [property])).length, 0);
  });
});

describe("a vacant job with a key safe", () => {
  async function vacantJob() {
    const property = await newProperty();
    const result = await book(property, SAFE);
    assert.equal(result.status, "created");
    if (result.status !== "created") throw new Error("not created");
    return { property, jobId: result.jobId };
  }

  test("is 'access arranged', invites nobody, and declares the property vacant", async () => {
    const { property, jobId } = await vacantJob();
    const job = await jobRow(jobId);
    assert.equal(job.lifecycle_status, "awaiting_scheduling");
    assert.equal(job.scheduling_method, "admin_selected");
    assert.equal((await q(`select 1 from outbound_email where job_id = $1`, [jobId])).length, 0, "no tenant message of any kind");
    assert.equal((await q(`select 1 from scheduling_token where job_id = $1`, [jobId])).length, 0, "no scheduling link");
    assert.equal((await q(`select occupancy_status from property where id = $1`, [property]))[0].occupancy_status, "vacant");
    assert.equal((await q(`select 1 from job where id = $1 and appointment_start is null and assigned_engineer_id is null`, [jobId])).length, 1);
  });

  test("the code is stored only sealed, and appears in no activity, audit entry or snapshot", async () => {
    const { jobId } = await vacantJob();
    const [row] = await q<{ secret_ciphertext: string }>(`select secret_ciphertext from job_access where job_id = $1`, [jobId]);
    assert.ok(row.secret_ciphertext.startsWith("v1."));
    for (const plain of ["48213", "Grey box"]) {
      assert.ok(!row.secret_ciphertext.includes(plain));
      for (const table of ["activity", "audit_event", "job"]) {
        const dump = JSON.stringify(await q(`select * from ${table}`));
        assert.ok(!dump.includes(plain), `${plain} leaked into ${table}`);
      }
    }
  });

  test("visibility: office and the assigned engineer see the code; the agency never does; another agency sees nothing", async () => {
    const { jobId } = await vacantJob();
    await q(`update job set assigned_engineer_id = $1 where id = $2`, [fx.engineerUserId, jobId]);

    const office = await getJobAccess(jobId, { kind: "office" });
    assert.equal(office?.secret?.code, "48213");
    const assigned = await getJobAccess(jobId, { kind: "engineer", userId: fx.engineerUserId });
    assert.equal(assigned?.secret?.code, "48213");
    const agency = await getJobAccess(jobId, { kind: "agency", organisationId: fx.organisationId });
    assert.equal(agency?.hasSecret, true);
    assert.equal(agency?.secret, null, "the agency is never shown the code back");
    assert.equal(await getJobAccess(jobId, { kind: "agency", organisationId: fx.otherOrganisationId }), null);
    assert.equal(await getJobAccess(jobId, { kind: "engineer", userId: fx.otherEngineerUserId }), null);
  });

  test("reassignment removes the first engineer's access at once; completion removes the secret but not the job", async () => {
    const { jobId } = await vacantJob();
    await q(`update job set assigned_engineer_id = $1, lifecycle_status = 'engineer_assigned' where id = $2`, [fx.engineerUserId, jobId]);
    assert.ok(await getJobAccess(jobId, { kind: "engineer", userId: fx.engineerUserId }));

    await q(`update job set assigned_engineer_id = $1 where id = $2`, [fx.otherEngineerUserId, jobId]);
    assert.equal(await getJobAccess(jobId, { kind: "engineer", userId: fx.engineerUserId }), null, "no longer theirs");
    assert.equal((await getJobAccess(jobId, { kind: "engineer", userId: fx.otherEngineerUserId }))?.secret?.code, "48213");

    await q(`update job set lifecycle_status = 'completed' where id = $1`, [jobId]);
    const closed = await getJobAccess(jobId, { kind: "engineer", userId: fx.otherEngineerUserId });
    assert.ok(closed, "the arrangement is still theirs to see");
    assert.equal(closed?.secret, null, "but the code is not shown once the job is closed");
    assert.equal((await getJobAccess(jobId, { kind: "office" }))?.secret?.code, "48213");
  });

  test("an unreadable secret (deployment secret changed) is reported, never guessed", async () => {
    const { jobId } = await vacantJob();
    const original = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = "a-completely-different-long-secret-value-0000";
    try {
      const view = await getJobAccess(jobId, { kind: "office" });
      assert.equal(view?.secret, null);
      assert.equal(view?.secretUnreadable, true);
    } finally {
      process.env.AUTH_SECRET = original;
    }
  });
});

describe("keys: a request is not a promise, and the order is enforced", () => {
  const WINDOW_FROM = new Date(Date.now() + 3 * 86_400_000).toISOString();
  const WINDOW_TO = new Date(Date.now() + 3 * 86_400_000 + 3 * 3_600_000).toISOString();
  const COLLECT = {
    occupancy: "vacant",
    method: "collect_keys",
    collectionAddress: "Northgate Lettings, 1 High Street",
    contactPhone: "01902 000000",
    keyReference: "K-114",
    returnInstructions: "Back to the front desk",
    collectionWindowStart: WINDOW_FROM,
    collectionWindowEnd: WINDOW_TO,
  };

  async function collectJob(extra: Record<string, unknown> = {}) {
    const property = await newProperty();
    const result = await book(property, { ...COLLECT, ...extra });
    assert.equal(result.status, "created");
    if (result.status !== "created") throw new Error("not created");
    await q(`update job set assigned_engineer_id = $1 where id = $2`, [fx.engineerUserId, result.jobId]);
    return result.jobId;
  }

  test("a requested window stays 'requested' until the office confirms it; the appointment is separate", async () => {
    const jobId = await collectJob();
    const before = await getJobAccess(jobId, { kind: "agency", organisationId: fx.organisationId });
    assert.equal(before?.collectionState, "requested");
    assert.equal((await jobRow(jobId)).lifecycle_status, "awaiting_scheduling");

    const confirmed = await confirmCollection({ session: admin(), jobId, note: "Agreed with the holder" });
    assert.equal(confirmed.status, "ok");
    const after = await getJobAccess(jobId, { kind: "agency", organisationId: fx.organisationId });
    assert.equal(after?.collectionState, "confirmed");
    assert.equal(after?.collectionNote, "Agreed with the holder");
    assert.equal((await jobRow(jobId)).lifecycle_status, "awaiting_scheduling", "confirming a collection is not booking the inspection");
  });

  test("the office can set the window actually agreed, and must give both ends", async () => {
    const jobId = await collectJob();
    const start = new Date(Date.now() + 4 * 86_400_000);
    assert.equal((await confirmCollection({ session: admin(), jobId, windowStart: start, windowEnd: null })).status, "invalid");
    assert.equal((await confirmCollection({ session: admin(), jobId, windowStart: start, windowEnd: new Date(start.getTime() - 1000) })).status, "invalid");
    assert.equal((await confirmCollection({ session: admin(), jobId, windowStart: start, windowEnd: new Date(start.getTime() + 3_600_000) })).status, "ok");
    const view = await getJobAccess(jobId, { kind: "office" });
    assert.equal(view?.collectionWindowStart?.toISOString(), start.toISOString());
  });

  test("keys collected then returned, once each, in that order, by the office or the assigned engineer only", async () => {
    const jobId = await collectJob();
    assert.equal((await recordKeys({ session: admin(), jobId, event: "returned" })).status, "refused", "nothing to return yet");
    assert.equal((await recordKeys({ session: engineer(fx.otherEngineerUserId), jobId, event: "collected" })).status, "not_found", "not their job");
    assert.equal((await recordKeys({ session: engineer(fx.engineerUserId), jobId, event: "collected" })).status, "ok");
    assert.equal((await recordKeys({ session: admin(), jobId, event: "collected" })).status, "refused", "a double tap is not a second event");
    assert.equal((await recordKeys({ session: engineer(fx.engineerUserId), jobId, event: "returned" })).status, "ok");
    assert.equal((await recordKeys({ session: admin(), jobId, event: "returned" })).status, "refused");
    const view = await getJobAccess(jobId, { kind: "office" });
    assert.ok(view?.keysCollectedAt && view.keysReturnedAt);
  });

  test("a job without key collection has no key tracking", async () => {
    const property = await newProperty();
    const result = await book(property, SAFE);
    if (result.status !== "created") throw new Error("not created");
    assert.equal((await recordKeys({ session: admin(), jobId: result.jobId, event: "collected" })).status, "refused");
  });

  test("hours or a window are required, and a window must be in the future", async () => {
    const property = await newProperty();
    const none = await book(property, { ...COLLECT, collectionWindowStart: undefined, collectionWindowEnd: undefined });
    assert.equal(none.status, "invalid");
    const past = await book(property, { ...COLLECT, collectionWindowStart: "2020-01-01T09:00:00Z", collectionWindowEnd: "2020-01-01T10:00:00Z" });
    assert.equal(past.status, "invalid");
    const hours = await book(property, { ...COLLECT, collectionWindowStart: undefined, collectionWindowEnd: undefined, collectionHours: "Mon–Fri 9–5" });
    assert.equal(hours.status, "created");
  });
});

describe("changing access on an existing job is explicit", () => {
  async function tenantJob(status?: string) {
    const property = await newProperty({ tenant: { phone: "07700 900123", email: "t@fixture.example.invalid" } });
    const result = await book(property);
    if (result.status !== "created") throw new Error("not created");
    if (status) await q(`update job set lifecycle_status = $1 where id = $2`, [status, result.jobId]);
    return { property, jobId: result.jobId };
  }

  test("a job waiting on its tenant needs the office to confirm withdrawing the invitation", async () => {
    const { jobId } = await tenantJob();
    const refused = await updateJobAccess({ session: admin(), jobId, access: { ...SAFE, occupancy: "occupied", occupierEntryConfirmed: "yes" } });
    assert.equal(refused.status, "needs_confirmation");
    assert.equal((await jobRow(jobId)).lifecycle_status, "tenant_outreach", "nothing changed");
    assert.equal((await q(`select 1 from job_access where job_id = $1`, [jobId])).length, 0);

    const done = await updateJobAccess({
      session: admin(),
      jobId,
      access: { ...SAFE, occupancy: "occupied", occupierEntryConfirmed: "yes" },
      confirmSkipTenant: true,
    });
    assert.equal(done.status, "ok");
    assert.equal((await jobRow(jobId)).lifecycle_status, "awaiting_scheduling");
    assert.equal((await q(`select state, last_error from outbound_email where job_id = $1 and kind = 'tenant-scheduling-invitation'`, [jobId]))[0].state, "cancelled");
    assert.equal((await q(`select 1 from scheduling_token where job_id = $1 and revoked_at is null`, [jobId])).length, 0, "the tenant's link no longer works");
    assert.equal((await q(`select 1 from tenancy where property_id in (select property_id from job where id = $1) and ended_on is null`, [jobId])).length, 1, "the tenancy is untouched");
  });

  test("a booked appointment is left exactly as it is", async () => {
    const { jobId } = await tenantJob("scheduled");
    const when = new Date(Date.now() + 5 * 86_400_000);
    await q(`update job set appointment_start = $1, appointment_end = $2 where id = $3`, [when, new Date(when.getTime() + 2_700_000), jobId]);
    const result = await updateJobAccess({ session: admin(), jobId, access: { ...SAFE, occupancy: "occupied", occupierEntryConfirmed: "yes" } });
    assert.equal(result.status, "ok");
    const [row] = await q<{ lifecycle_status: string; appointment_start: Date }>(`select lifecycle_status, appointment_start from job where id = $1`, [jobId]);
    assert.equal(row.lifecycle_status, "scheduled");
    assert.equal(row.appointment_start.toISOString(), when.toISOString());
  });

  test("work under way or finished is not changed, and neither is a method while keys are out", async () => {
    const started = await tenantJob("in_progress");
    assert.equal((await updateJobAccess({ session: admin(), jobId: started.jobId, access: SAFE })).status, "refused");

    const property = await newProperty();
    const result = await book(property, {
      occupancy: "vacant",
      method: "collect_keys",
      collectionAddress: "Agency desk, 1 High St",
      contactPhone: "01902 000000",
      returnInstructions: "Back to desk",
      collectionHours: "9-5",
    });
    if (result.status !== "created") throw new Error("not created");
    await q(`update job set assigned_engineer_id = $1 where id = $2`, [fx.engineerUserId, result.jobId]);
    await recordKeys({ session: admin(), jobId: result.jobId, event: "collected" });
    const change = await updateJobAccess({ session: admin(), jobId: result.jobId, access: SAFE });
    assert.equal(change.status, "refused");
    if (change.status === "refused") assert.match(change.reason, /keys are out/i);
  });

  test("only an administrator may change access", async () => {
    const { jobId } = await tenantJob("scheduled");
    await assert.rejects(updateJobAccess({ session: engineer(fx.engineerUserId), jobId, access: SAFE }));
  });
});

describe("occupancy declarations never rewrite history", () => {
  test("vacant with a tenant on file needs the explicit move-out; it ends the tenancy and leaves jobs and appointments alone", async () => {
    const property = await newProperty({ tenant: { phone: "07700 900123" } });
    const booked = await book(property);
    if (booked.status !== "created") throw new Error("not created");
    const when = new Date(Date.now() + 5 * 86_400_000);
    await q(`update job set lifecycle_status = 'scheduled', appointment_start = $1, appointment_end = $2 where id = $3`, [
      when,
      new Date(when.getTime() + 2_700_000),
      booked.jobId,
    ]);

    const refused = await declareOccupancy({ organisationId: fx.organisationId, propertyId: property, status: "vacant", actorUserId: fx.agentUserId });
    assert.equal(refused.status, "tenant_on_file");
    assert.equal((await q(`select 1 from tenancy where property_id = $1 and ended_on is null`, [property])).length, 1);

    const done = await declareOccupancy({ organisationId: fx.organisationId, propertyId: property, status: "vacant", actorUserId: fx.agentUserId, endCurrentTenancy: true });
    assert.equal(done.status, "ok");
    if (done.status === "ok") {
      assert.equal(done.endedTenancy, true);
      assert.equal(done.openJobsWithTenant, 1);
    }
    assert.equal((await q(`select 1 from tenancy where property_id = $1`, [property])).length, 1, "history kept, not deleted");
    assert.equal((await q(`select 1 from tenancy where property_id = $1 and ended_on is not null`, [property])).length, 1);
    const [job] = await q<{ lifecycle_status: string; appointment_start: Date }>(`select lifecycle_status, appointment_start from job where id = $1`, [booked.jobId]);
    assert.equal(job.lifecycle_status, "scheduled");
    assert.equal(job.appointment_start.toISOString(), when.toISOString());
  });

  test("another agency cannot declare occupancy for this property", async () => {
    const property = await newProperty();
    const result = await declareOccupancy({ organisationId: fx.otherOrganisationId, propertyId: property, status: "vacant", actorUserId: fx.otherAgentUserId });
    assert.equal(result.status, "not_found");
    assert.equal((await q(`select occupancy_status from property where id = $1`, [property]))[0].occupancy_status, "unconfirmed");
  });

  test("an agency cannot book access against another agency's property", async () => {
    const property = await newProperty();
    assert.equal((await book(property, SAFE, fx.otherOrganisationId)).status, "not_found");
  });
});

describe("the agency corrects its own access details", () => {
  const agencyEdit = (jobId: string, access: Record<string, unknown>, organisationId = fx.organisationId) =>
    updateJobAccessForAgency({
      organisationId,
      actorUserId: fx.agentUserId,
      actorEmail: "agent@fixture.example.invalid",
      jobId,
      access: access as never,
    });

  async function safeJob() {
    const property = await newProperty();
    const result = await book(property, SAFE);
    assert.equal(result.status, "created");
    if (result.status !== "created") throw new Error("not created");
    await q(`update job set assigned_engineer_id = $1 where id = $2`, [fx.engineerUserId, result.jobId]);
    return result.jobId;
  }

  test("a key safe is corrected without retyping the code: blank keeps the stored location and code", async () => {
    const jobId = await safeJob();
    const result = await agencyEdit(jobId, { occupancy: "vacant", method: "key_safe", safeInstructions: "Alarm panel inside the door", accessHours: "Weekdays 9-4" });
    assert.equal(result.status, "ok");

    const office = await getJobAccess(jobId, { kind: "office" });
    assert.equal(office?.secret?.code, "48213");
    assert.equal(office?.secret?.location, "Grey box by the meter");
    assert.equal(office?.secret?.instructions, "Alarm panel inside the door");
    assert.equal(office?.accessHours, "Weekdays 9-4");
    const agency = await getJobAccess(jobId, { kind: "agency", organisationId: fx.organisationId });
    assert.equal(agency?.secret, null, "the agency is still never shown the code");
    assert.equal((await getJobAccess(jobId, { kind: "engineer", userId: fx.engineerUserId }))?.secret?.code, "48213");
  });

  test("retyping both replaces them; typing only one is refused and changes nothing", async () => {
    const jobId = await safeJob();
    assert.equal((await agencyEdit(jobId, { occupancy: "vacant", method: "key_safe", safeLocation: "Side gate", safeCode: "9999" })).status, "ok");
    assert.equal((await getJobAccess(jobId, { kind: "office" }))?.secret?.code, "9999");

    const half = await agencyEdit(jobId, { occupancy: "vacant", method: "key_safe", safeLocation: "Front wall" });
    assert.equal(half.status, "invalid");
    assert.equal((await getJobAccess(jobId, { kind: "office" }))?.secret?.location, "Side gate");
  });

  test("another agency's job is not found; the job is untouched", async () => {
    const jobId = await safeJob();
    const result = await agencyEdit(jobId, { occupancy: "vacant", method: "arrange_with_person", contactName: "X", contactPhone: "07700900000" }, fx.otherOrganisationId);
    assert.equal(result.status, "not_found");
    assert.equal((await getJobAccess(jobId, { kind: "office" }))?.method, "key_safe");
  });

  test("once the visit has started the agency cannot change access", async () => {
    const jobId = await safeJob();
    await q(`update job set lifecycle_status = 'in_progress' where id = $1`, [jobId]);
    const result = await agencyEdit(jobId, { occupancy: "vacant", method: "key_safe", accessHours: "Anytime" });
    assert.equal(result.status, "refused");
  });

  test("an unreadable stored secret cannot be carried forward: the agency is asked to enter it again", async () => {
    const jobId = await safeJob();
    const original = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = "a-completely-different-long-secret-value-0000";
    try {
      const result = await agencyEdit(jobId, { occupancy: "vacant", method: "key_safe" });
      assert.equal(result.status, "invalid");
    } finally {
      process.env.AUTH_SECRET = original;
    }
    assert.equal((await getJobAccess(jobId, { kind: "office" }))?.secret?.code, "48213", "nothing was overwritten");
  });

  test("changing where or when keys are collected drops a confirmation; changing only the return note keeps it", async () => {
    const from = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const to = new Date(Date.now() + 3 * 86_400_000 + 3 * 3_600_000).toISOString();
    const base = {
      occupancy: "vacant",
      method: "collect_keys",
      collectionAddress: "Northgate Lettings, 1 High Street",
      contactPhone: "01902 000000",
      returnInstructions: "Back to the front desk",
      collectionWindowStart: from,
      collectionWindowEnd: to,
    };
    const property = await newProperty();
    const created = await book(property, base);
    assert.equal(created.status, "created");
    if (created.status !== "created") return;
    assert.equal((await confirmCollection({ session: admin(), jobId: created.jobId, note: "Agreed" })).status, "ok");
    assert.equal((await getJobAccess(created.jobId, { kind: "office" }))?.collectionState, "confirmed");

    assert.equal((await agencyEdit(created.jobId, { ...base, returnInstructions: "Post through the letterbox" })).status, "ok");
    assert.equal((await getJobAccess(created.jobId, { kind: "office" }))?.collectionState, "confirmed", "a return note is not the collection");

    assert.equal((await agencyEdit(created.jobId, { ...base, collectionAddress: "A different office, 9 Low Road" })).status, "ok");
    const after = await getJobAccess(created.jobId, { kind: "office" });
    assert.equal(after?.collectionState, "requested");
    assert.equal(after?.collectionConfirmedAt, null);
  });
});

describe("with no usable secret configured, nothing is stored in clear and nothing is lost", () => {
  test("a key-safe booking is refused outright and writes no job", async () => {
    const auth = process.env.AUTH_SECRET;
    const key = process.env.ACCESS_SECRET_KEY;
    delete process.env.AUTH_SECRET;
    delete process.env.ACCESS_SECRET_KEY;
    try {
      const property = await newProperty();
      const before = await q<{ n: string }>(`select count(*)::text as n from job`);
      const result = await book(property, SAFE);
      assert.equal(result.status, "secrets_unavailable");
      assert.deepEqual(await q<{ n: string }>(`select count(*)::text as n from job`), before);
      assert.deepEqual(await q(`select 1 from job_access`), []);
    } finally {
      process.env.AUTH_SECRET = auth;
      if (key !== undefined) process.env.ACCESS_SECRET_KEY = key;
    }
  });

  test("other methods still work without it, and a short secret counts as missing", async () => {
    const auth = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = "short";
    try {
      const property = await newProperty();
      assert.equal((await book(property, SAFE)).status, "secrets_unavailable");
      const person = await book(await newProperty(), { occupancy: "vacant", method: "arrange_with_person", contactName: "Sam", contactPhone: "07700900123" });
      assert.equal(person.status, "created");
    } finally {
      process.env.AUTH_SECRET = auth;
    }
  });

  test("an update that cannot be sealed is refused and the stored arrangement is unchanged", async () => {
    const property = await newProperty();
    const created = await book(property, SAFE);
    assert.equal(created.status, "created");
    if (created.status !== "created") return;
    const before = (await q<{ secret_ciphertext: string }>(`select secret_ciphertext from job_access where job_id = $1`, [created.jobId]))[0].secret_ciphertext;
    const auth = process.env.AUTH_SECRET;
    delete process.env.AUTH_SECRET;
    try {
      const result = await updateJobAccess({ session: admin(), jobId: created.jobId, access: { ...SAFE, safeCode: "11111" } as never });
      assert.notEqual(result.status, "ok");
    } finally {
      process.env.AUTH_SECRET = auth;
    }
    const after = (await q<{ secret_ciphertext: string }>(`select secret_ciphertext from job_access where job_id = $1`, [created.jobId]))[0].secret_ciphertext;
    assert.equal(after, before);
  });
});
