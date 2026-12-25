process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";
process.env.BSCJ_DOCUMENT_STORE = "local";
process.env.BSCJ_DOCUMENT_DIR ??= "/tmp";

import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { writeFileSync } from "node:fs";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

/**
 * Charging approved further work, against a real database.
 *
 * What these protect: only work that was approved and done is charged, at the approved figure, on one live invoice;
 * an issued invoice never gains or loses any; and nothing is issued automatically over it.
 */

const { setDbForTesting } = await import("../../src/lib/db/client");
const inv = await import("../../src/lib/invoices/invoices");
const fw = await import("../../src/lib/invoices/further-work");
const monthly = await import("../../src/lib/invoices/monthly");
const remedialLib = await import("../../src/lib/jobs/remedial-actions");
const corrections = await import("../../src/lib/invoices/address-corrections");
const automation = await import("../../src/lib/billing/automation");
const payer = await import("../../src/lib/billing/invoice-payer");
const { completeWork } = await import("../../src/lib/jobs/work-actions");
const { NotPermittedError } = await import("../../src/lib/auth/roles");
const { readDocumentFor } = await import("../../src/lib/documents/certificates");

type Gate = { arrived: () => void; released: Promise<void> };
type Context = { connection: Connection; gate?: Gate };
let conn: Connection;
let second: Connection;
let fx: Fixture;
const contexts = new AsyncLocalStorage<Context>();
/** Each request context has its own connection; a gate holds that request just before its next transaction. */
const routed = new Proxy({}, {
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
});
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

const q = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => conn.client.query(sql, params).then((r) => r.rows as T[]);
const setting = (key: string, value: unknown) =>
  q(`insert into business_setting (key, value) values ($1, $2::jsonb) on conflict (key) do update set value = excluded.value`, [key, JSON.stringify(value)]);
const session = (role: string, id: string, scope: unknown) => ({ user: { id, email: `${role}@fixture.example.invalid`, role }, scope }) as never;
const admin = () => session("admin", fx.adminUserId, { kind: "all" });
const engineer = () => session("engineer", fx.engineerUserId, { kind: "assigned", userId: fx.engineerUserId });
const agent = () => session("agent_owner", fx.agentUserId, { kind: "organisation", organisationId: fx.organisationId });

const SNAPSHOT = { version: 1, productId: "cp12", unitPricePence: 4500, listPricePence: 4500, extraAppliances: 0, extraAppliancePence: 0, extraChargePence: 0, source: "list", totalPence: 4500 };

beforeEach(async () => {
  await reset(conn);
  fx = await seed(conn);
  await setting("business.identity", {
    displayName: "FICTIONAL ISSUER LTD", legalName: "FICTIONAL ISSUER LTD", companyNumber: "00000000", addressLines: ["1 Fixture Way", "Wolverhampton"],
    postcode: "WV1 1AA", email: "fixture@fixture.example.invalid", footerText: "Fictional. Not a real invoice.",
  });
  await setting("invoice.terms", { paymentTerms: "Fictional terms", paymentDueDays: 14, paymentInstructions: "Fictional instructions. Pay nobody." });
  await q(`update customer set billing_address_lines = '["1 Landlord Way","Wolverhampton"]'::jsonb, billing_postcode = 'WV1 1AA' where id = $1`, [fx.landlordId]);
  await finishJob(fx.jobId);
});

async function finishJob(id: string, completedAt = "2026-10-12T10:00:00Z") {
  await q(
    `update job set lifecycle_status = 'completed', completed_at = $2, assigned_engineer_id = $3, price_snapshot = $4::jsonb,
            property_snapshot = '{"houseOrName":"7","street":"Fixture Road","town":"Wolverhampton","postcode":"WV1 1AA"}'::jsonb where id = $1`,
    [id, completedAt, fx.engineerUserId, JSON.stringify(SNAPSHOT)],
  );
}
/** Another finished job for the same agency and payer. */
async function anotherJob(reference: string, billedTo = fx.landlordId) {
  const [row] = await q<{ id: string }>(
    `insert into job (reference, idempotency_key, agent_organisation_id, customer_id, billing_customer_id, property_id, product_id, source,
        scheduling_method, lifecycle_status, appliance_count, price_total_pence, customer_snapshot, property_snapshot, price_snapshot)
     select $1, $1, agent_organisation_id, customer_id, $3, property_id, product_id, source, scheduling_method, 'in_progress', 1, 4500,
            customer_snapshot, property_snapshot, price_snapshot from job where id = $2 returning id`,
    [reference, fx.jobId, billedTo],
  );
  await finishJob(row!.id, "2026-10-13T10:00:00Z");
  return row!.id;
}

