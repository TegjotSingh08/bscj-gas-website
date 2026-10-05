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
 * A tenant with no email address, and what correcting it does.
 *
 * The agency's only route to supply an address is "Change tenant", which ends
 * the old tenancy and starts a new one. A job points at the tenancy it was
 * raised against, so unless open work follows the replacement the correction
 * changes nothing for a visit already booked.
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
});

async function tenancyWithoutEmail(): Promise<string> {
  const { rows } = await conn.client.query<{ id: string }>(
    `insert into tenancy (property_id, name, phone) values ($1, 'T One', '+447000000001') returning id`,
    [fixture.propertyId],
  );
  return rows[0].id;
}

async function jobTenancy(jobId: string): Promise<string | null> {
  const { rows } = await conn.client.query<{ tenancy_id: string | null }>(
    `select tenancy_id from job where id = $1`,
    [jobId],
  );
  return rows[0].tenancy_id;
}

describe("replacing a tenancy", () => {
  test("open work follows the new tenant, so a corrected address reaches the visit", async () => {
    const old = await tenancyWithoutEmail();
    await conn.client.query(`update job set tenancy_id = $1 where id = $2`, [old, fixture.jobId]);

    const { replaceTenancy } = await import("../../src/lib/portfolio/mutations");
    const result = await replaceTenancy(
      fixture.organisationId,
      fixture.propertyId,
      { name: "T One", email: "t1@fixture.example.invalid", phone: "+447000000001", startedOn: null, notes: null } as never,
      fixture.agentUserId,
    );
    assert.equal(result.status, "ok");

    const now = await jobTenancy(fixture.jobId);
    assert.notEqual(now, old, "the open job moved off the ended tenancy");
    const { rows } = await conn.client.query<{ email: string | null; ended_on: string | null }>(
      `select email, ended_on from tenancy where id = $1`,
      [now],
    );
    assert.equal(rows[0].email, "t1@fixture.example.invalid");
    assert.equal(rows[0].ended_on, null);
  });

  test("finished and cancelled jobs keep the tenancy they were raised against", async () => {
    const old = await tenancyWithoutEmail();
    await conn.client.query(
      `update job set tenancy_id = $1, lifecycle_status = 'completed' where id = $2`,
      [old, fixture.jobId],
    );

    const { replaceTenancy } = await import("../../src/lib/portfolio/mutations");
    await replaceTenancy(
      fixture.organisationId,
      fixture.propertyId,
      { name: "T Two", email: "t2@fixture.example.invalid", phone: null, startedOn: null, notes: null } as never,
      fixture.agentUserId,
    );

    assert.equal(await jobTenancy(fixture.jobId), old);
  });

  test("another agency's jobs on a same-id property are never touched", async () => {
    const old = await tenancyWithoutEmail();
    await conn.client.query(`update job set tenancy_id = $1 where id = $2`, [old, fixture.jobId]);

    const { replaceTenancy } = await import("../../src/lib/portfolio/mutations");
    const refused = await replaceTenancy(
      fixture.otherOrganisationId,
      fixture.propertyId,
      { name: "X", email: "x@fixture.example.invalid", phone: null, startedOn: null, notes: null } as never,
      fixture.otherAgentUserId,
    );
    assert.equal(refused.status, "not_found");
    assert.equal(await jobTenancy(fixture.jobId), old);
  });
});
