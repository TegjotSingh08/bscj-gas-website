process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";

import { test, describe, before, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

/** Who the faked session is. `null` means the caller is not signed in as the office. */
let office: { user: { id: string; email: string; role: string } } | null = null;
mock.module("@/lib/auth/session", {
  namedExports: {
    requireAdmin: async () => {
      if (!office) throw new Error("not the office");
      return office;
    },
    requireCapability: () => undefined,
  },
});

const { setDbForTesting } = await import("../../src/lib/db/client");
const { createAgentJob } = await import("../../src/lib/jobs/create-agent-job");
const { setInvoicePayer } = await import("../../src/lib/billing/invoice-payer");
const { loadInvoice } = await import("../../src/lib/invoices/invoices");
const { updateOrganisationDetailsAction } = await import("../../src/app/admin/organisations/actions");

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
  office = { user: { id: fx.adminUserId ?? fx.agentUserId, email: "office@fixture.example.invalid", role: "admin" } };
});

const q = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => conn.client.query(sql, params).then((r) => r.rows as T[]);

const DETAILS = {
  name: "Fixture Lettings",
  email: "accounts@fixture.example.invalid",
  phone: "01902 000000",
  legalName: "Fixture Lettings Ltd",
  companyNumber: "01234567",
  billingLine1: "1 Example Road",
  billingLine2: "",
  billingTown: "Wolverhampton",
  billingPostcode: "WV1 1AA",
  notes: "",
};
const submit = (over: Record<string, string> = {}, id = fx.organisationId) => {
  const form = new FormData();
  form.set("organisationId", id);
  for (const [k, v] of Object.entries({ ...DETAILS, ...over })) form.set(k, v);
  return updateOrganisationDetailsAction({}, form);
};

let n = 0;
async function bookAgencyPaid() {
  await setInvoicePayer(fx.organisationId, "agency");
  n += 1;
  const [p] = await q<{ id: string }>(
    `insert into property (agent_organisation_id, customer_id, house_or_name, street, postcode)
     values ($1, (select id from customer where agent_organisation_id = $1 and type = 'landlord' limit 1), $2, 'Payer Street', 'WV1 1AA') returning id`,
    [fx.organisationId, String(n)],
  );
  await q(`insert into tenancy (property_id, name, phone) values ($1, 'Tenant', '+447700900001')`, [p.id]);
  const r = await createAgentJob(
    fx.organisationId,
    { propertyId: p.id, productId: "cp12", applianceCount: 1, requestedAsap: true, completeByDate: null, notes: null, submissionKey: `d-${n}` },
    fx.agentUserId,
  );
  assert.equal(r.status, "created");
  if (r.status !== "created") throw new Error("x");
  const [job] = await q<{ billing_customer_id: string }>(`select billing_customer_id from job where id = $1`, [r.jobId]);
  return { jobId: r.jobId, payerId: job.billing_customer_id };
}
const payer = (id: string) => q<{ name: string; company: string | null; email: string; phone: string | null; billing_address_lines: string[] | null; billing_postcode: string | null }>(`select * from customer where id = $1`, [id]).then((r) => r[0]);