/** An item in one state, written as the screens leave it. */
async function item(over: { jobId?: string; status?: string; pence?: number | null; onVisit?: boolean; approved?: boolean; reason?: string | null; description?: string; doneAt?: string | null; payerAgreed?: boolean } = {}) {
  const status = over.status ?? "completed";
  const approved = over.approved ?? (status === "approved" || (status === "completed" && !over.onVisit));
  const [row] = await q<{ id: string }>(
    `insert into remedial (job_id, property_id, agent_organisation_id, description, notes, estimated_cost_pence, status, completed_on_visit,
        approved_by, approved_at, declined_reason, completed_at, completed_by, created_by)
     values ($1, $2, $3, $4, 'SECRETNOTES', $5, $6, $7, $8, $9, $10, $11, $12, $13) returning id`,
    [
      over.jobId ?? fx.jobId, fx.propertyId, fx.organisationId, over.description ?? "Replace flexi hose", over.pence === undefined ? 12050 : over.pence, status,
      over.onVisit ?? false, approved ? fx.agentUserId : null, approved ? "2026-10-10T09:00:00Z" : null, over.reason ?? null,
      over.doneAt === undefined ? "2026-10-11T09:00:00Z" : over.doneAt, fx.adminUserId, fx.engineerUserId,
    ],
  );
  if (approved && over.payerAgreed !== false) await payerAgreed(row!.id, over.jobId ?? fx.jobId, over.pence === undefined ? 12050 : over.pence);
  return row!.id;
}
/** The landlord pays for the seeded job and the agency approves its work, so the landlord's own agreement is on record unless a test is about its absence. */
const payerAgreed = (remedialId: string, jobId: string, pence: number | null, payerId = fx.landlordId) =>
  q(`insert into activity (job_id, kind, actor, detail) values ($1, 'remedial.payer_agreed', 'office', $2)`, [jobId, JSON.stringify({ remedialId, payerId, pence, basis: "payer", givenBy: "Lara", givenOn: "2026-10-10" })]);

const ok = <T extends { ok: boolean }>(result: T) => (assert.ok(result.ok, JSON.stringify(result)), result as Extract<T, { ok: true }>);
const refused = (result: { ok: boolean; error?: string }, pattern: RegExp) => {
  assert.equal(result.ok, false, JSON.stringify(result));
  assert.match(result.error ?? "", pattern);
};
const create = async (jobId = fx.jobId) => ok(await inv.createInvoiceDraft({ session: admin(), jobId })).invoiceId!;
const load = async (id: string) => (await inv.loadInvoice({ kind: "all" }, id))!;
const issue = (invoiceId: string) => inv.issueInvoice({ session: admin(), invoiceId });
const voided = (invoiceId: string) => inv.voidInvoice({ session: admin(), invoiceId, reason: "Synthetic reason" });
const add = (invoiceId: string, remedialId: string, as = admin()) => fw.addFurtherWork({ session: as, invoiceId, remedialId });
const takeOff = (invoiceId: string, remedialId: string, as = admin()) => fw.removeFurtherWork({ session: as, invoiceId, remedialId });
const claims = () => q<{ remedial_id: string; invoice_id: string }>(`select remedial_id, invoice_id from invoice_remedial order by created_at`);
const save = (invoiceId: string, lines: unknown[], as = admin()) =>
  inv.updateInvoiceDraft({ session: as, invoiceId, lines: lines as never, payerId: "", billingAddressText: "1 Landlord Way\nWolverhampton", billingPostcode: "WV1 1AA" });
