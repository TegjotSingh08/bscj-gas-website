process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";

import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

const { setDbForTesting } = await import("../../src/lib/db/client");
const { createAgentJob } = await import("../../src/lib/jobs/create-agent-job");
const { setInvoicePayer, invoicePayerFor, parseInvoicePayer } = await import("../../src/lib/billing/invoice-payer");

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

let counter = 0;
async function newProperty(organisationId: string) {
  counter += 1;
  if ((await q(`select 1 from customer where agent_organisation_id = $1 and type = 'landlord'`, [organisationId])).length === 0) {
    await q(`insert into customer (agent_organisation_id, type, name, email, phone) values ($1, 'landlord', 'Other Landlord', 'ol@fixture.example.invalid', '+447700900009')`, [organisationId]);
  }
  const [p] = await q<{ id: string }>(
    `insert into property (agent_organisation_id, customer_id, house_or_name, street, postcode)
     values ($1, (select id from customer where agent_organisation_id = $1 and type = 'landlord' limit 1), $2, 'Payer Street', 'WV1 1AA') returning id`,
    [organisationId, String(counter)],
  );
  await q(`insert into tenancy (property_id, name, phone) values ($1, 'Tenant', '+447700900001')`, [p.id]);
  return p.id;
}
async function book(organisationId: string, userId: string) {
  const property = await newProperty(organisationId);
  counter += 1;
  const r = await createAgentJob(
    organisationId,
    { propertyId: property, productId: "cp12", applianceCount: 1, requestedAsap: true, completeByDate: null, notes: null, submissionKey: `p-${counter}` },
    userId,
  );
  assert.equal(r.status, "created");
  if (r.status !== "created") throw new Error("not created");
  const [job] = await q<{ customer_id: string; billing_customer_id: string }>(`select customer_id, billing_customer_id from job where id = $1`, [r.jobId]);
  return { jobId: r.jobId, job };
}

describe("who is invoiced, per agency", () => {
  test("an agency nobody has changed bills the landlord, exactly as before", async () => {
    assert.equal(await invoicePayerFor(fx.organisationId), "landlord");
    const { job } = await book(fx.organisationId, fx.agentUserId);
    assert.equal(job.billing_customer_id, job.customer_id);
  });

  test("set to the agency, a new job bills a customer record for that agency; the landlord is still the commissioning customer", async () => {
    assert.deepEqual(await setInvoicePayer(fx.organisationId, "agency"), { from: "landlord", to: "agency" });
    const { job } = await book(fx.organisationId, fx.agentUserId);
    assert.notEqual(job.billing_customer_id, job.customer_id);
    const [payer] = await q<{ type: string; agent_organisation_id: string; name: string }>(
      `select type, agent_organisation_id, name from customer where id = $1`,
      [job.billing_customer_id],
    );
    assert.equal(payer.type, "letting_agent");
    assert.equal(payer.agent_organisation_id, fx.organisationId);
    const [org] = await q<{ name: string }>(`select name from agent_organisation where id = $1`, [fx.organisationId]);
    assert.equal(payer.name, org.name);
  });

  test("the agency's payer record is made once and reused", async () => {
    await setInvoicePayer(fx.organisationId, "agency");
    const a = await book(fx.organisationId, fx.agentUserId);
    const b = await book(fx.organisationId, fx.agentUserId);
    assert.equal(a.job.billing_customer_id, b.job.billing_customer_id);
    assert.equal((await q(`select 1 from customer where agent_organisation_id = $1 and type = 'letting_agent'`, [fx.organisationId])).length, 1);
  });

  test("changing the setting never touches an existing job; flipping back bills the landlord again", async () => {
    const before = await book(fx.organisationId, fx.agentUserId);
    await setInvoicePayer(fx.organisationId, "agency");
    const during = await book(fx.organisationId, fx.agentUserId);
    await setInvoicePayer(fx.organisationId, "landlord");
    const after = await book(fx.organisationId, fx.agentUserId);

    const [old] = await q<{ billing_customer_id: string }>(`select billing_customer_id from job where id = $1`, [before.jobId]);
    assert.equal(old.billing_customer_id, before.job.billing_customer_id, "an earlier job is unchanged");
    const [mid] = await q<{ billing_customer_id: string }>(`select billing_customer_id from job where id = $1`, [during.jobId]);
    assert.equal(mid.billing_customer_id, during.job.billing_customer_id, "a job booked while it was set keeps its payer");
    assert.equal(after.job.billing_customer_id, after.job.customer_id);
  });

  test("another agency is unaffected, and cannot be given this agency's payer record", async () => {
    await setInvoicePayer(fx.organisationId, "agency");
    assert.equal(await invoicePayerFor(fx.otherOrganisationId), "landlord");
    const other = await book(fx.otherOrganisationId, fx.otherAgentUserId);
    assert.equal(other.job.billing_customer_id, other.job.customer_id);
  });

  test("only the two values are accepted, and a missing organisation is reported, not invented", async () => {
    assert.equal(parseInvoicePayer("agency"), "agency");
    assert.equal(parseInvoicePayer("tenant"), null);
    assert.equal(parseInvoicePayer(undefined), null);
    assert.equal(await setInvoicePayer("00000000-0000-0000-0000-000000000000", "agency"), null);
    await assert.rejects(q(`update agent_organisation set invoice_payer = 'tenant' where id = $1`, [fx.organisationId]), "the database refuses any other value");
  });
});
