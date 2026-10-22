import { test, describe, before, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";

import {
  connect,
  reset,
  start,
  stop,
  type Connection,
} from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

/**
 * Automatic invoicing: when it happens, and — as important — when it does not.
 *
 * The invoice, its number, its PDF and its email are the existing ones; these
 * tests are about the *decision*. Fictional data throughout; the email
 * transport is a capture and no provider is contacted.
 */

process.env.BSCJ_PAYMENTS_ENABLED = "1";
process.env.STRIPE_SECRET_KEY = "sk_test_fixturefixturefixture";
process.env.STRIPE_PAYMENT_METHOD_CONFIGURATION = "pmc_fixturefixture";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_fixturefixturefixture";
process.env.BSCJ_PAYMENT_LINK_SECRET = "L".repeat(48);
process.env.BSCJ_DOCUMENT_STORE = "local";
const DOC_DIR = process.env.BSCJ_DOCUMENT_DIR ?? "/tmp";
process.env.BSCJ_DOCUMENT_DIR = DOC_DIR;

let sent: { kind: string; to: string; subject: string; html: string; attachments: number }[] = [];
mock.module("@/lib/email/send", {
  namedExports: {
    sendOutboxEmail: async (input: { kind: string; to: string; email: { subject: string; html: string }; attachments?: unknown[] }) => {
      sent.push({
        kind: input.kind,
        to: input.to,
        subject: input.email.subject,
        html: input.email.html,
        attachments: input.attachments?.length ?? 0,
      });
      return { status: "sent", id: `msg-${sent.length}` };
    },
    internalNotificationRecipient: () => "bscj@fixture.example.invalid",
    MAX_ATTACHMENT_BYTES: 15 * 1024 * 1024,
  },
});
mock.module("@/lib/config/origin", {
  namedExports: {
    resolveAppOrigin: () => ({ ok: true, origin: "https://fixture.example.invalid" }),
  },
});

const { setDbForTesting } = await import("../../src/lib/db/client");
const automation = await import("../../src/lib/billing/automation");
const { completeWork } = await import("../../src/lib/jobs/work-actions");
const { drainOutbox } = await import("../../src/lib/notifications/outbox");
const { listOpenAttention } = await import("../../src/lib/billing/attention");
const { placeHold, releaseHold } = await import("../../src/lib/billing/holds");
const invoicesLib = await import("../../src/lib/invoices/invoices");

let conn: Connection;
let fixture: Fixture;

const backend = new AsyncLocalStorage<Connection>();
function contextual(main: () => Connection) {
  return new Proxy({} as Record<string, unknown>, {
    get(_t, property) {
      const db = (backend.getStore() ?? main()).db as unknown as Record<string, unknown>;
      const value = db[property as string];
      return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(db) : value;
    },
  });
}
async function onSeparateBackends<T>(calls: (() => Promise<T>)[]): Promise<T[]> {
  const extra: Connection[] = [];
  try {
    const started = [];
    for (const call of calls) {
      const c = await connect();
      extra.push(c);
      started.push(backend.run(c, call));
    }
    return await Promise.all(started);
  } finally {
    for (const c of extra) await c.close();
  }
}

before(async () => {
  await start();
  conn = await connect();
  setDbForTesting(contextual(() => conn) as never);
});
after(async () => {
  setDbForTesting(null);
  await stop();
});
beforeEach(async () => {
  await reset(conn);
  fixture = await seed(conn);
  sent = [];
  process.env.BSCJ_DOCUMENT_DIR = DOC_DIR;
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const engineer = () =>
  ({
    user: { id: fixture.engineerUserId, email: "engineer@fixture.example.invalid", role: "engineer" },
    scope: { kind: "assigned", userId: fixture.engineerUserId },
  }) as never;
const admin = () =>
  ({
    user: { id: fixture.adminUserId, email: "admin@fixture.example.invalid", role: "admin" },
    scope: { kind: "all" },
  }) as never;

async function businessSettings(terms: Record<string, unknown> = {}) {
  const rows: [string, unknown][] = [
    [
      "business.identity",
      {
        displayName: "Fixture Gas (NOT REAL)",
        legalName: "Fixture Gas Ltd (NOT REAL)",
        companyNumber: "00000000",
        addressLines: ["1 Fixture Way", "Wolverhampton"],
        postcode: "WV1 1AA",
        phone: "00000 000000",
        email: "fixture@fixture.example.invalid",
        footerText: "Fictional. Not a real invoice.",
      },
    ],
    [
      "invoice.terms",
      {
        paymentTerms: "Global terms (fictional)",
        paymentDueDays: 14,
        paymentInstructions: "Fictional instructions. Pay nobody.",
        ...terms,
      },
    ],
  ];
  for (const [key, value] of rows) {
    await conn.client.query(
      `insert into business_setting (key, value) values ($1, $2::jsonb)
       on conflict (key) do update set value = excluded.value`,
      [key, JSON.stringify(value)],
    );
  }
}

type Category = { enabled?: boolean; enabledSince?: string | null; terms?: Record<string, unknown>; reminderOffsetsDays?: number[] };
async function setAutomation(settings: { direct?: Category; agency?: Category; directUsePropertyAddress?: boolean }) {
  const past = "2020-01-01T00:00:00.000Z";
  const norm = (c: Category | undefined) =>
    c ? { enabled: false, enabledSince: c.enabled ? past : null, terms: {}, reminderOffsetsDays: [], ...c } : {};
  await conn.client.query(
    `insert into business_setting (key, value) values ('billing_automation', $1::jsonb)
     on conflict (key) do update set value = excluded.value`,
    [JSON.stringify({ direct: norm(settings.direct), agency: norm(settings.agency), directUsePropertyAddress: settings.directUsePropertyAddress ?? false })],
  );
}

async function payerAddress(customerId = fixture.landlordId) {
  await conn.client.query(
    `update customer set billing_address_lines = $2::jsonb, billing_postcode = 'WV1 1AA' where id = $1`,
    [customerId, JSON.stringify(["1 Landlord Way", "Wolverhampton"])],
  );
}

async function jobRow(id = fixture.jobId) {
  const { rows } = await conn.client.query(`select lifecycle_status, completed_at from job where id = $1`, [id]);
  return rows[0] as { lifecycle_status: string; completed_at: Date | null };
}
async function invoicesFor(jobId = fixture.jobId) {
  const { rows } = await conn.client.query(
    `select id, status, number, created_by, subtotal_pence, total_pence, due_date from invoice where primary_job_id = $1 order by created_at`,
    [jobId],
  );
  return rows as { id: string; status: string; number: string | null; created_by: string | null; subtotal_pence: number; total_pence: number; due_date: string | null }[];
}
async function emailRows(jobId = fixture.jobId) {
  const { rows } = await conn.client.query(
    `select kind, state, recipient_address from outbound_email where job_id = $1 and kind = 'invoice-issue'`,
    [jobId],
  );
  return rows as { kind: string; state: string; recipient_address: string }[];
}
async function count(table: string, where = "", params: unknown[] = []): Promise<number> {
  const { rows } = await conn.client.query<{ n: string }>(`select count(*)::text as n from ${table} ${where}`, params);
  return Number(rows[0].n);
}

/** The fixture job, ready for the engineer to complete. */
async function inProgress() {
  await conn.client.query(
    `update job set lifecycle_status = 'in_progress', assigned_engineer_id = $1, work_started_at = now() where id = $2`,
    [fixture.engineerUserId, fixture.jobId],
  );
}
const complete = () => completeWork({ session: engineer(), jobId: fixture.jobId, notes: "Done." });

/** A completed job with no organisation: a customer who booked on the website. */
async function directJob(over: { email?: string | null; reference?: string; completedAt?: string } = {}) {
  const { rows: c } = await conn.client.query<{ id: string }>(
    `insert into customer (type, name, email, phone, billing_address_lines, billing_postcode)
     values ('landlord', 'Dee Direct', $1, '+447700900002', $2::jsonb, 'WV2 2BB') returning id`,
    ["email" in over ? over.email : "dee@fixture.example.invalid", JSON.stringify(["2 Direct Road", "Wolverhampton"])],
  );
  const { rows: p } = await conn.client.query<{ id: string }>(
    `insert into property (customer_id, house_or_name, street, town, postcode)
     values ($1, '2', 'Direct Road', 'Wolverhampton', 'WV2 2BB') returning id`,
    [c[0].id],
  );
  const reference = over.reference ?? "BSCJ-DIRECT1";
  const { rows: j } = await conn.client.query<{ id: string }>(
    `insert into job (reference, idempotency_key, customer_id, billing_customer_id, property_id, product_id, source,
        scheduling_method, lifecycle_status, appliance_count, price_total_pence, customer_snapshot, property_snapshot,
        price_snapshot, completed_at)
     values ($1, $1, $2, $2, $3, 'cp12', 'website_self', 'tenant_selected', 'completed', 1, 4500,
        '{"name":"Dee Direct"}'::jsonb, '{"postcode":"WV2 2BB"}'::jsonb,
        '{"productId":"cp12","unitPricePence":4500,"listPricePence":4500,"extraAppliances":0,"extraAppliancePence":0,"extraChargePence":0,"source":"list","totalPence":4500}'::jsonb,
        $4::timestamptz) returning id`,
    [reference, c[0].id, p[0].id, over.completedAt ?? new Date().toISOString()],
  );
  return { jobId: j[0].id, customerId: c[0].id, propertyId: p[0].id };
}

const drain = async () => {
  await conn.client.query(`update outbound_email set updated_at = now() - interval '10 minutes'`);
  return drainOutbox();
};

// ---------------------------------------------------------------------------

describe("when the engineer marks a job complete", () => {
  test("automation OFF: completion invoices nothing (the manual route is unchanged)", async () => {
    await businessSettings();
    await payerAddress();
    await inProgress();
    assert.equal((await complete()).ok, true);
    assert.equal((await jobRow()).lifecycle_status, "completed");
    assert.deepEqual(await invoicesFor(), []);
    assert.equal(await count("billing_attention"), 0);

    // And a person can still do it exactly as before.
    const draft = await invoicesLib.createInvoiceDraft({ session: admin(), jobId: fixture.jobId });
    assert.ok(draft.ok && draft.invoiceId);
    const issued = await invoicesLib.issueInvoice({ session: admin(), invoiceId: draft.invoiceId });
    assert.ok(issued.ok);
  });

  test("automation ON: issues the existing invoice at the agreed price and queues its email with a pay link", async () => {
    await businessSettings();
    await payerAddress();
    await setAutomation({ agency: { enabled: true } });
    await inProgress();
    assert.equal((await complete()).ok, true);

    const [invoice] = await invoicesFor();
    assert.equal(invoice.status, "issued");
    assert.match(invoice.number ?? "", /^BSCJ-\d{6}$/);
    assert.equal(invoice.total_pence, 4500);
    assert.equal(invoice.created_by, null, "created by the system");
    assert.ok(invoice.due_date, "terms were applied");

    const queued = await emailRows();
    assert.equal(queued.length, 1);
    assert.equal(queued[0].recipient_address, "ada@fixture.example.invalid", "the job's own billing customer");

    await drain();
    const mail = sent.find((m) => m.kind === "invoice-issue");
    assert.ok(mail);
    assert.equal(mail.attachments, 1, "the issued PDF is attached");
    assert.match(mail.html, /https:\/\/fixture\.example\.invalid\/pay\//);

    assert.equal(await count("activity", "where kind = 'invoice.auto_issued'"), 1);
    assert.equal(await count("audit_event", "where kind = 'invoice.auto_issued'"), 1);
    assert.equal(await count("billing_attention", "where state = 'open'"), 0);
  });

  test("completing twice, or the sweep running as well, never makes a second invoice or email", async () => {
    await businessSettings();
    await payerAddress();
    await setAutomation({ agency: { enabled: true } });
    await inProgress();
    await complete();

    await automation.autoInvoiceJob(fixture.jobId, "completion");
    await automation.runBillingSweep();
    assert.equal((await invoicesFor()).length, 1);
    assert.equal((await emailRows()).length, 1);
  });

  test("two triggers at the very same moment: one invoice, one email", async () => {
    await businessSettings();
    await payerAddress();
    await setAutomation({ agency: { enabled: true } });
    await conn.client.query(`update job set lifecycle_status = 'completed', completed_at = now() where id = $1`, [fixture.jobId]);

    await onSeparateBackends<unknown>([
      () => automation.autoInvoiceJob(fixture.jobId, "completion"),
      () => automation.autoInvoiceJob(fixture.jobId, "sweep"),
      () => automation.autoInvoiceJob(fixture.jobId, "sweep"),
    ]);
    const invoices = await invoicesFor();
    assert.equal(invoices.filter((i) => i.status !== "draft").length, 1);
    assert.equal(invoices.length, 1);
    assert.equal((await emailRows()).length, 1);
  });

  test("a job whose appointment has simply ended is not invoiced: only completion triggers it", async () => {
    await businessSettings();
    await payerAddress();
    await setAutomation({ agency: { enabled: true } });
    await conn.client.query(
      `update job set lifecycle_status = 'in_progress', appointment_start = now() - interval '5 hours', appointment_end = now() - interval '4 hours' where id = $1`,
      [fixture.jobId],
    );
    await automation.runBillingSweep();
    assert.deepEqual(await invoicesFor(), []);
    assert.equal((await automation.autoInvoiceJob(fixture.jobId, "sweep")).status, "skipped");
  });
});

describe("turning it on never touches history", () => {
  test("jobs completed before it was enabled are listed, never invoiced by the sweep or by newer completions", async () => {
    await businessSettings();
    await payerAddress();
    await conn.client.query(
      `update job set lifecycle_status = 'completed', completed_at = now() - interval '30 days' where id = $1`,
      [fixture.jobId],
    );
    // Switched on *now*.
    await conn.client.query(
      `insert into business_setting (key, value) values ('billing_automation', $1::jsonb)
       on conflict (key) do update set value = excluded.value`,
      [JSON.stringify({ agency: { enabled: true, enabledSince: new Date().toISOString(), terms: {}, reminderOffsetsDays: [] }, direct: {} })],
    );

    const report = await automation.runBillingSweep();
    assert.equal(report.considered, 0, "never even read");
    assert.deepEqual(await invoicesFor(), []);
    assert.deepEqual(await automation.autoInvoiceJob(fixture.jobId, "completion"), { status: "skipped", reason: "before_enabled" });

    const older = await automation.listOlderJobs();
    assert.deepEqual(older.map((j) => j.id), [fixture.jobId]);
  });

  test("the deliberate action invoices only what is selected, and is idempotent", async () => {
    await businessSettings();
    await payerAddress();
    await conn.client.query(`update job set lifecycle_status = 'completed', completed_at = now() - interval '30 days' where id = $1`, [fixture.jobId]);
    const other = await directJob({ completedAt: new Date(Date.now() - 20 * 86400000).toISOString() });
    await conn.client.query(
      `insert into business_setting (key, value) values ('billing_automation', $1::jsonb)
       on conflict (key) do update set value = excluded.value`,
      [JSON.stringify({
        agency: { enabled: true, enabledSince: new Date().toISOString(), terms: {}, reminderOffsetsDays: [] },
        direct: { enabled: true, enabledSince: new Date().toISOString(), terms: {}, reminderOffsetsDays: [] },
      })],
    );

    const actor = { userId: fixture.adminUserId, description: "admin@fixture.example.invalid" };
    const first = await automation.invoiceOlderJobs({ actor, jobIds: [fixture.jobId] });
    assert.equal(first.invoiced, 1);
    assert.equal((await invoicesFor()).length, 1);
    assert.deepEqual(await invoicesFor(other.jobId), [], "the one not selected is untouched");

    // Again, and twice at once: nothing new.
    const again = await automation.invoiceOlderJobs({ actor, jobIds: [fixture.jobId] });
    assert.equal(again.invoiced, 0);
    await onSeparateBackends<unknown>([
      () => automation.invoiceOlderJobs({ actor, jobIds: [other.jobId] }),
      () => automation.invoiceOlderJobs({ actor, jobIds: [other.jobId] }),
    ]);
    assert.equal((await invoicesFor(other.jobId)).length, 1);
    assert.equal((await emailRows(other.jobId)).length, 1);
    assert.equal((await emailRows()).length, 1);
  });

  test("a job that is not in the older set is refused rather than processed", async () => {
    await businessSettings();
    await payerAddress();
    await setAutomation({ agency: { enabled: true } });
    await conn.client.query(`update job set lifecycle_status = 'completed', completed_at = now() where id = $1`, [fixture.jobId]);
    const result = await automation.invoiceOlderJobs({
      actor: { userId: fixture.adminUserId, description: "a" },
      jobIds: [fixture.jobId, "00000000-0000-4000-8000-000000000000"],
    });
    assert.deepEqual(result.outcomes.map((o) => o.outcome), ["not_eligible", "not_eligible"]);
    assert.deepEqual(await invoicesFor(), []);
  });
});

describe("what stops it, visibly", () => {
  async function ready() {
    await businessSettings();
    await payerAddress();
    await setAutomation({ agency: { enabled: true } });
    await conn.client.query(`update job set lifecycle_status = 'completed', completed_at = now() where id = $1`, [fixture.jobId]);
  }
  const open = async (code?: string) => (await listOpenAttention()).filter((a) => !code || a.code === code);

  test("no billing address: nothing is created, an attention row says why, and fixing it lets the sweep finish", async () => {
    await businessSettings();
    await setAutomation({ agency: { enabled: true } });
    await conn.client.query(`update job set lifecycle_status = 'completed', completed_at = now() where id = $1`, [fixture.jobId]);

    const outcome = await automation.autoInvoiceJob(fixture.jobId, "completion");
    assert.equal(outcome.status, "attention");
    assert.deepEqual(await invoicesFor(), []);
    const rows = await open("not_ready");
    assert.equal(rows.length, 1);
    assert.match(rows[0].detail, /billing address/);

    await payerAddress();
    const report = await automation.runBillingSweep();
    assert.equal(report.invoiced, 1);
    assert.equal((await open()).length, 0, "resolved by the sweep that fixed it");
  });

  test("the same problem noticed twice is one row", async () => {
    await businessSettings();
    await setAutomation({ agency: { enabled: true } });
    await conn.client.query(`update job set lifecycle_status = 'completed', completed_at = now() where id = $1`, [fixture.jobId]);
    await automation.autoInvoiceJob(fixture.jobId, "completion");
    await automation.autoInvoiceJob(fixture.jobId, "sweep");
    await automation.runBillingSweep();
    assert.equal((await open("not_ready")).length, 1);
  });

  test("business details missing: nothing is invented and nothing is created", async () => {
    await payerAddress();
    await setAutomation({ agency: { enabled: true } });
    await conn.client.query(`update job set lifecycle_status = 'completed', completed_at = now() where id = $1`, [fixture.jobId]);
    const outcome = await automation.autoInvoiceJob(fixture.jobId, "completion");
    assert.equal(outcome.status, "attention");
    assert.match((await open("not_ready"))[0].detail, /business details are missing/);
    assert.deepEqual(await invoicesFor(), []);
    assert.equal(await count("invoice"), 0);
  });

  test("the payer has no email: nothing is sent to a guessed address", async () => {
    await ready();
    await conn.client.query(`update customer set email = null where id = $1`, [fixture.landlordId]);
    const outcome = await automation.autoInvoiceJob(fixture.jobId, "completion");
    assert.equal(outcome.status, "attention");
    assert.match((await open("not_ready"))[0].detail, /no email/);
    assert.deepEqual(await invoicesFor(), []);
  });

  test("a hold on the job, the agency or the payer stops it; releasing lets it through", async () => {
    await ready();
    for (const [type, id] of [
      ["job", fixture.jobId],
      ["organisation", fixture.organisationId],
      ["customer", fixture.landlordId],
    ] as const) {
      await placeHold({ subjectType: type, subjectId: id, source: "admin", reason: "disputed charge", by: fixture.adminUserId });
      assert.deepEqual(await automation.autoInvoiceJob(fixture.jobId, "completion"), { status: "skipped", reason: "held" }, type);
      assert.deepEqual(await invoicesFor(), [], type);
      await releaseHold({ subjectType: type, subjectId: id, source: "admin", by: fixture.adminUserId });
    }
    assert.equal((await automation.autoInvoiceJob(fixture.jobId, "completion")).status, "invoiced");
  });

  test("a draft a person started is left alone and flagged", async () => {
    await ready();
    const draft = await invoicesLib.createInvoiceDraft({ session: admin(), jobId: fixture.jobId });
    assert.ok(draft.ok);
    const outcome = await automation.autoInvoiceJob(fixture.jobId, "completion");
    assert.equal(outcome.status, "attention");
    assert.equal((await open("draft_exists")).length, 1);
    const [invoice] = await invoicesFor();
    assert.equal(invoice.status, "draft");
    assert.equal(invoice.created_by, fixture.adminUserId);
  });

  test("a price that differs from the agreement is drafted but never issued automatically", async () => {
    await ready();
    // The stored breakdown no longer adds up to the agreed price.
    await conn.client.query(
      `update job set price_snapshot = '{"productId":"cp12","unitPricePence":3000,"listPricePence":3000,"extraAppliances":0,"extraAppliancePence":0,"extraChargePence":0,"source":"list","totalPence":3000}'::jsonb where id = $1`,
      [fixture.jobId],
    );
    const outcome = await automation.autoInvoiceJob(fixture.jobId, "completion");
    assert.equal(outcome.status, "attention");
    assert.equal((await open("price_changed")).length, 1);
    const [invoice] = await invoicesFor();
    assert.equal(invoice.status, "draft", "left for a person to review");
    assert.equal(await count("outbound_email", "where kind = 'invoice-issue'"), 0);
    assert.equal(await count("job", "where id = $1 and price_total_pence = 4500", [fixture.jobId]), 1, "the job's agreed price is untouched");
  });

  test("a failure after drafting is retried and finishes on the same draft and number; nothing is lost or burned", async () => {
    await ready();
    process.env.BSCJ_DOCUMENT_DIR = "/dev/null/not-a-directory";
    const outcome = await automation.autoInvoiceJob(fixture.jobId, "completion");
    assert.equal(outcome.status, "attention");
    assert.equal((await open("automation_failed")).length, 1);
    const [stuck] = await invoicesFor();
    assert.equal(stuck.status, "draft");
    assert.equal(await count("outbound_email", "where kind = 'invoice-issue'"), 0);

    // Still failing: still one row, attempts counted.
    await automation.runBillingSweep();
    const rows = await open("automation_failed");
    assert.equal(rows.length, 1);
    assert.ok(rows[0].attempts >= 2);

    process.env.BSCJ_DOCUMENT_DIR = DOC_DIR;
    const report = await automation.runBillingSweep();
    assert.equal(report.invoiced, 1);
    const invoices = await invoicesFor();
    assert.equal(invoices.length, 1);
    assert.equal(invoices[0].id, stuck.id, "the same draft");
    assert.equal(invoices[0].status, "issued");
    assert.equal((await open()).length, 0);
    assert.equal((await emailRows()).length, 1);
  });

  test("an issued invoice whose email was never queued is finished by the sweep", async () => {
    await ready();
    await automation.autoInvoiceJob(fixture.jobId, "completion");
    await conn.client.query(`delete from outbound_email where kind = 'invoice-issue'`);
    assert.equal((await automation.runBillingSweep()).emailsQueued, 1);
    assert.equal((await emailRows()).length, 1);
    assert.equal((await invoicesFor()).length, 1);
  });

  test("an invoice a person raised is never emailed by automation", async () => {
    await ready();
    const draft = await invoicesLib.createInvoiceDraft({ session: admin(), jobId: fixture.jobId });
    assert.ok(draft.ok && draft.invoiceId);
    await invoicesLib.issueInvoice({ session: admin(), invoiceId: draft.invoiceId });
    assert.deepEqual(await automation.autoInvoiceJob(fixture.jobId, "completion"), { status: "skipped", reason: "already_invoiced" });
    assert.equal(await count("outbound_email", "where kind = 'invoice-issue'"), 0);
  });

  test("a cancelled or not-yet-complete job is never invoiced", async () => {
    await ready();
    await conn.client.query(`update job set lifecycle_status = 'in_progress', completed_at = null where id = $1`, [fixture.jobId]);
    assert.deepEqual(await automation.autoInvoiceJob(fixture.jobId, "completion"), { status: "skipped", reason: "not_completed" });
    await conn.client.query(`update job set lifecycle_status = 'cancelled' where id = $1`, [fixture.jobId]);
    assert.equal((await automation.autoInvoiceJob(fixture.jobId, "completion")).status, "skipped");
    assert.deepEqual(await invoicesFor(), []);
  });
});

describe("direct bookings and agency jobs", () => {
  test("each takes its own payment terms; a field left empty falls back to the business-wide one", async () => {
    await businessSettings({ paymentDueDays: 14 });
    await payerAddress();
    await setAutomation({
      agency: { enabled: true, terms: { paymentDueDays: 30 } },
      direct: { enabled: true, terms: { paymentTerms: "Due on receipt (direct, fictional)", paymentDueDays: 0 } },
    });
    await conn.client.query(`update job set lifecycle_status = 'completed', completed_at = now() where id = $1`, [fixture.jobId]);
    const direct = await directJob();

    await automation.autoInvoiceJob(fixture.jobId, "completion");
    await automation.autoInvoiceJob(direct.jobId, "completion");

    const today = new Date().toISOString().slice(0, 10);
    const addDays = (n: number) => new Date(Date.parse(today) + n * 86400000).toISOString().slice(0, 10);
    const [agencyInvoice] = await invoicesFor();
    const [directInvoice] = await invoicesFor(direct.jobId);
    assert.equal(agencyInvoice.due_date, addDays(30));
    assert.equal(directInvoice.due_date, addDays(0));

    const { rows } = await conn.client.query(`select id, identity_snapshot->'terms'->>'paymentTerms' as terms from invoice order by created_at`);
    assert.match(rows[0].terms, /Global terms/, "agency fell back to the wording it did not override");
    assert.match(rows[1].terms, /direct, fictional/);
  });

  test("a direct customer's price is the agreed one; nothing about who pays is decided by automation", async () => {
    await businessSettings();
    await setAutomation({ direct: { enabled: true } });
    const direct = await directJob();
    const out = await automation.autoInvoiceJob(direct.jobId, "completion");
    assert.equal(out.status, "invoiced");
    const { rows } = await conn.client.query(`select billing_customer_id, total_pence from invoice where primary_job_id = $1`, [direct.jobId]);
    assert.equal(rows[0].billing_customer_id, direct.customerId, "the job's own billing customer");
    assert.equal(rows[0].total_pence, 4500);
  });

  test("with no billing address, the booked address is used only if that was explicitly configured", async () => {
    await businessSettings();
    const direct = await directJob();
    await conn.client.query(`update customer set billing_address_lines = null, billing_postcode = null where id = $1`, [direct.customerId]);

    await setAutomation({ direct: { enabled: true }, directUsePropertyAddress: false });
    assert.equal((await automation.autoInvoiceJob(direct.jobId, "completion")).status, "attention");
    assert.deepEqual(await invoicesFor(direct.jobId), []);

    await setAutomation({ direct: { enabled: true }, directUsePropertyAddress: true });
    assert.equal((await automation.autoInvoiceJob(direct.jobId, "completion")).status, "invoiced");
    const { rows } = await conn.client.query(`select billing_address_lines, billing_postcode from customer where id = $1`, [direct.customerId]);
    assert.equal(rows[0].billing_postcode, "WV2 2BB");
  });

  test("an agency job is never given the property address as a billing address, even with that setting on", async () => {
    await businessSettings();
    await setAutomation({ agency: { enabled: true }, directUsePropertyAddress: true });
    await conn.client.query(`update job set lifecycle_status = 'completed', completed_at = now() where id = $1`, [fixture.jobId]);
    const out = await automation.autoInvoiceJob(fixture.jobId, "completion");
    assert.equal(out.status, "attention");
    assert.deepEqual(await invoicesFor(), []);
  });
});

describe("existing behaviour is preserved", () => {
  test("invoice numbers continue the one sequence, with no gaps from automation", async () => {
    await businessSettings();
    await payerAddress();
    await setAutomation({ agency: { enabled: true }, direct: { enabled: true } });
    await conn.client.query(`update job set lifecycle_status = 'completed', completed_at = now() where id = $1`, [fixture.jobId]);
    const direct = await directJob();
    await automation.autoInvoiceJob(fixture.jobId, "completion");
    await automation.autoInvoiceJob(direct.jobId, "completion");
    const { rows } = await conn.client.query<{ number: string }>(`select number from invoice order by number`);
    const [a, b] = rows.map((r) => Number(r.number.replace("BSCJ-", "")));
    assert.equal(rows.length, 2);
    assert.equal(b, a + 1, "consecutive, from the one sequence — no number burned by automation");
  });

  test("an issued invoice stays immutable: automation offers no way to change one", async () => {
    await businessSettings();
    await payerAddress();
    await setAutomation({ agency: { enabled: true } });
    await conn.client.query(`update job set lifecycle_status = 'completed', completed_at = now() where id = $1`, [fixture.jobId]);
    await automation.autoInvoiceJob(fixture.jobId, "completion");
    const [before] = await invoicesFor();
    // Repricing the job afterwards neither changes nor re-issues it.
    await conn.client.query(`update job set price_total_pence = 9900 where id = $1`, [fixture.jobId]);
    await automation.autoInvoiceJob(fixture.jobId, "sweep");
    await automation.runBillingSweep();
    const invoices = await invoicesFor();
    assert.equal(invoices.length, 1);
    assert.equal(invoices[0].total_pence, before.total_pence);
    assert.equal(invoices[0].number, before.number);
  });
});