const AGREED = (remedialId: string) => ({ session: admin(), remedialId, payerId: fx.landlordId as unknown, shownPence: "12050" as unknown, basis: "payer" as unknown, givenBy: "Lara Landlord" as unknown, givenOn: "2026-10-09" as unknown, evidence: "email of 9 October" as unknown, today: "2026-12-25" });
const agree = (remedialId: string, over: Record<string, unknown> = {}) => fw.recordPayerAgreement({ ...AGREED(remedialId), ...over });
const CP12 = { description: "Gas Safety Certificate", quantity: "1", unitPrice: "45.00" };

describe("a single-job draft", () => {
  test("found, approved, done and charged through the real steps, at the approved figure and nothing else", async () => {
    await q(`update job set lifecycle_status = 'in_progress', completed_at = null, complete_by_date = null, calendar_sync_state = 'not_required' where id = $1`, [fx.jobId]);
    const id = "11111111-1111-4111-8111-111111111111";
    ok(await remedialLib.recordRemedial({ session: engineer(), jobId: fx.jobId, itemId: id, description: "Replace flexi hose", notes: "SECRETNOTES", outcome: "further_work" }));
    ok(await remedialLib.setRemedialEstimate({ session: admin(), remedialId: id, pounds: "120.50" }));
    ok(await remedialLib.askAgency({ session: admin(), remedialId: id, shownPence: "12050" }));
    ok(await remedialLib.answerAsAgency({ session: agent(), remedialId: id, decision: "approved", shownPence: "12050" }));
    ok(await remedialLib.markRemedialDone({ session: admin(), remedialId: id }));
    const [row] = await q<{ completed_at: Date | null; completed_by: string }>(`select completed_at, completed_by from remedial where id = $1`, [id]);
    assert.ok(row!.completed_at);
    assert.equal(row!.completed_by, fx.adminUserId);
    ok(await completeWork({ session: engineer(), jobId: fx.jobId }));
    const waiting = (await remedialLib.officeRemedials({ kind: "all" }, fx.jobId))![0]!.billing!;
    assert.match(waiting.text, /no record that they agreed to pay/);
    ok(await agree(id));
    assert.match((await remedialLib.officeRemedials({ kind: "all" }, fx.jobId))![0]!.billing!.text, /goes on this job’s draft/);

    const invoice = await load(await create());
    assert.equal(invoice.quotedTotalPence, 4500, "the quote is the job's own price");
    assert.equal(invoice.totalPence, 16550);
    assert.deepEqual(invoice.lines.map((l) => [l.jobId, l.remedialId, l.quantity, l.totalPence]), [[fx.jobId, null, 1, 4500], [fx.jobId, id, 1, 12050]]);
    assert.doesNotMatch(JSON.stringify(invoice.lines), /SECRET/, "the engineer's notes never reach an invoice");
    assert.deepEqual(await claims(), [{ remedial_id: id, invoice_id: invoice.id }]);
    const [job] = await q<{ price_total_pence: number }>(`select price_total_pence from job where id = $1`, [fx.jobId]);
    assert.equal(job!.price_total_pence, 4500);

    const view = (await remedialLib.officeRemedials({ kind: "all" }, fx.jobId))![0]!;
    assert.match(view.billing!.text, /On the draft invoice/);
    assert.equal("billing" in (await remedialLib.agencyRemedials(fx.organisationId, fx.jobId))![0]!, false, "an agency is not told about drafts");
  });

  test("no other state is charged, and each has its reason", async () => {
    await item({ status: "recorded", pence: null });
    await item({ status: "recorded" });
    await item({ status: "awaiting_approval" });
    await item({ status: "approved" });
    await item({ status: "declined", reason: "No thanks", approved: true });
    await item({ status: "declined", approved: true });
    await item({ onVisit: true, pence: 4000 });
    await item({ approved: false });
    await item({ pence: null });
    const invoice = await load(await create());
    assert.equal(invoice.lines.length, 1);
    assert.equal(invoice.totalPence, 4500);
    assert.deepEqual(await claims(), []);
    const items = (await fw.furtherWorkForInvoice(admin(), [fx.jobId]))!;
    assert.equal(items.length, 9);
    for (const one of items) {
      assert.ok(!one.verdict.billable && one.verdict.reason);
      refused(await add(invoice.id, one.id), /cannot be charged here/);
    }
    assert.equal((await load(invoice.id)).totalPence, 4500);
  });

  test("two drafts at the same moment charge the work once", async () => {
    await item();
    const held = await heldBeforeWrite(() => inv.createInvoiceDraft({ session: admin(), jobId: fx.jobId }));
    await create();
    refused(await held.finish(), /already has an invoice/);
    assert.equal((await claims()).length, 1);
    assert.equal((await q(`select 1 from invoice_line where remedial_id is not null`)).length, 1);
  });

  test("taken off whole, shown as left off, and put back at the same figure", async () => {
    const id = await item();
    const invoiceId = await create();
    ok(await takeOff(invoiceId, id));
    assert.deepEqual(await claims(), []);
    assert.equal((await load(invoiceId)).totalPence, 4500);
    assert.match((await remedialLib.officeRemedials({ kind: "all" }, fx.jobId))![0]!.billing!.text, /Left off/);
    refused(await takeOff(invoiceId, id), /not on this draft/);

    // Somebody changed the draft between this request reading it and writing to it.
    const held = await heldBeforeWrite(() => add(invoiceId, id));
    ok(await save(invoiceId, [CP12]));
    refused(await held.finish(), /changed a moment ago/);
    assert.deepEqual(await claims(), []);

    ok(await add(invoiceId, id));
    ok(await add(invoiceId, id));
    assert.equal((await load(invoiceId)).totalPence, 16550);
    assert.equal((await claims()).length, 1);
  });

  test("editing the other lines leaves it exactly as it was, and a line that names it is refused", async () => {
    const id = await item();
    const invoiceId = await create();
    ok(await save(invoiceId, [CP12, { description: "Agreed credit", quantity: "1", unitPrice: "-5.00" }]));
    const after = await load(invoiceId);
    assert.deepEqual(after.lines.map((l) => [l.remedialId, l.totalPence]), [[null, 4500], [null, -500], [id, 12050]]);
    assert.equal(after.totalPence, 16050);
    refused(await save(invoiceId, [CP12, { description: "Replace flexi hose", quantity: "2", unitPrice: "1.00", remedialId: id }]), /could not be saved/);
    assert.equal((await load(invoiceId)).totalPence, 16050);
    const many = await save(invoiceId, Array.from({ length: 12 }, () => CP12));
    assert.ok(!many.ok && /at most 12 lines/.test(many.errors?.lines ?? ""));
  });

  test("a draft holds twelve lines; the rest are left off, not lost", async () => {
    for (let i = 0; i < 13; i += 1) await item({ description: `Work ${i}`, pence: 100 });
    const invoice = await load(await create());
    assert.equal(invoice.lines.length, 12);
    const left = (await fw.furtherWorkForInvoice(admin(), [fx.jobId]))!.filter((i) => !i.claim);
    assert.equal(left.length, 2);
    refused(await add(invoice.id, left[0]!.id), /most it takes/);
  });

  test("another job's work, and people who may not write invoices, are refused", async () => {
    const other = await item({ jobId: await anotherJob("BSCJ-OTHER1") });
    const mine = await item();
    const invoiceId = await create();
    refused(await add(invoiceId, other), /could not be found/);
    refused(await add(invoiceId, "not-an-id"), /could not be found/);
    for (const who of [agent(), engineer()]) {
      await assert.rejects(add(invoiceId, mine, who), NotPermittedError);
      await assert.rejects(takeOff(invoiceId, mine, who), NotPermittedError);
    }
    assert.equal(await inv.loadInvoice({ kind: "organisation", organisationId: fx.organisationId } as never, invoiceId), null, "a draft stays the office's");
    assert.equal((await claims()).length, 1);
  });
});

