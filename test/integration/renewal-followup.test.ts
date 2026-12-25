process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";

import { test, describe, before, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

/**
 * Following up an agency's renewals and requesting work because it asked.
 *
 * Only the session is faked; the queue, the action and the shared batch service are real.
 */

let role: "admin" | "agent_owner" | "engineer" = "admin";
let userId = "";
const { assertCan } = await import("../../src/lib/auth/roles");
mock.module("@/lib/auth/session", {
  namedExports: {
    requireAdminOrThrow: async () => {
      if (role !== "admin") throw new Error("Not found");
      return { user: { id: userId, email: "admin@fixture.example.invalid", role }, scope: { kind: "all" } };
    },
    requireAgent: async () => { throw new Error("not used here"); },
    requireCapability: (session: { user: { role: never } }, capability: never) => assertCan(session.user.role, capability),
  },
});

const { setDbForTesting } = await import("../../src/lib/db/client");
const { followUpQueue, activeAgency } = await import("../../src/lib/renewal-followup/queue");
const { loadBatchRows, submitBatch } = await import("../../src/lib/jobs/batch-service");
const { encodeRow, reviewSignature } = await import("../../src/lib/jobs/batch-request");
const { requestForAgencyAction } = await import("../../src/app/admin/due/follow-up/request/actions");

let conn: Connection;
let second: Connection;
let fx: Fixture;
const pressing = new AsyncLocalStorage<Connection>();
const byPress = new Proxy({}, {
  get(_target, name) {
    const db = (pressing.getStore() ?? conn).db as object;
    const value = Reflect.get(db, name);
    return typeof value === "function" ? value.bind(db) : value;
  },
});
before(async () => { await start(); conn = await connect(); second = await connect(); });
after(async () => { setDbForTesting(null); await stop(); });
beforeEach(async () => {
  await reset(conn);
  fx = await seed(conn);
  setDbForTesting(conn.db as never);
  role = "admin";
  userId = fx.adminUserId;
  // The seeded property has a job of its own, which is not what these are about.
  await q("update property set is_active = false where id = $1", [fx.propertyId]);
});

const q = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => conn.client.query(sql, params).then((r) => r.rows as T[]);
const jobsFor = (property: string) => q<{ id: string }>("select id from job where property_id = $1", [property]);

const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
const inDays = (days: number) => new Date(Date.parse(`${TODAY}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const RANGE = { from: TODAY, to: inDays(60) };

let n = 200;
async function property(options: { due?: string | null; tenant?: { email: string | null; phone: string | null } | null; occupancy?: string; org?: string } = {}) {
  n += 1;
  const org = options.org ?? fx.organisationId;
  const [row] = await q<{ id: string }>(
    `insert into property (customer_id, agent_organisation_id, house_or_name, street, town, postcode, occupancy_status)
     select customer_id, $2, $3, 'Follow Street', 'Wolverhampton', 'WV1 1AA', coalesce($4, occupancy_status) from property where id = $1 returning id`,
    [fx.propertyId, org, String(n), options.occupancy ?? null],
  );
  const tenant = options.tenant === undefined ? { email: `tenant${n}@fixture.example.invalid`, phone: "+447700900111" } : options.tenant;
  if (tenant) await q("insert into tenancy (property_id, name, email, phone) values ($1, 'Test Tenant', $2, $3)", [row!.id, tenant.email, tenant.phone]);
  if (options.due) await cycle(row!.id, options.due);
  return row!.id;
}
const cycle = (id: string, due: string, status = "active") =>
  q("insert into compliance_cycle (property_id, agent_organisation_id, product_id, due_date, due_date_source, status) values ($1, $2, 'cp12', $3, 'manual', $4)", [id, fx.organisationId, due, status]);

async function formFor(ids: string[], over: Record<string, string> = {}, batchKey: string = randomUUID()) {
  const rows = (await loadBatchRows(fx.organisationId, ids))!;
  const form = new FormData();
  const fields: Record<string, string> = { organisationId: fx.organisationId, batchKey, productId: "cp12", timing: "asap", askedBy: "Sam at the desk", askedOn: TODAY, ...over };
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  for (const id of ids) form.append("row", encodeRow({ propertyId: id, applianceCount: 1, seenPence: 4500 }));
  for (const row of rows) form.append("seen", `${row.propertyId}|${reviewSignature(row)}`);
  return form;
}
const send = (form: FormData) => requestForAgencyAction({ phase: "review" }, form);

describe("the queue", () => {
  test("sorts dates, says what is missing, shows work in hand, and its counts match its rows", async () => {
    const overdue = await property({ due: inDays(-3) });
    const soon = await property({ due: inDays(20), tenant: null });
    const later = await property({ due: inDays(200) });
    const undated = await property({ tenant: { email: null, phone: "+447700900222" } });
    const vacant = await property({ due: inDays(5), occupancy: "vacant" });
    // Left out: switched off, a cycle already replaced, and another agency's.
    const off = await property({ due: inDays(-9) });
    await q("update property set is_active = false where id = $1", [off]);
    await cycle(later, inDays(-400), "superseded");
    const [other] = await q<{ id: string }>("insert into agent_organisation (name, email) values ('Other Lettings', 'other@fixture.example.invalid') returning id");
    const theirs = await property({ org: other!.id });

    const queue = (await followUpQueue({ organisationId: fx.organisationId, range: RANGE, today: TODAY }))!;
    assert.deepEqual(queue.rows.map((row) => row.propertyId), [overdue, vacant, soon, undated]);
    assert.deepEqual(queue.rows.map((row) => row.bucket), ["overdue", "in_range", "in_range", "unknown"]);
    assert.deepEqual([queue.summary.overdue, queue.summary.inRange, queue.summary.unknown], [1, 2, 1]);
    assert.ok(!queue.rows.some((row) => row.propertyId === theirs));
    assert.equal(queue.rows[0]!.missing, null);
    assert.match(queue.rows[1]!.missing!, /vacant/);
    assert.match(queue.rows[2]!.missing!, /No tenant/);
    assert.equal(queue.rows[3]!.missing, null);
    assert.match(queue.rows[3]!.note!, /rings them/);

    const made = await send(await formFor([overdue]));
    assert.equal(made.phase, "done");
    const again = (await followUpQueue({ organisationId: fx.organisationId, range: RANGE, today: TODAY }))!;
    assert.equal(again.rows[0]!.jobs.length, 1);
  });

  test("a queue that could not be read is not an empty one, and a switched-off agency is not offered", async () => {
    setDbForTesting({ select: () => { throw new Error("down"); } } as never);
    assert.equal(await followUpQueue({ organisationId: fx.organisationId, range: RANGE, today: TODAY }), null);
    setDbForTesting(conn.db as never);
    await q("update agent_organisation set is_active = false where id = $1", [fx.organisationId]);
    assert.equal(await activeAgency(fx.organisationId), null);
    assert.equal(await activeAgency("nonsense"), null);
  });
});

describe("requesting because the agency asked", () => {
  test("makes one ordinary job, records who asked, and queues the tenant's link that the page announced", async () => {
    const id = await property({ due: inDays(-1) });
    const state = await send(await formFor([id]));
    assert.equal(state.phase, "done");
    assert.equal(state.outcomes![0]!.result, "booked");
    const [job] = await q<Record<string, unknown>>("select * from job where property_id = $1", [id]);
    assert.equal(job!.agent_organisation_id, fx.organisationId);
    assert.equal(job!.price_total_pence, 4500);
    assert.equal(job!.created_by, fx.adminUserId);
    assert.equal(job!.appointment_start, null);
    const [activity] = await q<{ detail: Record<string, unknown> }>("select detail from activity where job_id = $1 and kind = 'job.created'", [job!.id]);
    assert.equal(activity!.detail.askedBy, "Sam at the desk");
    assert.equal(activity!.detail.raisedBy, "office");
    const [audit] = await q<{ detail: Record<string, unknown> }>("select detail from audit_event where kind = 'job.requested_for_agency'");
    assert.deepEqual(audit!.detail.references, [job!.reference]);
    assert.deepEqual((await q("select kind, recipient, state from outbound_email where job_id = $1", [job!.id])), [{ kind: "tenant-scheduling-invitation", recipient: "tenant", state: "pending" }]);
  });

  test("nothing without somebody's name, a sensible day, an active agency or the right role", async () => {
    const id = await property({ due: inDays(-1) });
    assert.match((await send(await formFor([id], { askedBy: " " }))).askedError!, /name/);
    assert.match((await send(await formFor([id], { askedOn: inDays(1) }))).askedError!, /future/);
    assert.match((await send(await formFor([id], { organisationId: randomUUID() }))).message!, /not found/);
    for (const other of ["agent_owner", "engineer"] as const) {
      role = other;
      await assert.rejects(send(await formFor([id])));
    }
    role = "admin";
    await q("update agent_organisation set is_active = false where id = $1", [fx.organisationId]);
    assert.match((await send(await formFor([id]))).message!, /switched off/);
    assert.equal((await jobsFor(id)).length, 0);
  });

  test("a property of another agency is not found, whichever agency the form names", async () => {
    const [other] = await q<{ id: string }>("insert into agent_organisation (name, email) values ('Other Lettings', 'other@fixture.example.invalid') returning id");
    const theirs = await property({ org: other!.id });
    const state = await send(await formFor([theirs]));
    assert.deepEqual([state.outcomes![0]!.result, state.outcomes![0]!.address], ["not_booked", null]);
    assert.equal((await jobsFor(theirs)).length, 0);
  });

  test("a date that moved, a property switched off or a tenant removed since the page was drawn stops that one only", async () => {
    const [moved, off, noTenant, fine] = [await property({ due: inDays(-1) }), await property({ due: inDays(-1) }), await property({ due: inDays(-1) }), await property({ due: inDays(-1) })];
    const form = await formFor([moved, off, noTenant, fine]);
    await q("update compliance_cycle set status = 'superseded' where property_id = $1", [moved]);
    await cycle(moved, inDays(364));
    await q("update property set is_active = false where id = $1", [off]);
    await q("update tenancy set ended_on = $2 where property_id = $1", [noTenant, TODAY]);
    const state = await send(form);
    assert.deepEqual(state.outcomes!.map((o) => o.result), ["not_booked", "not_booked", "not_booked", "booked"]);
    assert.match(state.outcomes![0]!.note!, /dates changed/);
    assert.match(state.outcomes![2]!.note!, /Ask the agency/);
    for (const id of [moved, off, noTenant]) assert.equal((await jobsFor(id)).length, 0);
  });

  test("nobody is written to at an address the office was not shown", async () => {
    const [gained, moved, other] = [await property({ due: inDays(-1), tenant: { email: null, phone: "+447700900111" } }), await property({ due: inDays(-1) }), await property({ due: inDays(-1) })];
    const form = await formFor([gained, moved, other]);
    await q("update tenancy set email = 'new@fixture.example.invalid' where property_id in ($1, $2)", [gained, moved]);
    await q("update tenancy set name = 'Somebody Else' where property_id = $1", [other]);
    const state = await send(form);
    for (const outcome of state.outcomes!) {
      assert.equal(outcome.result, "not_booked");
      assert.match(outcome.note!, /contact details changed.*nobody was contacted/);
    }
    assert.equal((await q("select 1 from outbound_email where kind = 'tenant-scheduling-invitation' and created_at > now() - interval '1 minute' and job_id in (select id from job where property_id = any($1))", [[gained, moved, other]])).length, 0);
    // Looked at again, it goes.
    assert.deepEqual((await send(await formFor([gained, moved, other]))).outcomes!.map((o) => o.result), ["booked", "booked", "booked"]);
  });

  test("who asked is not read as anybody agreeing to pay for later work", async () => {
    const id = await property({ due: inDays(-1) });
    await send(await formFor([id]));
    assert.equal((await q("select 1 from activity where kind = 'remedial.payer_agreed'")).length, 0);
  });

  test("pressing twice makes one job", async () => {
    const id = await property({ due: inDays(-1) });
    const form = await formFor([id]);
    await send(form);
    const again = await send(form);
    assert.equal(again.outcomes![0]!.result, "already");
    assert.equal((await jobsFor(id)).length, 1);
  });

  test("the office and the agency asking at the same moment, on different pages, make one job between them", async () => {
    setDbForTesting(byPress as never);
    for (let round = 0; round < 6; round += 1) {
      const id = await property({ due: inDays(-1) });
      const form = await formFor([id]);
      const row = { propertyId: id, applianceCount: 1, seenPence: 4500 };
      const [office, agency] = await Promise.all([
        pressing.run(conn, () => send(form)),
        pressing.run(second, () => submitBatch(fx.organisationId, fx.agentUserId, { batchKey: randomUUID(), productId: "cp12-boiler-service", requestedAsap: true, completeByDate: null, rows: [{ ...row, seenPence: 9000 }] })),
      ]);
      assert.equal((await jobsFor(id)).length, 1, `round ${round}`);
      assert.equal(agency.status, "done");
      const results = [office.outcomes![0]!, (agency as { outcomes: { result: string; note: string | null }[] }).outcomes[0]!];
      assert.deepEqual(results.map((o) => o.result).sort(), ["already", "booked"]);
    }
  });
});
