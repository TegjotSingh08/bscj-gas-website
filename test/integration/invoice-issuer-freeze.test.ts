process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";
process.env.BSCJ_DOCUMENT_STORE = "local";
const DOC_DIR = process.env.BSCJ_DOCUMENT_DIR ?? "/tmp";
process.env.BSCJ_DOCUMENT_DIR = DOC_DIR;

import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

const { setDbForTesting } = await import("../../src/lib/db/client");
const invoicesLib = await import("../../src/lib/invoices/invoices");
const { getDocument } = await import("../../src/lib/storage/documents");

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
  process.env.BSCJ_DOCUMENT_DIR = DOC_DIR;
});

const admin = () =>
  ({ user: { id: fx.adminUserId, email: "admin@fixture.example.invalid", role: "admin" }, scope: { kind: "all" } }) as never;

const FIRST_BANK = "Account holder: First Fictional Payee trading as Fixture\nSort code: 00-00-00\nAccount number: 00000000";
const SECOND_BANK = "Account holder: SECOND FICTIONAL PAYEE LTD\nSort code: 11-11-11\nAccount number: 11111111";

async function configure(name: string, extra: Record<string, unknown> = {}, paymentInstructions = "Fictional instructions. Pay nobody.") {
  const rows: [string, unknown][] = [
    [
      "business.identity",
      {
        displayName: name,
        legalName: name,
        companyNumber: "00000000",
        addressLines: ["1 Fixture Way", "Wolverhampton"],
        postcode: "WV1 1AA",
        phone: "00000 000000",
        email: "fixture@fixture.example.invalid",
        footerText: "Fictional. Not a real invoice.",
        ...extra,
      },
    ],
    ["invoice.terms", { paymentTerms: "Fictional terms", paymentDueDays: 14, paymentInstructions }],
  ];
  for (const [key, value] of rows) {
    await conn.client.query(
      `insert into business_setting (key, value) values ($1, $2::jsonb) on conflict (key) do update set value = excluded.value`,
      [key, JSON.stringify(value)],
    );
  }
}

/** The shared fixture job is still in progress; an invoice is only raised for completed work (fixture setup only). */
async function completeFixtureJob() {
  await conn.client.query(`update job set lifecycle_status = 'completed', completed_at = now() where id = $1`, [fx.jobId]);
}

async function issueOne() {
  await completeFixtureJob();
  await conn.client.query(
    `update customer set billing_address_lines = '["1 Landlord Way","Wolverhampton"]'::jsonb, billing_postcode = 'WV1 1AA' where id = $1`,
    [fx.landlordId],
  );
  const draft = await invoicesLib.createInvoiceDraft({ session: admin(), jobId: fx.jobId });
  assert.ok(draft.ok && draft.invoiceId);
  const issued = await invoicesLib.issueInvoice({ session: admin(), invoiceId: draft.invoiceId });
  assert.ok(issued.ok, JSON.stringify(issued));
  return draft.invoiceId;
}

