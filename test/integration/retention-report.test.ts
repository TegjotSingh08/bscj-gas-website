import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";
import { RETENTION_CATEGORIES, retentionReport } from "../../src/lib/ops/retention-report";

let conn: Connection;
let fx: Fixture;
before(async () => { await start(); conn = await connect(); });
after(stop);
beforeEach(async () => { await reset(conn); fx = await seed(conn); });

const q = (sql: string, params: unknown[] = []) => conn.client.query(sql, params).then((r) => r.rows);
async function report() {
  await q("begin transaction read only");
  try {
    return Object.fromEntries((await retentionReport((sql) => q(sql))).map((line) => [line.key, line.count]));
  } finally {
    await q("rollback");
  }
}

test("it only ever reads", () => {
  for (const { sql } of RETENTION_CATEGORIES) assert.ok(/^select count\(\*\)/.test(sql) && !/\b(insert|update|delete|alter|drop|truncate)\b/i.test(sql), sql);
});

test("old finished work is counted; open and recent work is not", async () => {
  await q(`update job set property_snapshot = '{"postcode":"WV1 1AA","tenant":{"name":"Fixture"}}'::jsonb, lifecycle_status = 'awaiting_tenant', completed_at = null where id = $1`, [fx.jobId]);
  assert.equal((await report()).job_tenant_details, 0);
  await q(`update job set lifecycle_status = 'completed', completed_at = now() - interval '11 months' where id = $1`, [fx.jobId]);
  assert.equal((await report()).job_tenant_details, 0);
  await q(`update job set completed_at = now() - interval '13 months' where id = $1`, [fx.jobId]);
  const before = await q("select md5(string_agg(j::text, '' order by j.id)) as h from job j");
  assert.equal((await report()).job_tenant_details, 1);
  assert.deepEqual(await q("select md5(string_agg(j::text, '' order by j.id)) as h from job j"), before);
});

test("a tenant who left long ago is counted only once nothing open names them", async () => {
  const [{ id }] = await q(`insert into tenancy (property_id, name, email, ended_on) values ($1, 'Fixture', 'left@fixture.example.invalid', (now() - interval '2 years')::date) returning id`, [fx.propertyId]);
  assert.equal((await report()).former_tenants, 1);
  await q(`update job set tenancy_id = $1, lifecycle_status = 'awaiting_tenant' where id = $2`, [id, fx.jobId]);
  assert.equal((await report()).former_tenants, 0);
});