describe("saved agency details", () => {
  test("populate the payer record made at the first agency-paid booking", async () => {
    const saved = await submit();
    assert.match(saved.message ?? "", /^Saved\./);
    const { payerId } = await bookAgencyPaid();
    const record = await payer(payerId);
    assert.deepEqual(record.billing_address_lines, ["1 Example Road", "Wolverhampton"]);
    assert.equal(record.billing_postcode, "WV1 1AA");
    assert.equal(record.company, "Fixture Lettings Ltd");
    assert.equal(record.email, "accounts@fixture.example.invalid");
  });

  test("later changes reach an existing payer record that still holds the old values", async () => {
    await submit();
    const { payerId } = await bookAgencyPaid();
    const result = await submit({ billingLine1: "9 New Road", billingPostcode: "WV2 2BB" });
    assert.match(result.message ?? "", /Carried to the agency's invoice payer record: .*billing address/);
    const record = await payer(payerId);
    assert.deepEqual(record.billing_address_lines, ["9 New Road", "Wolverhampton"]);
    assert.equal(record.billing_postcode, "WV2 2BB");
  });

  test("never overwrite a deliberate edit, such as an address typed on an invoice draft; they say so", async () => {
    await submit();
    const { payerId } = await bookAgencyPaid();
    await q(`update customer set billing_address_lines = '["Typed on the draft"]'::jsonb, billing_postcode = 'ZZ1 1ZZ' where id = $1`, [payerId]);
    const result = await submit({ billingLine1: "9 New Road", billingPostcode: "WV2 2BB" });
    assert.match(result.message ?? "", /Kept as they were on the payer record.*billing address.*postcode|Kept as they were.*postcode.*billing address/);
    const record = await payer(payerId);
    assert.deepEqual(record.billing_address_lines, ["Typed on the draft"]);
    assert.equal(record.billing_postcode, "ZZ1 1ZZ");
    const [org] = await q<{ billing_line1: string }>(`select billing_line1 from agent_organisation where id = $1`, [fx.organisationId]);
    assert.equal(org.billing_line1, "9 New Road", "the agency's own saved details still change");
  });
});

describe("what editing agency details never touches", () => {
  test("existing jobs keep their payer, the preference is unchanged, issued invoices keep their frozen details and other agencies are untouched", async () => {
    await submit();
    const { jobId, payerId } = await bookAgencyPaid();
    const [invoice] = await q<{ id: string }>(
      `insert into invoice (agent_organisation_id, billing_customer_id, number, status, primary_job_id, subtotal_pence, vat_pence, total_pence, issued_at, due_date, billing_snapshot)
       values ($1, $2, 'BSCJ-D1', 'issued', $3, 4500, 0, 4500, now(), current_date + 14, $4) returning id`,
      [fx.organisationId, payerId, jobId, JSON.stringify({ payerName: "Fixture Lettings", addressLines: ["1 Example Road", "Wolverhampton", "WV1 1AA"], propertyLine: "1, Payer Street, WV1 1AA" })],
    );
    const landlordBefore = await q(`select * from customer where type = 'landlord' order by id`);
    const otherBefore = await q(`select name, email, billing_line1, invoice_payer from agent_organisation where id <> $1 order by id`, [fx.organisationId]);

    await submit({ name: "Renamed Lettings", email: "new@fixture.example.invalid", billingLine1: "77 Other Road", billingPostcode: "WV9 9ZZ" });

    const [jobRow] = await q<{ billing_customer_id: string }>(`select billing_customer_id from job where id = $1`, [jobId]);
    assert.equal(jobRow.billing_customer_id, payerId, "the job keeps the payer it was booked with");
    const [org] = await q<{ invoice_payer: string }>(`select invoice_payer from agent_organisation where id = $1`, [fx.organisationId]);
    assert.equal(org.invoice_payer, "agency", "the payer preference is not changed by editing details");
    const loaded = await loadInvoice({ kind: "all" } as never, invoice.id);
    assert.equal(loaded?.payerName, "Fixture Lettings");
    assert.deepEqual(loaded?.billingAddress.lines, ["1 Example Road", "Wolverhampton", "WV1 1AA"]);
    assert.deepEqual(await q(`select * from customer where type = 'landlord' order by id`), landlordBefore, "landlord records are not touched");
    assert.deepEqual(await q(`select name, email, billing_line1, invoice_payer from agent_organisation where id <> $1 order by id`, [fx.organisationId]), otherBefore);
  });

  test("a landlord-paid agency has no payer record to carry details to, and its landlord-billed jobs are unchanged", async () => {
    const result = await submit();
    assert.match(result.message ?? "", /^Saved\.$/);
    const jobs = await q<{ customer_id: string; billing_customer_id: string }>(`select customer_id, billing_customer_id from job`);
    for (const j of jobs) assert.equal(j.billing_customer_id, j.customer_id);
    assert.equal((await q(`select 1 from customer where type = 'letting_agent'`)).length, 0);
  });
});

describe("validation and permissions", () => {
  test("an invalid submission changes nothing and says why", async () => {
    const before = await q(`select * from agent_organisation order by id`);
    const result = await submit({ email: "not-an-email", name: "x" });
    assert.ok(result.errors?.email);
    assert.ok(result.errors?.name);
    assert.equal(result.values?.billingLine1, "1 Example Road", "what was typed is handed back, so the form is not wiped");
    assert.equal(result.values?.email, "not-an-email");
    assert.deepEqual(await q(`select * from agent_organisation order by id`), before);
  });

  test("somebody who is not the office is refused before anything is read or written", async () => {
    office = null;
    const before = await q(`select * from agent_organisation order by id`);
    await assert.rejects(() => submit({ billingLine1: "Hijacked" }), /not the office/);
    assert.deepEqual(await q(`select * from agent_organisation order by id`), before);
  });

  test("an unknown agency is reported, not created", async () => {
    const result = await submit({}, "00000000-0000-4000-8000-000000000000");
    assert.match(result.message ?? "", /no longer exists/);
  });

  test("nothing in the agency portal can reach the function, so an agency cannot edit its own or another agency's details", () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((f) => {
        const p = path.join(dir, f);
        return statSync(p).isDirectory() ? walk(p) : [p];
      });
    const offenders = walk(path.resolve("src/app/(portal)"))
      .filter((f) => /\.(ts|tsx)$/.test(f))
      .filter((f) => /updateOrganisationDetails|setInvoicePayer/.test(readFileSync(f, "utf8")));
    assert.deepEqual(offenders, []);
  });
});
