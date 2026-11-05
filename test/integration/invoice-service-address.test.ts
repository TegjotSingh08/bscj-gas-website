process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";

import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

const { setDbForTesting } = await import("../../src/lib/db/client");
const { loadInvoice } = await import("../../src/lib/invoices/invoices");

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

async function issued(snapshot: Record<string, unknown> | null) {
  const { rows } = await conn.client.query<{ id: string }>(
    `insert into invoice (agent_organisation_id, billing_customer_id, number, status, primary_job_id,
                          subtotal_pence, vat_pence, total_pence, issued_at, due_date, billing_snapshot)
     values ($1, $2, $3, 'issued', $4, 4500, 0, 4500, now(), current_date + 14, $5)
     returning id`,
    [fx.organisationId, fx.landlordId, `BSCJ-T${Math.floor(Math.random() * 1e6)}`, fx.jobId, snapshot ? JSON.stringify(snapshot) : null],
  );
  return rows[0].id;
}

describe("an issued invoice keeps describing the address it was issued for", () => {
  test("editing the property afterwards does not change an invoice issued with a frozen address", async () => {
    const id = await issued({ payerName: "Ada Fixture", addressLines: [], propertyLine: "14, Fixture Street, Wolverhampton, WV1 1AA" });
    const scope = { kind: "organisation", organisationId: fx.organisationId } as never;
    assert.equal((await loadInvoice(scope, id))?.propertyLine, "14, Fixture Street, Wolverhampton, WV1 1AA");
    assert.equal((await loadInvoice(scope, id))?.propertyLineIsFrozen, true);

    await conn.client.query(`update property set street = 'Renamed Road' where id = (select property_id from job where id = $1)`, [fx.jobId]);
    assert.equal(
      (await loadInvoice(scope, id))?.propertyLine,
      "14, Fixture Street, Wolverhampton, WV1 1AA",
      "the frozen address, not the edited property",
    );
  });

  test("an invoice issued before the address was frozen is read exactly as before: from the property", async () => {
    const id = await issued({ payerName: "Ada Fixture", addressLines: [] });
    const scope = { kind: "organisation", organisationId: fx.organisationId } as never;
    await conn.client.query(`update property set street = 'Renamed Road' where id = (select property_id from job where id = $1)`, [fx.jobId]);
    const legacy = await loadInvoice(scope, id);
    assert.match(legacy?.propertyLine ?? "", /Renamed Road/);
    assert.equal(legacy?.propertyLineIsFrozen, false, "it is the property's current record, and is not presented as the issued address");
  });
});
