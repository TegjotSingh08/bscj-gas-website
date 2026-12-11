process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";
process.env.BSCJ_DOCUMENT_STORE = "local";
process.env.BSCJ_DOCUMENT_DIR ??= "/tmp";
// A server clock in UTC, as the deployment's is.
process.env.TZ = "UTC";

import { test, describe, before, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";
import { pdfPages } from "../support/pdf-pages";

const { setDbForTesting } = await import("../../src/lib/db/client");
const invoicesLib = await import("../../src/lib/invoices/invoices");
const { readDocumentFor } = await import("../../src/lib/documents/certificates");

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
const admin = () =>
  ({ user: { id: fx.adminUserId, email: "admin@fixture.example.invalid", role: "admin" }, scope: { kind: "all" } }) as never;

async function setting(key: string, value: unknown) {
  await q(`insert into business_setting (key, value) values ($1, $2::jsonb) on conflict (key) do update set value = excluded.value`, [key, JSON.stringify(value)]);
}
async function configure(terms: Record<string, unknown> = { paymentTerms: "Fictional terms", paymentDueDays: 14, paymentInstructions: "Pay nobody." }) {
  await setting("business.identity", {
    displayName: "FICTIONAL ISSUER LTD", legalName: "FICTIONAL ISSUER LTD", addressLines: ["1 Fixture Way"], postcode: "WV1 1AA",
    email: "fixture@fixture.example.invalid", footerText: "Fictional.",
  });
  await setting("invoice.terms", terms);
  await q(`update job set lifecycle_status = 'completed', completed_at = now() where id = $1`, [fx.jobId]);
  await q(`update customer set billing_address_lines = '["1 Landlord Way"]'::jsonb, billing_postcode = 'WV1 1AA' where id = $1`, [fx.landlordId]);
}

async function at<T>(instant: string, work: () => Promise<T>): Promise<T> {
  mock.timers.enable({ apis: ["Date"], now: new Date(instant) });
  try {
    return await work();
  } finally {
    mock.timers.reset();
  }
}

const load = async (id: string) => (await invoicesLib.loadInvoice({ kind: "all" } as never, id))!;
const previewText = async (id: string) =>
  (await invoicesLib.previewInvoice({ session: admin(), invoiceId: id }))!.svg.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const pdfText = async (id: string) => {
  const document = await readDocumentFor({ kind: "all" } as never, (await load(id)).documentId!);
  assert.ok(document.ok);
  return { bytes: Buffer.from(document.bytes), text: pdfPages(document.bytes).pages.flat().map((t) => t.text).join(" | ") };
};
async function draft() {
  const made = await invoicesLib.createInvoiceDraft({ session: admin(), jobId: fx.jobId });
  assert.ok(made.ok && made.invoiceId, JSON.stringify(made));
  return made.invoiceId;
}
async function issue(id: string) {
  const result = await invoicesLib.issueInvoice({ session: admin(), invoiceId: id });
  assert.ok(result.ok, JSON.stringify(result));
}

describe("a single-job invoice is dated by the London calendar", () => {
  for (const [name, instant, dated, due] of [
    ["just after midnight in summer", "2026-06-30T23:30:00Z", "2026-07-01", "2026-07-15"],
    ["just before midnight in summer", "2026-06-30T22:30:00Z", "2026-06-30", "2026-07-14"],
    ["just before the new year", "2026-12-31T23:30:00Z", "2026-12-31", "2027-01-14"],
    ["just after the new year", "2027-01-01T00:30:00Z", "2027-01-01", "2027-01-15"],
    ["the night the clocks go forward", "2027-03-28T23:30:00Z", "2027-03-29", "2027-04-12"],
    ["the night the clocks go back", "2027-10-30T23:30:00Z", "2027-10-31", "2027-11-14"],
    ["the first winter midnight after it", "2027-10-31T23:30:00Z", "2027-10-31", "2027-11-14"],
  ] as const) {
    test(`${name}: ${instant} is dated ${dated} and due ${due}`, async () => {
      await configure();
      const printed = (iso: string) => iso.split("-").reverse().join("/");
      await at(instant, async () => {
        const id = await draft();
        const shown = await previewText(id);
        assert.ok(shown.includes(printed(dated)) && shown.includes(printed(due)), "the draft shows today's London date");
        await issue(id);
        const invoice = await load(id);
        assert.deepEqual([invoice.issuedOn, invoice.dueDate], [dated, due]);
        assert.equal((invoice.billingSnapshot as { issuedOn: string }).issuedOn, dated);
        assert.equal((await invoicesLib.listInvoices({ kind: "organisation", organisationId: fx.organisationId } as never))[0].issuedOn, dated);
        const { text } = await pdfText(id);
        assert.ok(text.includes(printed(dated)) && text.includes(printed(due)), text);
        assert.ok((await previewText(id)).includes(printed(dated)));
      });
    });
  }
});

describe("invoices issued before this change keep their dates", () => {
  test("no recorded date: screens and preview show the UTC day its PDF was drawn with, and the PDF is untouched", async () => {
    await configure();
    const id = await at("2026-06-30T23:30:00Z", async () => {
      const made = await draft();
      await issue(made);
      return made;
    });
    // As the earlier build left it: dated 30 June, due 14 July, with no recorded issue date.
    await q(`update invoice set billing_snapshot = billing_snapshot - 'issuedOn', due_date = '2026-07-14' where id = $1`, [id]);
    const before = (await pdfText(id)).bytes;
    const invoice = await load(id);
    assert.deepEqual([invoice.issuedOn, invoice.dueDate], ["2026-06-30", "2026-07-14"]);
    assert.match(await previewText(id), /30\/06\/2026/);
    assert.equal((await invoicesLib.listInvoices({ kind: "all" } as never))[0].issuedOn, "2026-06-30");
    assert.deepEqual((await pdfText(id)).bytes, before);
    assert.equal((await q(`select to_char(due_date, 'YYYY-MM-DD') as d from invoice where id = $1`, [id]))[0].d, "2026-07-14");
  });
});

describe("a payment date is a London date too", () => {
  test("today in London is accepted just after midnight in summer; tomorrow is not", async () => {
    await configure();
    const id = await draft();
    await issue(id);
    await at("2026-06-30T23:30:00Z", async () => {
      const tomorrow = await invoicesLib.markInvoicePaid({ session: admin(), invoiceId: id, paidOn: "2026-07-02", note: null });
      assert.ok(!tomorrow.ok && /future/.test(tomorrow.error));
      assert.ok((await invoicesLib.markInvoicePaid({ session: admin(), invoiceId: id, paidOn: "2026-07-01", note: null })).ok);
    });
  });

  test("late in a winter evening, the next day is still the future", async () => {
    await configure();
    const id = await draft();
    await issue(id);
    await at("2026-12-01T20:00:00Z", async () => {
      assert.equal((await invoicesLib.markInvoicePaid({ session: admin(), invoiceId: id, paidOn: "2026-12-02", note: null })).ok, false);
      assert.ok((await invoicesLib.markInvoicePaid({ session: admin(), invoiceId: id, paidOn: "2026-12-01", note: null })).ok);
    });
  });
});

describe("monthly terms are not applied to anyone else", () => {
  test("with no terms configured, a landlord-paid job of a monthly agency cannot be issued and shows no due date", async () => {
    await configure({ paymentInstructions: "Pay nobody." });
    await q(`update agent_organisation set invoice_payer = 'agency', billing_cycle = 'monthly' where id = $1`, [fx.organisationId]);
    const id = await draft();
    const preview = (await invoicesLib.previewInvoice({ session: admin(), invoiceId: id }))!;
    assert.deepEqual(preview.blockers.map((b) => [b.code, b.fields]), [["configuration", ["paymentTerms"]]]);
    assert.doesNotMatch(preview.svg, /14 days/);
    assert.equal((await invoicesLib.issueInvoice({ session: admin(), invoiceId: id })).ok, false);
    assert.equal((await load(id)).dueDate, null);
  });
});