const storedPdf = async (invoiceId: string) => {
  const { rows } = await conn.client.query<{ blob_key: string }>(
    `select d.blob_key from invoice i join document d on d.id = i.document_id where i.id = $1`,
    [invoiceId],
  );
  const got = await getDocument(rows[0].blob_key);
  assert.ok(got.ok);
  return Buffer.from((got as { ok: true; bytes: Uint8Array }).bytes);
};
const previewText = async (invoiceId: string) => {
  const preview = await invoicesLib.previewInvoice({ session: admin(), invoiceId });
  assert.ok(preview);
  return { preview, text: preview.svg.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ") };
};

describe("the issuer is frozen onto an invoice at issue", () => {
  test("a new invoice is issued in the branded layout, with the issuer recorded; later settings edits change neither the preview nor the stored PDF", async () => {
    await configure("FROZEN ISSUER LTD");
    const id = await issueOne();

    const [row] = (await conn.client.query<{ identity_snapshot: { layout: number; identity: { displayName: string; legalName: string } } }>(
      `select identity_snapshot from invoice where id = $1`,
      [id],
    )).rows;
    assert.equal(row.identity_snapshot.layout, 2);
    assert.equal(row.identity_snapshot.identity.legalName, "FROZEN ISSUER LTD");

    const pdfBefore = await storedPdf(id);
    const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");

    // The business changes its details afterwards.
    await configure("CHANGED ISSUER LTD", { companyNumber: "99999999", phone: "11111 111111" });

    const { preview, text } = await previewText(id);
    assert.equal(preview.legacyIssuer, false);
    assert.match(text, /FROZEN ISSUER LTD/);
    assert.match(text, /Company number 00000000/);
    assert.doesNotMatch(text, /CHANGED ISSUER|99999999|11111 111111/);
    assert.match(text, /BILL TO/);
    assert.equal(hash(await storedPdf(id)), hash(pdfBefore), "the stored PDF is the same bytes");
    assert.match(pdfBefore.toString("latin1"), /FontFile2/);
  });

  test("editing the payer, the agency's own details or the property afterwards changes no screen and not one byte of the PDF", async () => {
    await configure("FROZEN ISSUER LTD");
    const id = await issueOne();
    const scope = { kind: "organisation", organisationId: fx.organisationId } as never;
    const before = await invoicesLib.loadInvoice(scope, id);
    const listedBefore = (await invoicesLib.listInvoices(scope)).find((row) => row.id === id);
    const pdfBefore = await storedPdf(id);
    const previewBefore = (await previewText(id)).text;

    await conn.client.query(
      `update customer set name = 'CHANGED Payer', company = 'CHANGED Co', email = 'changed@fixture.example.invalid',
              billing_address_lines = '["Changed Street"]'::jsonb, billing_postcode = 'ZZ9 9ZZ' where id = $1`,
      [fx.landlordId],
    );
    await conn.client.query(
      `update agent_organisation set name = 'CHANGED Agency', billing_line1 = 'Changed Agency Road', billing_postcode = 'ZZ8 8ZZ' where id = $1`,
      [fx.organisationId],
    );
    await conn.client.query(
      `update property set street = 'CHANGED Road', postcode = 'ZZ7 7ZZ' where id = (select property_id from job where id = $1)`,
      [fx.jobId],
    );
    await configure("CHANGED ISSUER LTD");

    for (const reader of [scope, { kind: "all" } as never]) {
      const after = await invoicesLib.loadInvoice(reader, id);
      assert.equal(after?.payerName, before?.payerName);
      assert.deepEqual(after?.billingAddress, before?.billingAddress);
      assert.equal(after?.propertyLine, before?.propertyLine);
      assert.equal(after?.payerIsFrozen, true);
      assert.equal(after?.propertyLineIsFrozen, true);
      assert.equal(after?.totalPence, before?.totalPence);
    }
    assert.equal((await invoicesLib.listInvoices(scope)).find((row) => row.id === id)?.payerName, listedBefore?.payerName);
    assert.equal((await previewText(id)).text, previewBefore, "the office preview is word for word what it was");
    assert.deepEqual(await storedPdf(id), pdfBefore);
  });

  test("voiding keeps the issued document, number and frozen details; it is stamped on screen and never re-written", async () => {
    await configure("FROZEN ISSUER LTD");
    const id = await issueOne();
    const row = async () =>
      (await conn.client.query(
        `select number, status, document_id, identity_snapshot, billing_snapshot, issued_at, due_date, total_pence, void_reason from invoice where id = $1`,
        [id],
      )).rows[0] as Record<string, unknown>;
    const before = await row();
    const pdfBefore = await storedPdf(id);

    const voided = await invoicesLib.voidInvoice({ session: admin(), invoiceId: id, reason: "Raised in error (test)" });
    assert.ok(voided.ok, JSON.stringify(voided));

    const after = await row();
    assert.equal(after.status, "void");
    assert.equal(after.void_reason, "Raised in error (test)");
    for (const key of ["number", "document_id", "identity_snapshot", "billing_snapshot", "issued_at", "due_date", "total_pence"]) {
      assert.deepEqual(after[key], before[key], key);
    }
    assert.deepEqual(await storedPdf(id), pdfBefore, "the stored PDF is the document that was issued, unstamped");
    assert.equal(
      await invoicesLib.loadInvoice({ kind: "organisation", organisationId: fx.organisationId } as never, id),
      null,
      "an agency does not see a voided invoice",
    );

    // A replacement is a new invoice with a new number; the voided one is untouched.
    const replacement = await issueOne();
    const [next] = (await conn.client.query<{ number: string }>(`select number from invoice where id = $1`, [replacement])).rows;
    assert.notEqual(next.number, before.number);
    assert.deepEqual(await storedPdf(id), pdfBefore);
  });

  test("a voided invoice is still drawn from what was frozen, not from today's settings", async () => {
    await configure("FROZEN ISSUER LTD");
    const id = await issueOne();
    const voided = await invoicesLib.voidInvoice({ session: admin(), invoiceId: id, reason: "Raised in error (test)" });
    assert.ok(voided.ok, JSON.stringify(voided));
    await configure("CHANGED ISSUER LTD");
    const { text } = await previewText(id);
    assert.match(text, /FROZEN ISSUER LTD/);
    assert.doesNotMatch(text, /CHANGED ISSUER/);
    assert.match(text, /VOID/);
  });

  test("replacing the bank account later rewrites no issued invoice; only drafts and new issues use the new one", async () => {
    await configure("FROZEN ISSUER LTD", {}, FIRST_BANK);
    const first = await issueOne();
    const pdfBefore = await storedPdf(first);
    const snapshot = async (id: string) =>
      (await conn.client.query<{ identity_snapshot: { terms: { paymentInstructions: string } } }>(
        `select identity_snapshot from invoice where id = $1`,
        [id],
      )).rows[0].identity_snapshot.terms.paymentInstructions;
    assert.equal(await snapshot(first), FIRST_BANK, "the exact wording is what was frozen");

    await configure("FROZEN ISSUER LTD", {}, SECOND_BANK);

    const { text } = await previewText(first);
    for (const words of ["First Fictional Payee trading as Fixture", "00-00-00", "00000000"]) assert.ok(text.includes(words), words);
    assert.doesNotMatch(text, /SECOND FICTIONAL|11-11-11|11111111/);
    assert.equal(await snapshot(first), FIRST_BANK);
    assert.deepEqual(await storedPdf(first), pdfBefore, "the stored PDF is the same bytes");

    const voided = await invoicesLib.voidInvoice({ session: admin(), invoiceId: first, reason: "Raised in error (test)" });
    assert.ok(voided.ok, JSON.stringify(voided));
    assert.match((await previewText(first)).text, /00-00-00/, "voiding does not move it to the new account");

    const second = await issueOne();
    assert.equal(await snapshot(second), SECOND_BANK);
    assert.match((await previewText(second)).text, /SECOND FICTIONAL PAYEE LTD/);
    assert.match((await previewText(second)).text, /FROZEN ISSUER LTD/, "the issuer and the payee are separate settings");
  });

  test("an invoice issued before the issuer was recorded keeps the original layout and gets NO issuer details invented from today's settings", async () => {
    await configure("TODAYS COMPANY LTD");
    const id = await issueOne();
    // Make it look like one issued before snapshots existed.
    await conn.client.query(`update invoice set identity_snapshot = null where id = $1`, [id]);
    const { preview, text } = await previewText(id);
    assert.equal(preview.legacyIssuer, true);
    await conn.client.query(`update invoice set billing_snapshot = null where id = $1`, [id]);
    assert.equal((await invoicesLib.loadInvoice({ kind: "all" } as never, id))?.payerIsFrozen, false, "labelled as today's record on screen");
    assert.doesNotMatch(text, /TODAYS COMPANY/);
    assert.doesNotMatch(text, /BILL TO/, "the original layout, not the branded one");
    assert.match(text, /Invoice no:/);
  });

  test("an invoice snapshot written before layouts were versioned reads as the original layout", async () => {
    await configure("FROZEN ISSUER LTD");
    const id = await issueOne();
    await conn.client.query(`update invoice set identity_snapshot = identity_snapshot - 'layout' where id = $1`, [id]);
    const { text } = await previewText(id);
    assert.match(text, /Invoice no:/);
    assert.doesNotMatch(text, /BILL TO/);
    assert.match(text, /FROZEN ISSUER LTD/, "its own frozen issuer is still honoured");
  });

  test("a draft is previewed in the branded layout from today's settings", async () => {
    await configure("TODAYS COMPANY LTD");
    await completeFixtureJob();
    await conn.client.query(
      `update customer set billing_address_lines = '["1 Landlord Way","Wolverhampton"]'::jsonb, billing_postcode = 'WV1 1AA' where id = $1`,
      [fx.landlordId],
    );
    const draft = await invoicesLib.createInvoiceDraft({ session: admin(), jobId: fx.jobId });
    assert.ok(draft.ok && draft.invoiceId);
    const { text } = await previewText(draft.invoiceId);
    assert.match(text, /TODAYS COMPANY LTD/);
    assert.match(text, /BILL TO/);
    assert.match(text, /DRAFT/);
  });
});
