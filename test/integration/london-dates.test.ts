process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";
// A server clock in UTC, as the deployment's is.
process.env.TZ = "UTC";

import { test, describe, before, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

const { setDbForTesting } = await import("../../src/lib/db/client");
const { declareOccupancy } = await import("../../src/lib/access/service");
const { replaceTenancy } = await import("../../src/lib/portfolio/mutations");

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

const q = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => conn.client.query(sql, params).then((r) => r.rows as T[]);

async function at<T>(instant: string, work: () => Promise<T>): Promise<T> {
  mock.timers.enable({ apis: ["Date"], now: new Date(instant) });
  try {
    return await work();
  } finally {
    mock.timers.reset();
  }
}

async function propertyWithTenant() {
  const [p] = await q<{ id: string }>(
    `insert into property (agent_organisation_id, customer_id, house_or_name, street, postcode)
     values ($1, $2, '1', 'Date Street', 'WV1 1AA') returning id`,
    [fx.organisationId, fx.landlordId],
  );
  await q(`insert into tenancy (property_id, name, started_on) values ($1, 'Fictional Tenant', '2025-01-01')`, [p.id]);
  return p.id;
}
const endedOn = async (propertyId: string) =>
  (await q<{ d: string | null }>(`select to_char(ended_on, 'YYYY-MM-DD') as d from tenancy where property_id = $1 order by created_at limit 1`, [propertyId]))[0].d;

const CASES = [
  ["just after midnight in summer", "2026-06-30T23:30:00Z", "2026-07-01"],
  ["just before midnight in summer", "2026-06-30T22:30:00Z", "2026-06-30"],
  ["just before the new year", "2026-12-31T23:30:00Z", "2026-12-31"],
  ["just after the new year", "2027-01-01T00:30:00Z", "2027-01-01"],
  ["the night the clocks go forward", "2027-03-28T23:30:00Z", "2027-03-29"],
  ["the night the clocks go back", "2027-10-30T23:30:00Z", "2027-10-31"],
] as const;

describe("a tenancy ends on the London calendar day", () => {
  for (const [name, instant, day] of CASES) {
    test(`declaring vacant, ${name}: ended ${day}`, async () => {
      const id = await propertyWithTenant();
      const done = await at(instant, () =>
        declareOccupancy({ organisationId: fx.organisationId, propertyId: id, status: "vacant", actorUserId: fx.agentUserId, endCurrentTenancy: true }),
      );
      assert.equal(done.status, "ok", JSON.stringify(done));
      assert.equal(await endedOn(id), day);
    });
    test(`replacing the tenant, ${name}: ended ${day}, new tenancy open, history kept`, async () => {
      const id = await propertyWithTenant();
      const done = await at(instant, () =>
        replaceTenancy(fx.organisationId, id, { name: "Fictional Successor", email: null, phone: null, startedOn: null, notes: null } as never, fx.agentUserId),
      );
      assert.equal(done.status, "ok", JSON.stringify(done));
      assert.equal(await endedOn(id), day);
      assert.deepEqual(
        (await q(`select name, ended_on is null as open from tenancy where property_id = $1 order by created_at`, [id])),
        [{ name: "Fictional Tenant", open: false }, { name: "Fictional Successor", open: true }],
      );
    });
  }

  test("a date given explicitly is used as given", async () => {
    const id = await propertyWithTenant();
    await at("2026-06-30T23:30:00Z", () => replaceTenancy(fx.organisationId, id, null, fx.agentUserId, "2026-06-15"));
    assert.equal(await endedOn(id), "2026-06-15");
  });

  test("tenancies that ended earlier are left as they were", async () => {
    const id = await propertyWithTenant();
    await q(`insert into tenancy (property_id, name, started_on, ended_on) values ($1, 'Earlier Tenant', '2020-01-01', '2024-12-31')`, [id]);
    await at("2026-06-30T23:30:00Z", () => replaceTenancy(fx.organisationId, id, null, fx.agentUserId));
    assert.equal((await q(`select to_char(ended_on,'YYYY-MM-DD') d from tenancy where name = 'Earlier Tenant'`))[0].d, "2024-12-31");
  });
});
