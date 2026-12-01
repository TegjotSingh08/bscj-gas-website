process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";
process.env.BSCJ_DOCUMENT_STORE = "local";
process.env.BSCJ_DOCUMENT_DIR ??= "/tmp";

import { test, describe, before, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomUUID } from "node:crypto";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

const { setDbForTesting } = await import("../../src/lib/db/client");
const invoicesLib = await import("../../src/lib/invoices/invoices");
const monthly = await import("../../src/lib/invoices/monthly");
const delivery = await import("../../src/lib/invoices/delivery");
const automation = await import("../../src/lib/billing/automation");
const reminders = await import("../../src/lib/billing/reminders");
const payer = await import("../../src/lib/billing/invoice-payer");
const holds = await import("../../src/lib/billing/holds");
const { readDocumentFor } = await import("../../src/lib/documents/certificates");

// ---------------------------------------------------------------------------
// Two real connections, so two requests can genuinely overlap
// ---------------------------------------------------------------------------

type Gate = { arrived: () => void; released: Promise<void> };
type Context = { connection: Connection; gate?: Gate };

let conn: Connection;
let second: Connection;
let fx: Fixture;
const contexts = new AsyncLocalStorage<Context>();

/** Each request context gets its own connection; a gate holds that request just before its next transaction. */
const routed = new Proxy(
  {},
  {
    get(_target, property) {
      const context = contexts.getStore();
      const db = (context?.connection ?? conn).db as unknown as Record<string | symbol, unknown>;
      if (property === "batch") {
        return async (statements: unknown) => {
          const gate = context?.gate;
          if (gate) {
            context.gate = undefined;
            gate.arrived();
            await gate.released;
          }
          return (db.batch as (s: unknown) => Promise<unknown>)(statements);
        };
      }
      const value = db[property];
      return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(db) : value;
    },
  },
);

/** Starts a request on the second connection and stops it at its next write; `finish()` lets it go. */
async function heldBeforeWrite<T>(request: () => Promise<T>) {
  let arrived!: () => void;
  let release!: () => void;
  const reached = new Promise<void>((resolve) => (arrived = resolve));
  const released = new Promise<void>((resolve) => (release = resolve));
  const result = contexts.run({ connection: second, gate: { arrived, released } }, request);
  await Promise.race([reached, result.then((r) => assert.fail(`finished before writing: ${JSON.stringify(r)}`))]);
  return { finish: () => (release(), result) };
}

before(async () => {
  await start();
  conn = await connect();
  second = await connect();
  setDbForTesting(routed as never);
});
after(async () => {
  setDbForTesting(null);
  await stop();
});

// ---------------------------------------------------------------------------
// Prior state
// ---------------------------------------------------------------------------

const q = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  conn.client.query(sql, params).then((r) => r.rows as T[]);
const count = async (sql: string, params: unknown[] = []) => Number((await q<{ n: string }>(`select count(*) as n from ${sql}`, params))[0].n);

const admin = () =>
  ({ user: { id: fx.adminUserId, email: "admin@fixture.example.invalid", role: "admin" }, scope: { kind: "all" } }) as never;
const agency = (organisationId: string) => ({ kind: "organisation", organisationId }) as never;

async function setting(key: string, value: unknown) {
  await q(`insert into business_setting (key, value) values ($1, $2::jsonb) on conflict (key) do update set value = excluded.value`, [
    key,
    JSON.stringify(value),
  ]);
}

const identity = (name: string) => ({
  displayName: name,
  legalName: name,
  companyNumber: "00000000",
  addressLines: ["1 Fixture Way", "Wolverhampton"],
  postcode: "WV1 1AA",
  email: "fixture@fixture.example.invalid",
  footerText: "Fictional. Not a real invoice.",
});

/** Deliberately no payment terms or days: a monthly invoice brings its own. */
async function configure() {
  await setting("business.identity", identity("FICTIONAL ISSUER LTD"));
  await setting("invoice.terms", { paymentInstructions: "Fictional instructions. Pay nobody." });
}

/** Puts an agency on monthly billing, invoiced itself, with a billing address. Returns its payer record. */
async function monthlyAgency(organisationId: string) {
  await q(
    `update agent_organisation set invoice_payer = 'agency', billing_cycle = 'monthly',
            billing_line1 = '5 Agency Road', billing_town = 'Wolverhampton', billing_postcode = 'WV2 2BB' where id = $1`,
    [organisationId],
  );
  const id = await payer.agencyPayerCustomerId(conn.db as never, organisationId);
  assert.ok(id);
  return id;
}

let serial = 0;
async function job(input: {
  completedAt: string;
  organisationId?: string;
  billedTo: string;
  pricePence?: number;
  extraAppliances?: number;
  status?: string;
  address?: string;
}) {
  serial += 1;
  const organisationId = input.organisationId ?? fx.organisationId;
  const extras = input.extraAppliances ?? 0;
  const price = input.pricePence ?? 4500 + extras * 1500;
  const street = input.address ?? `Monthly Street ${serial}`;
  const [landlord] = await q<{ id: string }>(
    `insert into customer (agent_organisation_id, type, name, email, phone) values ($1, 'landlord', $2, $3, '+447700900001') returning id`,
    [organisationId, `Landlord ${serial}`, `l${serial}@fixture.example.invalid`],
  );
  const [property] = await q<{ id: string }>(
    `insert into property (agent_organisation_id, customer_id, house_or_name, street, town, postcode)
     values ($1, $2, $3, $4, 'Wolverhampton', 'WV3 3CC') returning id`,
    [organisationId, landlord.id, String(serial), street],
  );
  const reference = `BSCJ-M${String(serial).padStart(5, "0")}`;
  const snapshot = {
    version: 1, productId: "cp12", listPricePence: 4500, unitPricePence: price - extras * 1500, source: "list",
    agreementId: null, agreementLineId: null, tier: null, committedJobs: null, overrideReason: null,
    applianceCount: 3 + extras, extraAppliances: extras, extraAppliancePence: 1500, extraChargePence: extras * 1500,
    totalPence: price, resolvedAt: "2026-01-01T00:00:00Z",
  };
  const billedTo = input.billedTo === "landlord" ? landlord.id : input.billedTo;
  const status = input.status ?? "completed";
  const [row] = await q<{ id: string }>(
    `insert into job (reference, idempotency_key, agent_organisation_id, customer_id, billing_customer_id, property_id,
        product_id, source, scheduling_method, lifecycle_status, appliance_count, price_total_pence, customer_snapshot,
        property_snapshot, price_snapshot, completed_at)
     values ($1, $1, $2, $3, $4, $5, 'cp12', 'portal', 'tenant_selected', $6, $7, $8, '{"name":"L"}'::jsonb, $9::jsonb, $10::jsonb, $11)
     returning id`,
    [
      reference, organisationId, landlord.id, billedTo, property.id, status, 3 + extras, price,
      JSON.stringify({ houseOrName: String(serial), street, town: "Wolverhampton", postcode: "WV3 3CC" }),
      JSON.stringify(snapshot), status === "completed" ? input.completedAt : null,
    ],
  );
  return { id: row.id, reference, price, propertyId: property.id, landlordId: landlord.id, address: `${serial}, ${street}, Wolverhampton, WV3 3CC` };
}