describe("the agency approved it and somebody else is paying", () => {
  const total = async (id: string) => (await load(id)).totalPence;

  test("held off the draft, with the reason; the booked service is still invoiced as it was", async () => {
    const id = await item({ payerAgreed: false });
    const invoiceId = await create();
    assert.equal(await total(invoiceId), 4500);
    assert.deepEqual(await claims(), []);
    refused(await add(invoiceId, id), /goes to .* no record that they agreed to pay/);
    ok(await issue(invoiceId));
    assert.equal(await total(invoiceId), 4500);
  });

  test("automatic invoicing leaves the job alone while it is unsettled", async () => {
    const on = { enabled: true, enabledSince: "2020-01-01T00:00:00.000Z", terms: {}, reminderOffsetsDays: [] };
    await setting("billing_automation", { direct: on, agency: on, directUsePropertyAddress: false });
    await item({ payerAgreed: false });
    assert.equal((await automation.runBillingSweep()).invoiced, 0);
    assert.equal((await q(`select 1 from invoice`)).length, 0);
  });

  test("recorded once, with who, when, how and where; then it can be charged at the approved figure", async () => {
    const id = await item({ payerAgreed: false });
    const invoiceId = await create();
    refused(await agree(id, { basis: "somebody said so" }), /what you were shown/);
    refused(await agree(id, { givenBy: " " }), /name/);
    refused(await agree(id, { givenOn: "2027-01-01" }), /future/);
    refused(await agree(id, { evidence: "" }), /where the evidence is/);
    refused(await agree(id, { shownPence: "1" }), /changed since/);
    refused(await agree(id, { payerId: "00000000-0000-4000-8000-000000000000" }), /changed since/);
    await assert.rejects(fw.recordPayerAgreement({ ...AGREED(id), session: agent() }), NotPermittedError);
    await assert.rejects(fw.recordPayerAgreement({ ...AGREED(id), session: engineer() }), NotPermittedError);
    ok(await agree(id));
    assert.match(ok(await agree(id)).message!, /already recorded/);
    const kept = await q<{ actor: string; detail: Record<string, unknown> }>(`select actor, detail from activity where kind = 'remedial.payer_agreed'`);
    assert.equal(kept.length, 1);
    assert.equal(kept[0]!.actor, `user:${fx.adminUserId}`);
    assert.deepEqual([kept[0]!.detail.payerId, kept[0]!.detail.pence, kept[0]!.detail.givenBy, kept[0]!.detail.evidence], [fx.landlordId, 12050, "Lara Landlord", "email of 9 October"]);
    assert.equal((await q(`select 1 from audit_event where kind = 'remedial.payer_agreed'`)).length, 1);
    assert.equal(await total(invoiceId), 4500, "recording it charges nothing");
    ok(await add(invoiceId, id));
    assert.equal(await total(invoiceId), 16550);
    ok(await issue(invoiceId));
  });

  test("it holds for that payer and that amount only: a draft sent to somebody else stops, even at the final write", async () => {
    const id = await item();
    const invoiceId = await create();
    const [other] = await q<{ id: string }>(`insert into customer (type, name, email, phone, billing_address_lines, billing_postcode) select type, 'Another Owner', 'other@fixture.example.invalid', phone, billing_address_lines, billing_postcode from customer where id = $1 returning id`, [fx.landlordId]);
    const held = await heldBeforeWrite(() => issue(invoiceId));
    await q(`update invoice set billing_customer_id = $1 where id = $2`, [other!.id, invoiceId]);
    refused(await held.finish(), /could not be recorded|changed/);
    refused(await issue(invoiceId), /goes to Another Owner/);
    assert.equal((await load(invoiceId)).status, "draft");
    await payerAgreed(id, fx.jobId, 1, other!.id);
    refused(await issue(invoiceId), /goes to Another Owner/);
    await payerAgreed(id, fx.jobId, 12050, other!.id);
    ok(await issue(invoiceId));
  });

  test("nothing more is asked when the agency itself pays, or a private customer agreed for themselves", async () => {
    const id = await item({ payerAgreed: false });
    const agency = (await payer.agencyPayerCustomerId(conn.db as never, fx.organisationId))!;
    await q(`update job set billing_customer_id = $1 where id = $2`, [agency, fx.jobId]);
    assert.equal(await remedialLib.agencyPaysForJob(fx.organisationId, fx.jobId), true);
    assert.equal((await fw.furtherWorkForInvoice(admin(), [fx.jobId]))![0]!.verdict.billable, true);
    refused(await agree(id), /nothing more is needed/);
    await q(`update job set billing_customer_id = customer_id, agent_organisation_id = null where id = $1`, [fx.jobId]);
    assert.equal((await fw.furtherWorkForInvoice(admin(), [fx.jobId]))![0]!.verdict.billable, true);
    ok(await issue(await create()));
  });

  test("another agency's payer record is not this agency's agreement", async () => {
    await item({ payerAgreed: false });
    const theirs = (await payer.agencyPayerCustomerId(conn.db as never, fx.otherOrganisationId))!;
    await q(`update job set billing_customer_id = $1 where id = $2`, [theirs, fx.jobId]);
    assert.equal((await fw.furtherWorkForInvoice(admin(), [fx.jobId]))![0]!.payer.kind, "unconfirmed");
  });
});

