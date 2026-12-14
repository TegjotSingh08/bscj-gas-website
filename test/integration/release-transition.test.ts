import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";
import {
  CLAIMS_MISSING_SQL, CLAIMS_REPAIR_SQL, MONTHLY_AGENCIES_SQL, OUTBOX_WAITING_SQL, VOIDED_WITH_PAYMENTS_SQL, WRITTEN_SINCE_SQL,
} from "../../src/lib/ops/release-check";

/**
 * The window between `db:migrate` and the new build taking traffic: the OLD application still writes, against the
 * migrated schema. The old build's statements never name a column added in 0016–0021, so these are written exactly that
 * way — the column lists of the deployed build — and must all succeed. What they can leave behind is what
 * `npm run db:release-check` finds and repairs.
 */

let conn: Connection;
let fx: Fixture;
before(async () => { await start(); conn = await connect(); });
after(async () => { await stop(); });
beforeEach(async () => { await reset(conn); fx = await seed(conn); });

const q = <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => conn.client.query(sql, p).then((r) => r.rows as T[]);

describe("old-build writes on the fully migrated schema", () => {
  test("every table the old build writes accepts an old-style insert and takes the new defaults", async () => {
    // Property, tenancy, outbox row and invoice, each with the old build's column list.
    const [property] = await q<{ id: string }>(
      `insert into property (agent_organisation_id, customer_id, house_or_name, street, town, postcode)
       values ($1, $2, '99', 'Old Build Road', 'Wolverhampton', 'WV9 9ZZ') returning id`, [fx.organisationId, fx.landlordId]);
    const [tenancy] = await q<{ message_channel: string; sms_permission_at: Date | null }>(
      `insert into tenancy (property_id, name, email, phone) values ($1, 'Old Build Tenant', 't@fixture.example.invalid', '07700 900123')
       returning message_channel, sms_permission_at`, [property.id]);
    assert.deepEqual([tenancy.message_channel, tenancy.sms_permission_at], ["email", null], "an old-style tenancy is an email tenancy, as the old build treats it");

    const [mail] = await q<{ channel: string; delivery_status: string | null }>(
      `insert into outbound_email (job_id, kind, recipient, idempotency_key, state) values ($1, 'tenant-scheduling-invitation', 'tenant', 'old-build', 'pending')
       returning channel, delivery_status`, [fx.jobId]);
    assert.deepEqual([mail.channel, mail.delivery_status], ["email", null]);

    const [invoice] = await q<{ revision: number }>(
      `insert into invoice (agent_organisation_id, billing_customer_id, status, primary_job_id, number, total_pence)
       values ($1, $2, 'issued', $3, 'OLD-1', 4500) returning revision`, [fx.organisationId, fx.landlordId, fx.jobId]);
    assert.equal(invoice.revision, 0);
    const [agency] = await q<{ invoice_payer: string; billing_cycle: string }>(`select invoice_payer, billing_cycle from agent_organisation where id = $1`, [fx.organisationId]);
    assert.deepEqual(agency, { invoice_payer: "landlord", billing_cycle: "per_job" });
  });

  test("an old-style update of an invoice or tenancy still works", async () => {
    await q(`insert into tenancy (property_id, name, phone) values ($1, 'T', '07700 900123')`, [fx.propertyId]);
    await q(`update tenancy set phone = '07700 900124', updated_at = now() where property_id = $1`, [fx.propertyId]);
    await q(`update outbound_email set state = 'sent', sent_at = now() where job_id = $1`, [fx.jobId]);
  });
});

describe("what the old build can leave behind, and the check that finds it", () => {
  const oldInvoice = async (status: string) =>
    (await q<{ id: string }>(
      `insert into invoice (agent_organisation_id, billing_customer_id, status, primary_job_id, number, total_pence)
       values ($1, $2, $3, $4, 'OLD-2', 4500) returning id`, [fx.organisationId, fx.landlordId, status, fx.jobId]))[0].id;

  test("a live invoice raised by the old build has no job claim; the check finds it, the repair fixes it once, and repeating changes nothing", async () => {
    const id = await oldInvoice("issued");
    assert.deepEqual((await q(CLAIMS_MISSING_SQL)).map((r) => (r as { invoice_id: string }).invoice_id), [id]);
    for (const statement of CLAIMS_REPAIR_SQL.split(";").map((s) => s.trim()).filter(Boolean)) await q(statement);
    assert.equal((await q(CLAIMS_MISSING_SQL)).length, 0);
    const before = await q(`select job_id, invoice_id from invoice_job`);
    for (const statement of CLAIMS_REPAIR_SQL.split(";").map((s) => s.trim()).filter(Boolean)) await q(statement);
    assert.deepEqual(await q(`select job_id, invoice_id from invoice_job`), before);
    assert.deepEqual(before, [{ job_id: fx.jobId, invoice_id: id }]);
  });

  test("a voided invoice holds no claim, so it is not reported", async () => {
    await oldInvoice("void");
    assert.equal((await q(CLAIMS_MISSING_SQL)).length, 0);
  });

  test("an invoice voided by the old build despite a payment is reported, never repaired", async () => {
    const id = await oldInvoice("void");
    assert.equal((await q(VOIDED_WITH_PAYMENTS_SQL)).length, 0);
    await q(`update invoice set paid_at = now() where id = $1`, [id]);
    assert.deepEqual((await q(VOIDED_WITH_PAYMENTS_SQL)).map((r) => (r as { invoice_id: string }).invoice_id), [id]);
    for (const statement of CLAIMS_REPAIR_SQL.split(";").map((s) => s.trim()).filter(Boolean)) await q(statement);
    assert.equal((await q(VOIDED_WITH_PAYMENTS_SQL)).length, 1);
  });

  test("the summary queries run on a clean database", async () => {
    assert.equal((await q<{ n: number }>(MONTHLY_AGENCIES_SQL))[0].n, 0);
    assert.deepEqual(await q(OUTBOX_WAITING_SQL), []);
    const written = await q<{ what: string; n: number }>(WRITTEN_SINCE_SQL, ["2000-01-01T00:00:00Z"]);
    assert.deepEqual(written.map((r) => r.what), ["invoice", "job", "property", "tenancy"]);
  });
});