let payerId: string;
beforeEach(async () => {
  await reset(conn);
  fx = await seed(conn);
  await configure();
  payerId = await monthlyAgency(fx.organisationId);
});

const prepare = (month: string, organisationId = fx.organisationId, payerRecord = payerId, now?: Date) =>
  monthly.prepareMonthlyDraft({ session: admin(), organisationId, payerId: payerRecord, month, now });

async function draftFor(month: string, organisationId = fx.organisationId, payerRecord = payerId) {
  const result = await prepare(month, organisationId, payerRecord);
  assert.ok(result.ok && result.invoiceId, JSON.stringify(result));
  return result.invoiceId;
}
async function preview(invoiceId: string) {
  const got = await invoicesLib.previewInvoice({ session: admin(), invoiceId });
  assert.ok(got);
  return { ...got, text: got.svg.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ") };
}
async function issue(invoiceId: string) {
  const { reviewToken } = await preview(invoiceId);
  return invoicesLib.issueInvoice({ session: admin(), invoiceId, reviewed: reviewToken });
}
async function issued(invoiceId: string) {
  const result = await issue(invoiceId);
  assert.ok(result.ok, JSON.stringify(result));
}
const load = async (invoiceId: string) => {
  const invoice = await invoicesLib.loadInvoice({ kind: "all" } as never, invoiceId);
  assert.ok(invoice);
  return invoice;
};
const claimsOf = async (invoiceId: string) =>
  (await q<{ job_id: string }>(`select job_id from invoice_job where invoice_id = $1`, [invoiceId])).map((r) => r.job_id).sort();

// ---------------------------------------------------------------------------

describe("what a monthly invoice contains and comes to", () => {
  test("the agency's completed, unbilled jobs of the month, one item each at the agreed price, with no VAT", async () => {
    const a = await job({ completedAt: "2026-10-05T10:00:00Z", billedTo: payerId });
    const b = await job({ completedAt: "2026-10-20T10:00:00Z", billedTo: payerId, extraAppliances: 2 });
    const c = await job({ completedAt: "2026-10-12T10:00:00Z", billedTo: payerId, pricePence: 3999 });
    await job({ completedAt: "2026-11-02T10:00:00Z", billedTo: payerId }); // next month
    await job({ completedAt: "2026-10-09T10:00:00Z", billedTo: "landlord" }); // landlord pays
    await job({ completedAt: "2026-10-09T10:00:00Z", billedTo: payerId, status: "in_progress" });

    const id = await draftFor("2026-10");
    const invoice = await load(id);

    assert.equal(invoice.status, "draft");
    assert.equal(invoice.number, null);
    assert.deepEqual([invoice.periodStart, invoice.periodEnd, invoice.primaryJobId], ["2026-10-01", "2026-10-31", null]);
    assert.deepEqual(invoice.lines.map((l) => l.jobId), [a.id, c.id, b.id], "oldest completion first");
    assert.deepEqual(invoice.lines.map((l) => [l.quantity, l.unitPricePence, l.totalPence]), [[1, 4500, 4500], [1, 3999, 3999], [1, 7500, 7500]]);
    assert.equal(invoice.subtotalPence, 15999);
    assert.equal(invoice.totalPence, 15999);
    assert.deepEqual([invoice.vatPence, invoice.vatRegistered, invoice.vatNumber], [0, false, null]);
    assert.equal(
      invoice.lines[2].description,
      `${b.address}\nGas Safety Certificate (CP12), including 2 additional appliances (£30.00)\nCompleted 20/10/2026 · Job ${b.reference}`,
    );
    assert.deepEqual(await claimsOf(id), [a.id, b.id, c.id].sort());

    const { text, blockers, warnings } = await preview(id);
    assert.deepEqual([blockers, warnings], [[], []]);
    assert.match(text, /BILLING PERIOD.*October 2026 \(01\/10\/2026 to 31\/10\/2026\)/);
    for (const j of [a, b, c]) assert.ok(text.includes(j.reference) && text.includes(j.address), j.reference);
    assert.match(text, /£159\.99/);
    assert.match(text, /Payment due within 14 days of the invoice date\./);
    assert.doesNotMatch(text, /VAT|zero.?rated/i);
    assert.equal(await count("outbound_email"), 0);
  });

  test("a month is the calendar month in London, across both clock changes", async () => {
    const lastOfSeptember = await job({ completedAt: "2026-09-30T22:59:59Z", billedTo: payerId }); // 23:59 BST, 30 Sep
    const firstOfOctober = await job({ completedAt: "2026-09-30T23:00:00Z", billedTo: payerId }); // 00:00 BST, 1 Oct
    const lastOfOctober = await job({ completedAt: "2026-10-31T23:59:59Z", billedTo: payerId }); // GMT again
    const firstOfNovember = await job({ completedAt: "2026-11-01T00:00:00Z", billedTo: payerId });

    const october = await load(await draftFor("2026-10"));
    assert.deepEqual(october.lines.map((l) => l.jobId), [firstOfOctober.id, lastOfOctober.id]);
    assert.match(october.lines[0].description, /Completed 01\/10\/2026/);
    assert.deepEqual((await load(await draftFor("2026-09"))).lines.map((l) => l.jobId), [lastOfSeptember.id]);
    assert.deepEqual((await load(await draftFor("2026-11"))).lines.map((l) => l.jobId), [firstOfNovember.id]);
  });

  test("an empty period creates nothing; a month still running, a bad month and the wrong account are refused", async () => {
    await job({ completedAt: "2999-01-10T10:00:00Z", billedTo: payerId });
    const empty = await prepare("2026-08");
    assert.ok(!empty.ok && /nothing to invoice.*August 2026/i.test(empty.error), JSON.stringify(empty));
    const running = await prepare("2999-01", fx.organisationId, payerId, new Date("2999-01-31T23:59:59Z"));
    assert.ok(!running.ok && /has not ended/.test(running.error));
    for (const month of ["2026-13", "October", "", "2026-1"]) assert.equal((await prepare(month)).ok, false, month);

    // The rival agency is not monthly, and cannot be billed with this agency's payer.
    assert.equal((await prepare("2026-10", fx.otherOrganisationId, payerId)).ok, false);
    assert.equal((await prepare("2026-10", fx.organisationId, fx.landlordId)).ok, false);
    assert.equal(await count("invoice"), 0);
    assert.equal(await count("invoice_job"), 0);
  });

  test("only the office can prepare, change or issue one", async () => {
    await job({ completedAt: "2026-10-05T10:00:00Z", billedTo: payerId });
    const agent = { user: { id: fx.agentUserId, email: "agent@fixture.example.invalid", role: "agent_owner" }, scope: agency(fx.organisationId) } as never;
    await assert.rejects(monthly.prepareMonthlyDraft({ session: agent, organisationId: fx.organisationId, payerId, month: "2026-10" }));
    const id = await draftFor("2026-10");
    await assert.rejects(invoicesLib.issueInvoice({ session: agent, invoiceId: id }));
    await assert.rejects(monthly.removeJobFromMonthlyDraft({ session: agent, invoiceId: id, jobId: randomUUID() }));
    await assert.rejects(monthly.saveMonthlyBillingAddress({ session: agent, invoiceId: id, billingAddressText: "x", billingPostcode: "y" }));
  });

  test("jobs that cannot be billed correctly are held back with the reason", async () => {
    const fine = await job({ completedAt: "2026-10-05T10:00:00Z", billedTo: payerId });
    const held = await job({ completedAt: "2026-10-06T10:00:00Z", billedTo: payerId });
    const disputed = await job({ completedAt: "2026-10-07T10:00:00Z", billedTo: payerId });
    const nowhere = await job({ completedAt: "2026-10-08T10:00:00Z", billedTo: payerId });
    await holds.placeHold({ subjectType: "job", subjectId: held.id, source: "admin", reason: "Query from the agency", by: fx.adminUserId });
    await q(`update job set price_total_pence = 9900 where id = $1`, [disputed.id]);
    await q(`update job set property_snapshot = '{"postcode":"WV1 1AA"}'::jsonb where id = $1`, [nowhere.id]);

    const [period] = (await monthly.monthlyBillingOverview()).periods;
    assert.deepEqual(period.eligible.map((j) => j.jobId), [fine.id]);
    assert.deepEqual(period.heldBack.map((j) => j.jobId).sort(), [held.id, disputed.id, nowhere.id].sort());
    assert.match(period.heldBack.map((j) => j.reason).join(" "), /Billing hold: Query from the agency/);
    assert.deepEqual((await load(await draftFor("2026-10"))).lines.map((l) => l.jobId), [fine.id]);
  });

  test("a large portfolio continues over several pages: every job once, one total", async () => {
    const made = [];
    for (let i = 0; i < 45; i += 1) made.push(await job({ completedAt: `2026-10-${String((i % 28) + 1).padStart(2, "0")}T10:00:00Z`, billedTo: payerId }));
    const id = await draftFor("2026-10");
    await issued(id);

    const invoice = await load(id);
    assert.equal(invoice.lines.length, 45);
    assert.equal(invoice.totalPence, 45 * 4500);
    const { text, svg, warnings } = await preview(id);
    assert.deepEqual(warnings, []);
    const pages = svg.split("<svg").length - 1;
    assert.ok(pages >= 4, `${pages} pages`);
    for (const j of made) assert.equal(text.split(j.reference).length - 1, 1, j.reference);
    assert.equal((text.match(/Total \(£\):/g) ?? []).length, 1);
    assert.match(text, /£2,025\.00/);
    const document = await readDocumentFor(agency(fx.organisationId), invoice.documentId!);
    assert.ok(document.ok);
    assert.match(Buffer.from(document.bytes).toString("latin1"), new RegExp(`/Count ${pages}\\b`));
  });
});

describe("review, issue and the due date", () => {
  test("issuing needs the review of exactly what is on the draft, and the system can never do it", async () => {
    await job({ completedAt: "2026-10-05T10:00:00Z", billedTo: payerId });
    const other = await job({ completedAt: "2026-10-06T10:00:00Z", billedTo: payerId });
    const id = await draftFor("2026-10");

    for (const reviewed of [undefined, "", "yes"]) {
      const refused = await invoicesLib.issueInvoice({ session: admin(), invoiceId: id, reviewed });
      assert.equal(refused.ok, false, String(reviewed));
    }
    const seen = (await preview(id)).reviewToken!;
    const system = await invoicesLib.issueInvoiceAs(invoicesLib.SYSTEM_ACTOR, id, seen);
    assert.ok(!system.ok && /by the office/.test(system.error));

    // The draft changes after it was reviewed.
    assert.ok((await monthly.removeJobFromMonthlyDraft({ session: admin(), invoiceId: id, jobId: other.id })).ok);
    const stale = await invoicesLib.issueInvoice({ session: admin(), invoiceId: id, reviewed: seen });
    assert.ok(!stale.ok && /changed since you reviewed/.test(stale.error), JSON.stringify(stale));
    assert.ok((await monthly.saveMonthlyBillingAddress({ session: admin(), invoiceId: id, billingAddressText: "9 New Road", billingPostcode: "wv4 4dd" })).ok);
    assert.equal(await count("invoice where number is not null"), 0, "no number was drawn by any refusal");
    await issued(id);
    assert.equal((await load(id)).totalPence, 4500);
  });

  test("changes to the jobs after drafting stop the issue until the draft is rebuilt", async () => {
    const a = await job({ completedAt: "2026-10-05T10:00:00Z", billedTo: payerId });
    await job({ completedAt: "2026-10-06T10:00:00Z", billedTo: payerId });
    const id = await draftFor("2026-10");
    const blocked = async (pattern: RegExp) => {
      const result = await issue(id);
      assert.ok(!result.ok && pattern.test(result.error), JSON.stringify(result));
    };

    await holds.placeHold({ subjectType: "organisation", subjectId: fx.organisationId, source: "admin", reason: "Hold all", by: fx.adminUserId });
    await blocked(/billing hold/);
    await q(`update billing_hold set released_at = now()`);

    await q(`update job set property_snapshot = jsonb_set(property_snapshot, '{street}', '"Corrected Street"') where id = $1`, [a.id]);
    await blocked(/has changed since the draft/);
    await q(`update job set property_snapshot = jsonb_set(property_snapshot, '{street}', $2::jsonb) where id = $1`, [
      a.id,
      JSON.stringify(a.address.split(", ")[1]),
    ]);

    await q(`update job set billing_customer_id = customer_id where id = $1`, [a.id]);
    await blocked(/no longer belongs/);
    await q(`update job set billing_customer_id = $2 where id = $1`, [a.id, payerId]);

    await q(`update agent_organisation set billing_cycle = 'per_job'`);
    await blocked(/no longer set to monthly/);
    await q(`update agent_organisation set billing_cycle = 'monthly' where id = $1`, [fx.organisationId]);

    assert.equal((await load(id)).status, "draft");
    await issued(id);
  });

  test("a draft cannot be issued before its month has ended", async () => {
    await job({ completedAt: "2999-01-10T10:00:00Z", billedTo: payerId });
    const made = await prepare("2999-01", fx.organisationId, payerId, new Date("2999-02-01T00:00:00Z"));
    assert.ok(made.ok && made.invoiceId);
    const result = await issue(made.invoiceId);
    assert.ok(!result.ok && /January 2999 has not ended/.test(result.error), JSON.stringify(result));
  });

  test("a missing billing address or payment details blocks issue; configured terms and days are not needed", async () => {
    await job({ completedAt: "2026-10-05T10:00:00Z", billedTo: payerId });
    await q(`update customer set billing_address_lines = null, billing_postcode = null where id = $1`, [payerId]);
    await setting("invoice.terms", {});
    const id = await draftFor("2026-10");
    const blockers = (await preview(id)).blockers;
    assert.deepEqual(blockers.map((b) => b.code), ["no_billing_address", "configuration"]);
    assert.deepEqual(blockers[1].fields, ["paymentInstructions"]);
    assert.equal((await issue(id)).ok, false);
  });

  for (const [when, issuedOn, dueOn] of [
    ["2026-06-30T23:30:00Z", "2026-07-01", "2026-07-15"], // already 1 July in London
    ["2026-12-24T12:00:00Z", "2026-12-24", "2027-01-07"],
    ["2026-10-20T12:00:00Z", "2026-10-20", "2026-11-03"], // across the October clock change
  ] as const) {
    test(`issued ${when}: dated ${issuedOn} and due ${dueOn}, fourteen days later, shown exactly`, async () => {
      await job({ completedAt: "2026-05-05T10:00:00Z", billedTo: payerId });
      // Configured days of 30 must not apply to a monthly invoice.
      await setting("invoice.terms", { paymentTerms: "Other terms", paymentDueDays: 30, paymentInstructions: "Fictional." });
      const id = await draftFor("2026-05");
      mock.timers.enable({ apis: ["Date"], now: new Date(when) });
      try {
        const draftText = (await preview(id)).text;
        const printed = (iso: string) => iso.split("-").reverse().join("/");
        assert.ok(draftText.includes(printed(dueOn)), "the draft shows the date it would be due");
        await issued(id);
        const invoice = await load(id);
        assert.equal(invoice.dueDate, dueOn);
        const text = (await preview(id)).text;
        assert.match(text, new RegExp(`Date: ${printed(issuedOn)} Due: ${printed(dueOn)}`));
        assert.doesNotMatch(text, /Other terms/);
      } finally {
        mock.timers.reset();
      }
    });
  }
});

describe("no job is billed twice", () => {
  test("pressing prepare again opens the same draft; after issue there is nothing left", async () => {
    await job({ completedAt: "2026-10-05T10:00:00Z", billedTo: payerId });
    const first = await draftFor("2026-10");
    assert.equal(await draftFor("2026-10"), first);
    await issued(first);
    const again = await prepare("2026-10");
    assert.ok(!again.ok && /nothing to invoice/i.test(again.error));
    assert.equal(await count("invoice"), 1);
    assert.equal((await monthly.monthlyBillingOverview()).periods.length, 0);
    assert.equal(await invoicesLib.countJobsAwaitingInvoice(), 0);
  });

  test("a job already invoiced on its own is left out, as a draft or issued; voiding that invoice returns it", async () => {
    await payer.setBillingCycle(fx.organisationId, "per_job");
    const drafted = await job({ completedAt: "2026-10-05T10:00:00Z", billedTo: payerId });
    const sent = await job({ completedAt: "2026-10-06T10:00:00Z", billedTo: payerId });
    const fresh = await job({ completedAt: "2026-10-07T10:00:00Z", billedTo: payerId });
    await setting("invoice.terms", { paymentTerms: "Per job", paymentDueDays: 7, paymentInstructions: "Fictional." });
    assert.ok((await invoicesLib.createInvoiceDraft({ session: admin(), jobId: drafted.id })).ok);
    const single = await invoicesLib.createInvoiceDraft({ session: admin(), jobId: sent.id });
    assert.ok(single.ok && single.invoiceId);
    assert.ok((await invoicesLib.issueInvoice({ session: admin(), invoiceId: single.invoiceId })).ok);
    await payer.setBillingCycle(fx.organisationId, "monthly");

    const [period] = (await monthly.monthlyBillingOverview()).periods;
    assert.deepEqual(period.eligible.map((j) => j.jobId), [fresh.id]);
    assert.deepEqual(period.heldBack.map((j) => j.jobId), [drafted.id], "the draft is pointed out; the issued one is simply billed");
    const first = await draftFor("2026-10");
    assert.deepEqual(await claimsOf(first), [fresh.id]);
    await issued(first);

    assert.ok((await invoicesLib.voidInvoice({ session: admin(), invoiceId: single.invoiceId, reason: "Raised in error" })).ok);
    assert.deepEqual((await load(await draftFor("2026-10"))).lines.map((l) => l.jobId), [sent.id]);
  });

  test("an invoice written without a claim, by the previous build, still keeps its job off", async () => {
    await payer.setBillingCycle(fx.organisationId, "per_job");
    const billed = await job({ completedAt: "2026-10-05T10:00:00Z", billedTo: payerId });
    assert.ok((await invoicesLib.createInvoiceDraft({ session: admin(), jobId: billed.id })).ok);
    await q(`delete from invoice_job`);
    await q(`update invoice set status = 'issued'`);
    await payer.setBillingCycle(fx.organisationId, "monthly");
    assert.equal((await prepare("2026-10")).ok, false);
    await payer.setBillingCycle(fx.organisationId, "per_job");
    assert.equal((await invoicesLib.createInvoiceDraft({ session: admin(), jobId: billed.id })).ok, false);
    assert.equal(await count("invoice"), 1);
  });

  test("a monthly-billed job cannot be raised on its own, before or after it is on a monthly invoice", async () => {
    const j = await job({ completedAt: "2026-10-05T10:00:00Z", billedTo: payerId });
    const before = await invoicesLib.createInvoiceDraft({ session: admin(), jobId: j.id });
    assert.ok(!before.ok && /billed monthly/.test(before.error));
    const id = await draftFor("2026-10");
    await issued(id);
    await payer.setBillingCycle(fx.organisationId, "per_job");
    const after = await invoicesLib.createInvoiceDraft({ session: admin(), jobId: j.id });
    assert.ok(!after.ok && /already has an invoice/.test(after.error), JSON.stringify(after));
    assert.deepEqual((await invoicesLib.listJobInvoices(j.id)).map((i) => i.id), [id], "the job page finds the monthly invoice");
    // The database itself refuses a second claim.
    await assert.rejects(q(`insert into invoice_job (job_id, invoice_id) values ($1, $2)`, [j.id, id]), /invoice_job_pkey/);
  });

  test("taking a job off, discarding and voiding release it, and only then", async () => {
    const a = await job({ completedAt: "2026-10-05T10:00:00Z", billedTo: payerId });
    const b = await job({ completedAt: "2026-10-06T10:00:00Z", billedTo: payerId });
    const id = await draftFor("2026-10");
    assert.ok((await monthly.removeJobFromMonthlyDraft({ session: admin(), invoiceId: id, jobId: b.id })).ok);
    assert.deepEqual(await claimsOf(id), [a.id]);
    const last = await monthly.removeJobFromMonthlyDraft({ session: admin(), invoiceId: id, jobId: a.id });
    assert.ok(!last.ok && /Discard the draft/.test(last.error));
    assert.ok((await invoicesLib.discardInvoiceDraft({ session: admin(), invoiceId: id })).ok);
    assert.equal(await count("invoice_job"), 0);
    assert.equal(await count("invoice_line"), 0);

    const rebuilt = await draftFor("2026-10");
    await issued(rebuilt);
    assert.equal((await claimsOf(rebuilt)).length, 2);
    assert.ok((await invoicesLib.voidInvoice({ session: admin(), invoiceId: rebuilt, reason: "Wrong period" })).ok);
    assert.equal(await count("invoice_job"), 0);
    assert.equal(await count("activity where kind = 'invoice.voided' and job_id = any($1::uuid[])", [[a.id, b.id]]), 2);
    assert.equal((await invoicesLib.voidInvoice({ session: admin(), invoiceId: rebuilt, reason: "Again, please" })).ok, false);
    const replacement = await draftFor("2026-10");
    await issued(replacement);
    const numbers = (await q<{ number: string }>(`select number from invoice order by number`)).map((r) => r.number);
    assert.equal(new Set(numbers).size, 2, "the voided number is kept and not reused");
    assert.equal((await load(rebuilt)).lines.length, 2, "the voided invoice keeps its items");
  });

  test("a job left out of an issued month is offered again for that month, on a further invoice", async () => {
    await job({ completedAt: "2026-10-05T10:00:00Z", billedTo: payerId });
    const late = await job({ completedAt: "2026-10-06T10:00:00Z", billedTo: payerId });
    const id = await draftFor("2026-10");
    assert.ok((await monthly.removeJobFromMonthlyDraft({ session: admin(), invoiceId: id, jobId: late.id })).ok);
    await issued(id);
    const further = await load(await draftFor("2026-10"));
    assert.notEqual(further.id, id);
    assert.deepEqual(further.lines.map((l) => l.jobId), [late.id]);
    assert.equal(further.periodStart, "2026-10-01");
  });
});

describe("two things at once", () => {
  beforeEach(async () => {
    await job({ completedAt: "2026-10-05T10:00:00Z", billedTo: payerId });
    await job({ completedAt: "2026-10-06T10:00:00Z", billedTo: payerId });
  });
  const jobIds = async () => (await q<{ id: string }>(`select id from job where billing_customer_id = $1 order by completed_at`, [payerId])).map((r) => r.id);

  test("two preparations of one month make one draft", async () => {
    const held = await heldBeforeWrite(() => prepare("2026-10"));
    const quick = await prepare("2026-10");
    const slow = await held.finish();
    assert.ok(quick.ok && slow.ok, JSON.stringify([quick, slow]));
    assert.equal(slow.invoiceId, quick.invoiceId);
    assert.equal(await count("invoice"), 1);
    assert.equal(await count("invoice_line"), 2);
    assert.equal(await count("invoice_job"), 2);
  });

  test("truly simultaneous presses also make one draft", async () => {
    const [a, b] = await Promise.all([prepare("2026-10"), contexts.run({ connection: second }, () => prepare("2026-10"))]);
    assert.ok(a.ok && b.ok, JSON.stringify([a, b]));
    assert.equal(a.invoiceId, b.invoiceId);
    assert.equal(await count("invoice"), 1);
    assert.equal(await count("invoice_job"), 2);
  });

  test("a single-job invoice and a monthly one racing for a job: whichever writes second is refused whole", async () => {
    const [first] = await jobIds();
    // The single-job request read the agency before it went monthly, and writes after the monthly draft exists.
    await payer.setBillingCycle(fx.organisationId, "per_job");
    const single = await heldBeforeWrite(() => invoicesLib.createInvoiceDraft({ session: admin(), jobId: first }));
    await payer.setBillingCycle(fx.organisationId, "monthly");
    const id = await draftFor("2026-10");
    const refused = await single.finish();
    assert.ok(!refused.ok && /already has an invoice/.test(refused.error), JSON.stringify(refused));
    assert.equal(await count("invoice"), 1);
    assert.equal((await claimsOf(id)).length, 2);

    // And the other way round.
    assert.ok((await invoicesLib.discardInvoiceDraft({ session: admin(), invoiceId: id })).ok);
    const slow = await heldBeforeWrite(() => prepare("2026-10"));
    await payer.setBillingCycle(fx.organisationId, "per_job");
    assert.ok((await invoicesLib.createInvoiceDraft({ session: admin(), jobId: first })).ok);
    const lost = await slow.finish();
    assert.ok(!lost.ok && /Nothing was recorded/.test(lost.error), JSON.stringify(lost));
    assert.equal(await count("invoice"), 1, "no half-made monthly draft");
    assert.equal(await count("invoice_line where job_id = $1", [first]), 1);
  });

  test("two issues of one draft: one invoice, one document, one honest refusal", async () => {
    const id = await draftFor("2026-10");
    const reviewed = (await preview(id)).reviewToken;
    const held = await heldBeforeWrite(() => invoicesLib.issueInvoice({ session: admin(), invoiceId: id, reviewed }));
    const quick = await invoicesLib.issueInvoice({ session: admin(), invoiceId: id, reviewed });
    const slow = await held.finish();
    assert.ok(quick.ok, JSON.stringify(quick));
    assert.equal(slow.ok, false, JSON.stringify(slow));
    assert.equal(await count("document where kind = 'invoice'"), 1);
    assert.equal(await count("activity where kind = 'invoice.issued'"), 2, "one per job, once");
    assert.equal(await count("invoice where status = 'issued'"), 1);
  });

  test("a job taken off while the draft is being issued stops that issue", async () => {
    const [, other] = await jobIds();
    const id = await draftFor("2026-10");
    const reviewed = (await preview(id)).reviewToken;
    const held = await heldBeforeWrite(() => invoicesLib.issueInvoice({ session: admin(), invoiceId: id, reviewed }));
    assert.ok((await monthly.removeJobFromMonthlyDraft({ session: admin(), invoiceId: id, jobId: other })).ok);
    assert.equal((await held.finish()).ok, false);
    const invoice = await load(id);
    assert.deepEqual([invoice.status, invoice.documentId, invoice.lines.length, invoice.totalPence], ["draft", null, 1, 4500]);
    assert.equal(await count("document where kind = 'invoice'"), 0);
    await issued(id);
  });

  test("a removal or a discard that arrives after the issue changes nothing", async () => {
    const [, other] = await jobIds();
    const id = await draftFor("2026-10");
    const removal = await heldBeforeWrite(() => monthly.removeJobFromMonthlyDraft({ session: admin(), invoiceId: id, jobId: other }));
    await issued(id);
    assert.equal((await removal.finish()).ok, false);
    assert.equal((await invoicesLib.discardInvoiceDraft({ session: admin(), invoiceId: id })).ok, false);
    const invoice = await load(id);
    assert.deepEqual([invoice.status, invoice.lines.length, invoice.totalPence, (await claimsOf(id)).length], ["issued", 2, 9000, 2]);
  });

  test("single-job invoices get the same protection: an edit overtaken by the issue is refused, and the reverse", async () => {
    await payer.setBillingCycle(fx.organisationId, "per_job");
    await setting("invoice.terms", { paymentTerms: "Per job", paymentDueDays: 7, paymentInstructions: "Fictional." });
    const [first, other] = await jobIds();
    const edit = (invoiceId: string) =>
      invoicesLib.updateInvoiceDraft({
        session: admin(), invoiceId, lines: [{ description: "Changed", quantity: "1", unitPrice: "99.00", jobId: other }],
        payerId, billingAddressText: "5 Agency Road", billingPostcode: "WV2 2BB",
      });
    const one = await invoicesLib.createInvoiceDraft({ session: admin(), jobId: first });
    assert.ok(one.ok && one.invoiceId);
    const late = await heldBeforeWrite(() => edit(one.invoiceId!));
    assert.ok((await invoicesLib.issueInvoice({ session: admin(), invoiceId: one.invoiceId })).ok);
    assert.equal((await late.finish()).ok, false);
    assert.deepEqual([(await load(one.invoiceId)).totalPence, (await load(one.invoiceId)).lines[0].jobId], [4500, first]);

    assert.ok((await invoicesLib.voidInvoice({ session: admin(), invoiceId: one.invoiceId, reason: "Test again" })).ok);
    const two = await invoicesLib.createInvoiceDraft({ session: admin(), jobId: first });
    assert.ok(two.ok && two.invoiceId);
    const slowIssue = await heldBeforeWrite(() => invoicesLib.issueInvoice({ session: admin(), invoiceId: two.invoiceId! }));
    assert.ok((await edit(two.invoiceId)).ok);
    assert.equal((await slowIssue.finish()).ok, false);
    const after = await load(two.invoiceId);
    assert.deepEqual([after.status, after.totalPence], ["draft", 9900]);
    assert.equal(after.lines[0].jobId, first, "a line cannot be pointed at another job");
  });
});

describe("an issued monthly invoice does not change", () => {
  test("later edits to property, job, price, agency, payer, landlord, settings and billing setup alter no screen and no byte", async () => {
    const j = await job({ completedAt: "2026-10-05T10:00:00Z", billedTo: payerId });
    await job({ completedAt: "2026-10-06T10:00:00Z", billedTo: payerId, extraAppliances: 1 });
    const id = await draftFor("2026-10");
    await issued(id);

    const scope = agency(fx.organisationId);
    const view = async () => {
      const invoice = await invoicesLib.loadInvoice(scope, id);
      assert.ok(invoice);
      const { organisationName, payerEmail, ...frozen } = invoice;
      void organisationName; // the agency's name as a label on the office screen, not part of the invoice
      void payerEmail; // today's address for correspondence, labelled so
      const document = await readDocumentFor(scope, invoice.documentId!);
      assert.ok(document.ok);
      return {
        frozen: JSON.stringify(frozen),
        listed: JSON.stringify((await invoicesLib.listInvoices(scope)).map((row) => ({ ...row, organisationName: null }))),
        preview: (await preview(id)).svg,
        pdf: createHash("sha256").update(document.bytes).digest("hex"),
      };
    };
    const before = await view();

    await q(`update property set house_or_name = 'CHANGED', street = 'Changed Street', postcode = 'ZZ9 9ZZ' where id = $1`, [j.propertyId]);
    await q(`update job set price_total_pence = 99999, price_snapshot = '{}'::jsonb, property_snapshot = '{}'::jsonb, completed_at = now() where id = $1`, [j.id]);
    await q(`update agent_organisation set name = 'CHANGED Agency', legal_name = 'CHANGED Ltd', billing_line1 = 'Changed', billing_postcode = 'ZZ9 9ZZ', billing_cycle = 'per_job', invoice_payer = 'landlord' where id = $1`, [fx.organisationId]);
    await q(`update customer set name = 'CHANGED Payer', company = 'CHANGED Co', email = 'changed@fixture.example.invalid', billing_address_lines = '["Changed"]'::jsonb, billing_postcode = 'ZZ9 9ZZ' where agent_organisation_id = $1`, [fx.organisationId]);
    await setting("business.identity", identity("CHANGED ISSUER LTD"));
    await setting("invoice.terms", { paymentTerms: "CHANGED", paymentDueDays: 90, paymentInstructions: "CHANGED ACCOUNT" });

    const after = await view();
    assert.deepEqual(after, before);
    assert.doesNotMatch(after.preview, /CHANGED|ZZ9/);

    for (const attempt of [
      invoicesLib.updateInvoiceDraft({ session: admin(), invoiceId: id, lines: [{ description: "x", quantity: "1", unitPrice: "1.00" }], payerId, billingAddressText: "x", billingPostcode: "WV1 1AA" }),
      monthly.removeJobFromMonthlyDraft({ session: admin(), invoiceId: id, jobId: j.id }),
      monthly.saveMonthlyBillingAddress({ session: admin(), invoiceId: id, billingAddressText: "x", billingPostcode: "WV1 1AA" }),
      invoicesLib.discardInvoiceDraft({ session: admin(), invoiceId: id }),
      invoicesLib.issueInvoice({ session: admin(), invoiceId: id }),
    ]) {
      assert.equal((await attempt).ok, false);
    }
    assert.deepEqual(await view(), before);
    assert.ok((await invoicesLib.markInvoicePaid({ session: admin(), invoiceId: id, paidOn: "2026-11-20", note: null })).ok);
    assert.equal((await load(id)).totalPence, 10500);
  });
});

describe("agencies see their own, and only what is issued", () => {
  test("two agencies on monthly billing: separate invoices, no way into the other's list, page or PDF", async () => {
    const rivalPayer = await monthlyAgency(fx.otherOrganisationId);
    const mine = await job({ completedAt: "2026-10-05T10:00:00Z", billedTo: payerId });
    const theirs = await job({ completedAt: "2026-10-05T10:00:00Z", billedTo: rivalPayer, organisationId: fx.otherOrganisationId });
    const a = await draftFor("2026-10");
    const b = await draftFor("2026-10", fx.otherOrganisationId, rivalPayer);
    assert.deepEqual([await claimsOf(a), await claimsOf(b)], [[mine.id], [theirs.id]]);
    const scopeA = agency(fx.organisationId);
    const scopeB = agency(fx.otherOrganisationId);

    // A draft is nobody's but the office's.
    assert.equal(await invoicesLib.loadInvoice(scopeA, a), null);
    assert.deepEqual(await invoicesLib.listInvoices(scopeA), []);

    await issued(a);
    await issued(b);
    for (const [own, other, ownId, otherId, ownJob, otherJob] of [
      [scopeA, scopeB, a, b, mine, theirs],
      [scopeB, scopeA, b, a, theirs, mine],
    ] as const) {
      assert.deepEqual((await invoicesLib.listInvoices(own)).map((i) => i.id), [ownId]);
      const invoice = await invoicesLib.loadInvoice(own, ownId);
      assert.ok(invoice && invoice.lines[0].description.includes(ownJob.reference));
      assert.ok(!JSON.stringify(invoice).includes(otherJob.reference));
      assert.equal((await readDocumentFor(own, invoice.documentId!)).ok, true);
      assert.equal(await invoicesLib.loadInvoice(own, otherId), null);
      assert.equal((await readDocumentFor(other, invoice.documentId!)).ok, false);
    }

    const { documentId } = (await load(a)) as { documentId: string };
    const engineer = { kind: "assigned", userId: fx.engineerUserId } as never;
    assert.equal((await readDocumentFor(engineer, documentId)).ok, false);
    assert.equal(await invoicesLib.loadInvoice(engineer, a), null);

    // A document that disagrees with its invoice about the agency opens for neither.
    await q(`update document set agent_organisation_id = $2 where id = $1`, [documentId, fx.otherOrganisationId]);
    assert.equal((await readDocumentFor(scopeA, documentId)).ok, false);
    assert.equal((await readDocumentFor(scopeB, documentId)).ok, false);
    await q(`update document set agent_organisation_id = $2 where id = $1`, [documentId, fx.organisationId]);

    assert.ok((await invoicesLib.voidInvoice({ session: admin(), invoiceId: a, reason: "Withdrawn" })).ok);
    assert.equal((await readDocumentFor(scopeA, documentId)).ok, false, "a voided invoice is withdrawn from the portal");
  });
});

describe("nothing happens on its own, and single-job billing is unchanged", () => {
  async function automationOn() {
    await setting("billing_automation", {
      agency: { enabled: true, enabledSince: "2020-01-01T00:00:00Z", terms: {}, reminderOffsetsDays: [1], remindersSince: "2020-01-01T00:00:00Z" },
      direct: { enabled: false },
    });
    await setting("invoice.terms", { paymentTerms: "Per job", paymentDueDays: 7, paymentInstructions: "Fictional." });
  }

  test("automatic invoicing skips monthly jobs and still invoices the same agency's landlord-paid job", async () => {
    await automationOn();
    const monthlyJob = await job({ completedAt: "2026-10-05T10:00:00Z", billedTo: payerId });
    const landlordJob = await job({ completedAt: "2026-10-06T10:00:00Z", billedTo: "landlord" });
    await q(`update customer set billing_address_lines = '["1 Landlord Way"]'::jsonb, billing_postcode = 'WV1 1AA' where id = $1`, [landlordJob.landlordId]);

    assert.deepEqual(await automation.autoInvoiceJob(monthlyJob.id, "completion"), { status: "skipped", reason: "billed_monthly" });
    const sweep = await automation.runBillingSweep();
    assert.equal(sweep.considered, 1, "the monthly job is not even picked up");
    assert.equal(sweep.invoiced, 1);
    assert.deepEqual(await automation.listOlderJobs(), []);

    const rows = await q<{ primary_job_id: string; status: string; period_start: string | null; billing_customer_id: string }>(
      `select primary_job_id, status, period_start, billing_customer_id from invoice`,
    );
    assert.deepEqual(rows, [{ primary_job_id: landlordJob.id, status: "issued", period_start: null, billing_customer_id: landlordJob.landlordId }]);
    assert.equal(await count("invoice_job where job_id = $1", [landlordJob.id]), 1);
    assert.equal(await count("billing_attention where resolved_at is null"), 0);
  });

  test("after the agency goes back to per job, automatic invoicing leaves a monthly-billed job alone", async () => {
    await automationOn();
    const j = await job({ completedAt: "2026-10-05T10:00:00Z", billedTo: payerId });
    const id = await draftFor("2026-10");
    await issued(id);
    await payer.setBillingCycle(fx.organisationId, "per_job");
    assert.deepEqual(await automation.autoInvoiceJob(j.id, "completion"), { status: "skipped", reason: "already_invoiced" });
    assert.equal((await automation.runBillingSweep()).considered, 0);
    assert.equal(await count("invoice"), 1);
  });

  test("no monthly invoice is issued, emailed or reminded by anything automatic, and none can be queued by hand", async () => {
    await automationOn();
    await job({ completedAt: "2026-10-05T10:00:00Z", billedTo: payerId });
    const id = await draftFor("2026-10");
    await automation.runBillingSweep();
    assert.equal((await load(id)).status, "draft");
    await issued(id);
    await q(`update invoice set due_date = '2026-01-01'`);
    assert.equal((await reminders.scheduleInvoiceReminders()).queued, 0);
    const queued = await delivery.queueInvoiceEmail({ session: admin(), invoiceId: id, recipients: ["customer", "agent"] });
    assert.ok(!queued.ok && /not emailed from the app/.test(queued.error), JSON.stringify(queued));
    const again = await delivery.requeueInvoiceEmail({ session: admin(), invoiceId: id, recipient: "agent" });
    assert.ok(!again.ok && /not emailed from the app/.test(again.error));
    assert.equal(await count("outbound_email"), 0);
  });

  test("monthly billing can only be switched on for an agency that is invoiced itself", async () => {
    assert.deepEqual(await payer.setBillingCycle(fx.otherOrganisationId, "monthly"), { status: "agency_not_payer" });
    assert.equal((await q<{ billing_cycle: string }>(`select billing_cycle from agent_organisation where id = $1`, [fx.otherOrganisationId]))[0].billing_cycle, "per_job");
  });
});