describe("issuing and after", () => {
  test("issued as reviewed, counted once it is issued, and then closed to any change", async () => {
    const id = await item();
    const late = await item({ description: "Second valve", pence: 3000 });
    const invoiceId = await create();
    ok(await takeOff(invoiceId, late));
    assert.equal(await inv.countUnpaidInvoices(), 0, "a draft is not money owed");
    ok(await issue(invoiceId));
    const invoice = await load(invoiceId);
    assert.equal(invoice.totalPence, 16550);
    assert.equal(await inv.countUnpaidInvoices(), 1);

    refused(await add(invoiceId, late), /has been issued/);
    refused(await takeOff(invoiceId, id), /has been issued/);
    refused(await inv.createInvoiceDraft({ session: admin(), jobId: fx.jobId }), /already has an invoice/);
    assert.match((await remedialLib.officeRemedials({ kind: "all" }, fx.jobId))![1]!.billing!.text, /separate invoice: not supported yet/);
    assert.deepEqual((await fw.furtherWorkLeftBehind())!.map((i) => [i.id, i.pence]), [[late, 3000]]);
    for (const status of ["sent", "paid", "void"]) {
      await q(`update invoice set status = $1 where id = $2`, [status, invoiceId]);
      refused(await add(invoiceId, late), /has been issued/);
    }
    assert.equal((await load(invoiceId)).lines.length, 2);

    const read = await readDocumentFor({ kind: "all" } as never, invoice.documentId!);
    const bytes = (read as unknown as { bytes?: Uint8Array } | null)?.bytes;
    if (bytes && process.env.BSCJ_SAMPLE_PDF) writeFileSync(process.env.BSCJ_SAMPLE_PDF, bytes);
  });

  test("an item changed underneath the draft stops it, before a number is drawn", async () => {
    const id = await item();
    const invoiceId = await create();
    const changes: [string, RegExp][] = [
      [`update remedial set estimated_cost_pence = 99999 where id = $1`, /can no longer be charged.*no record that they agreed/],
      [`update remedial set estimated_cost_pence = 12050, status = 'declined' where id = $1`, /can no longer be charged/],
      [`update remedial set status = 'completed', completed_on_visit = true where id = $1`, /can no longer be charged/],
      [`update remedial set completed_on_visit = false, approved_at = null where id = $1`, /can no longer be charged/],
    ];
    for (const [sql, why] of changes) {
      await q(sql, [id]);
      refused(await issue(invoiceId), why);
    }
    await q(`update remedial set approved_at = now() where id = $1`, [id]);
    await q(`delete from invoice_remedial`);
    refused(await issue(invoiceId), /does not match what it holds/);
    const invoice = await load(invoiceId);
    assert.deepEqual([invoice.status, invoice.number], ["draft", null]);
  });

  test("an item changed between the check and the write is caught by the write itself", async () => {
    const id = await item();
    const invoiceId = await create();
    const held = await heldBeforeWrite(() => issue(invoiceId));
    await q(`update remedial set estimated_cost_pence = 1 where id = $1`, [id]);
    refused(await held.finish(), /could not be recorded/);
    assert.equal((await load(invoiceId)).status, "draft");
  });

  test("voiding releases it, keeps the old lines, and the replacement charges it once", async () => {
    const id = await item();
    const first = await create();
    ok(await issue(first));
    ok(await voided(first));
    assert.deepEqual(await claims(), []);
    assert.equal((await load(first)).lines[1]!.remedialId, id, "the void invoice still says what it charged");
    const replacement = await create();
    assert.equal((await load(replacement)).totalPence, 16550);
    assert.deepEqual(await claims(), [{ remedial_id: id, invoice_id: replacement }]);
  });

  test("a claim left on an invoice voided by an earlier build does not block the next one", async () => {
    const id = await item();
    const first = await create();
    await q(`update invoice set status = 'void' where id = $1`, [first]);
    const next = await create();
    assert.deepEqual(await claims(), [{ remedial_id: id, invoice_id: next }]);
  });

  test("discarding a draft releases it", async () => {
    await item();
    ok(await inv.discardInvoiceDraft({ session: admin(), invoiceId: await create() }));
    assert.deepEqual(await claims(), []);
    assert.equal((await load(await create())).totalPence, 16550);
  });
});

describe("a monthly draft", () => {
  let payerId: string;
  const prepare = () => monthly.prepareMonthlyDraft({ session: admin(), organisationId: fx.organisationId, payerId, month: "2026-10", now: new Date("2026-12-25T10:00:00Z") });
  const review = async (invoiceId: string) => (await inv.previewInvoice({ session: admin(), invoiceId }))!;
  beforeEach(async () => {
    await q(
      `update agent_organisation set invoice_payer = 'agency', billing_cycle = 'monthly', billing_line1 = '5 Agency Road', billing_town = 'Wolverhampton', billing_postcode = 'WV2 2BB' where id = $1`,
      [fx.organisationId],
    );
    payerId = (await payer.agencyPayerCustomerId(conn.db as never, fx.organisationId))!;
    await q(`update job set billing_customer_id = $1 where id = $2`, [payerId, fx.jobId]);
  });

  test("each job is followed by its own work, and the invoice issues with one entry per job", async () => {
    const id = await item();
    const visit = await item({ onVisit: true, description: "Tightened valve" });
    const other = await anotherJob("BSCJ-MONTH2", payerId);
    const waiting = (await monthly.monthlyBillingOverview(new Date("2026-12-25T10:00:00Z"))).periods[0]!;
    assert.equal(waiting.totalPence, 4500 * 2 + 12050);
    assert.match(waiting.eligible[0]!.furtherWorkToCheck[0]!, /Tightened valve/);

    const made = ok(await prepare());
    const invoice = await load(made.invoiceId!);
    assert.deepEqual(invoice.lines.map((l) => [l.jobId, l.remedialId, l.totalPence]), [[fx.jobId, null, 4500], [fx.jobId, id, 12050], [other, null, 4500]]);
    assert.equal(invoice.quotedTotalPence, 9000);
    const [service, further] = invoice.lines.map((l) => l.description.split("\n"));
    assert.equal(further![0], service![0]);
    assert.match(further![1]!, /Replace flexi hose/);
    assert.equal(further![2], service![2]);
    assert.equal((await monthly.monthlyBillingOverview(new Date("2026-12-25T10:00:00Z"))).periods[0]!.draft!.jobCount, 2);
    refused(await add(invoice.id, visit), /cannot be charged here/);

    const { reviewToken, blockers } = await review(invoice.id);
    assert.deepEqual(blockers, []);
    ok(await inv.issueInvoice({ session: admin(), invoiceId: invoice.id, reviewed: reviewToken }));
    assert.equal((await q(`select 1 from activity where kind = 'invoice.issued'`)).length, 2);
  });

  test("taken off and put back beside its job; what was reviewed before no longer counts", async () => {
    const id = await item();
    await anotherJob("BSCJ-MONTH2", payerId);
    const invoiceId = ok(await prepare()).invoiceId!;
    const seen = (await review(invoiceId)).reviewToken;
    ok(await takeOff(invoiceId, id));
    refused(await inv.issueInvoice({ session: admin(), invoiceId, reviewed: seen }), /changed since you reviewed/);
    ok(await add(invoiceId, id));
    const invoice = await load(invoiceId);
    assert.equal(invoice.lines[1]!.remedialId, id);
    assert.equal(invoice.totalPence, 21050);
    assert.deepEqual((await review(invoiceId)).blockers, []);
  });

  test("taking the job off takes its work too, and both are offered again", async () => {
    await item();
    const other = await anotherJob("BSCJ-MONTH2", payerId);
    const invoiceId = ok(await prepare()).invoiceId!;
    ok(await monthly.removeJobFromMonthlyDraft({ session: admin(), invoiceId, jobId: fx.jobId }));
    const invoice = await load(invoiceId);
    assert.deepEqual(invoice.lines.map((l) => l.jobId), [other]);
    assert.deepEqual([invoice.totalPence, invoice.quotedTotalPence], [4500, 4500]);
    assert.deepEqual(await claims(), []);
    refused(await monthly.removeJobFromMonthlyDraft({ session: admin(), invoiceId, jobId: other }), /only job/);
  });

  test("a corrected address changes the lines' address and never what the work was", async () => {
    await item();
    const invoiceId = ok(await prepare()).invoiceId!;
    ok(await corrections.setInvoiceAddress({ session: admin(), jobId: fx.jobId, mode: "typed", address: "9 Corrected Road, Wolverhampton, WV1 1AB", reason: "Typed wrongly" }));
    const lines = (await load(invoiceId)).lines.map((l) => l.description);
    assert.ok(lines.every((l) => l.startsWith("9 Corrected Road")), JSON.stringify(lines));
    assert.match(lines[1]!, /Replace flexi hose/);
    assert.doesNotMatch(lines[0]!, /flexi/);
    assert.deepEqual((await review(invoiceId)).blockers, []);
  });

  test("a job on its own invoice does not reach the monthly one, nor does its work", async () => {
    await item();
    await q(`update agent_organisation set billing_cycle = 'per_job' where id = $1`, [fx.organisationId]);
    await create();
    await q(`update agent_organisation set billing_cycle = 'monthly' where id = $1`, [fx.organisationId]);
    refused(await prepare(), /nothing to invoice/);
    assert.equal((await claims()).length, 1);
  });

  test("one invoice counts lines, and never splits a job from its work", () => {
    const job = (n: number, extra: number) => ({ jobId: String(n), furtherWork: Array.from({ length: extra }, () => ({})) }) as never;
    const fits = (list: never[], most: number) => monthly.firstThatFit(list, most).length;
    assert.equal(fits([job(1, 0), job(2, 2), job(3, 0)], 5), 3);
    assert.equal(fits([job(1, 0), job(2, 2), job(3, 0)], 4), 2);
    assert.equal(fits([job(1, 0), job(2, 2), job(3, 0)], 3), 1);
  });
});

describe("automatic invoicing", () => {
  beforeEach(async () => {
    const on = { enabled: true, enabledSince: "2020-01-01T00:00:00.000Z", terms: {}, reminderOffsetsDays: [] };
    await setting("billing_automation", { direct: on, agency: on, directUsePropertyAddress: false });
  });
  const attention = () => q<{ code: string; state: string }>(`select code, state from billing_attention`);

  test("a job with further work is left for the office, with the reason in view, until a person issues it", async () => {
    await item();
    for (let pass = 0; pass < 2; pass += 1) assert.equal((await automation.runBillingSweep()).invoiced, 0);
    assert.equal((await q(`select 1 from invoice`)).length, 0);
    assert.deepEqual(await attention(), [{ code: "further_work", state: "open" }]);

    const invoiceId = await create();
    refused(await inv.issueInvoiceAs(inv.SYSTEM_ACTOR, invoiceId), /only issued by the office/);
    ok(await issue(invoiceId));
    assert.deepEqual(await attention(), [{ code: "further_work", state: "resolved" }]);
    await automation.runBillingSweep();
    assert.equal((await q(`select 1 from outbound_email`)).length, 0, "nothing is sent for it");
  });

  test("work done on the visit holds it too; declined work does not", async () => {
    await item({ status: "declined", reason: "No", approved: true });
    const visit = await item({ onVisit: true });
    assert.equal((await automation.runBillingSweep()).invoiced, 0);
    await q(`delete from remedial where id = $1`, [visit]);
    assert.equal((await automation.runBillingSweep()).invoiced, 1);
    const [invoice] = await q<{ total_pence: number }>(`select total_pence from invoice`);
    assert.equal(invoice!.total_pence, 4500);
    assert.ok((await attention()).every((a) => a.state === "resolved"));
  });

  test("a draft it started earlier is not issued over further work", async () => {
    ok(await inv.createInvoiceDraftAs(inv.SYSTEM_ACTOR, fx.jobId));
    await item();
    assert.equal((await automation.runBillingSweep()).invoiced, 0);
    assert.deepEqual(await q(`select status::text, number from invoice`), [{ status: "draft", number: null }]);
  });
});
