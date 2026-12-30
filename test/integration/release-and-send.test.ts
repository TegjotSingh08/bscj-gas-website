process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";
process.env.TZ = "UTC";

import { after, before, beforeEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";
import type { Session } from "../../src/lib/auth/session";

/**
 * Releasing a certificate emails it there and then, for the office and for a lead engineer.
 * Nothing leaves this process: the provider and the file store are both replaced.
 */
let sent: { to: string; attachments: number }[] = [];
let answer: { status: string; reason?: string } = { status: "sent" };
let stored = true;
mock.module("@/lib/email/send", {
  namedExports: {
    sendOutboxEmail: async (input: { to: string; attachments?: unknown[] }) => {
      if (answer.status === "sent") sent.push({ to: input.to, attachments: input.attachments?.length ?? 0 });
      return answer.status === "sent" ? { status: "sent", id: "x" } : answer;
    },
    internalNotificationRecipient: () => "bscj@fixture.example.invalid",
    MAX_ATTACHMENT_BYTES: 15 * 1024 * 1024,
  },
});
mock.module("@/lib/storage/documents", {
  namedExports: {
    getDocument: async () => (stored ? { ok: true, bytes: new Uint8Array([1]) } : { ok: false, error: "down" }),
    putDocument: async () => ({ ok: true, key: "k" }),
    deleteDocument: async () => true,
    newDocumentKey: () => "k",
    storageStatus: () => ({ ready: true }),
  },
});
mock.module("@/lib/config/origin", { namedExports: { resolveAppOrigin: () => ({ ok: true, origin: "https://fixture.example.invalid" }) } });

const { setDbForTesting } = await import("../../src/lib/db/client");
const { certificateEmailNotes, recordDetailsFor, releaseAndSend, releaseFromPhone } = await import("../../src/lib/documents/release-and-send");
const { queueCertificateEmail, requeueCertificateEmail, returnCertificateForCorrection } = await import("../../src/lib/documents/certificates");
const { setLeadEngineer } = await import("../../src/lib/engineers/lead");
const { drainOutbox } = await import("../../src/lib/notifications/outbox");
const { sendNow } = await import("../../src/lib/notifications/send-now");
const { readOverview } = await import("../../src/lib/ops/overview");

let conn: Connection;
let fx: Fixture;
const q = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => conn.client.query(sql, params).then((r) => r.rows as T[]);
before(async () => { await start(); conn = await connect(); setDbForTesting(conn.db as never); });
after(async () => { setDbForTesting(null); await stop(); });
beforeEach(async () => {
  await reset(conn);
  fx = await seed(conn);
  sent = []; answer = { status: "sent" }; stored = true;
  await q(`update job set assigned_engineer_id = $1 where id = $2`, [fx.engineerUserId, fx.jobId]);
});
const as = (role: "admin" | "engineer" | "agent_owner", id: string): Session =>
  ({ user: { id, name: "Fixture", email: `${role}@fixture.example.invalid`, role }, scope: role === "admin" ? { kind: "all" } : role === "engineer" ? { kind: "assigned", userId: id } : { kind: "organisation", organisationId: fx.organisationId } }) as never;
const office = () => as("admin", fx.adminUserId);
const engineer = () => as("engineer", fx.engineerUserId);
const makeLead = async (lead = true) => assert.ok((await setLeadEngineer({ session: office(), userId: fx.engineerUserId, lead })).ok);
const typed = { certificateNumber: "FIX-1", inspectionDate: "2026-12-28", nextDueDate: "2027-12-27", correctionReason: null as string | null, landlordDetailsConfirmed: true };
const input = (session: Session, details: typeof typed = typed, documentId = fx.documentIds[0]!) => ({ session, jobId: fx.jobId, documentId, details, today: "2026-12-30" });
const privateJob = () => q(`update job set agent_organisation_id = null where id = $1`, [fx.jobId]);
const record = (fields: Record<string, string>) =>
  q(`insert into certificate_draft (job_id, fields, revision, submitted_at, submitted_document_id) values ($1, $2::jsonb, 3, now(), $3)`, [fx.jobId, JSON.stringify(fields), fx.documentIds[0]]);
const signed = { certNo: "BSCJ-FIXT01", sigDate: "28/12/2026", nextInspection: "27/12/2027", landlordName: "Ada Fixture", landlordAddress: "1 Real Road" };
const emails = () => q<{ state: string; attempts: number; last_error: string | null; recipient: string }>(`select state, attempts, last_error, recipient from outbound_email where kind = 'certificate-release' order by created_at`);
const issued = () => q<{ certificate_number: string; next_due_date: string; issued_by: string }>(`select certificate_number, next_due_date::text, issued_by from certificate where status = 'issued'`);

describe("the office releases", () => {
  test("the PDF goes to whoever is ticked straight away, once", async () => {
    const result = await releaseAndSend({ ...input(office()), recipients: ["agent"] });
    assert.ok(result.ok && /has been sent/.test(result.message), JSON.stringify(result));
    assert.deepEqual(sent, [{ to: "agency@fixture.example.invalid", attachments: 1 }]);
    await drainOutbox();
    assert.equal(sent.length, 1, "the timer finds nothing left to do");
  });

  test("nobody ticked, nobody emailed", async () => {
    assert.ok((await releaseAndSend({ ...input(office()), recipients: [] })).ok);
    assert.deepEqual([sent, await emails(), (await issued()).length], [[], [], 1]);
  });

  test("an email that cannot go leaves the certificate issued, says why, and is tried again", async () => {
    answer = { status: "failed", reason: "timeout" };
    const result = await releaseAndSend({ ...input(office()), recipients: ["agent"] });
    assert.ok(result.ok && /has not gone yet/.test(result.message) && /tried again/.test(result.message), JSON.stringify(result));
    assert.equal((await issued()).length, 1);
    assert.equal((await emails())[0]!.state, "pending");
    answer = { status: "sent" };
    await q(`update outbound_email set updated_at = now() - interval '10 minutes'`);
    await drainOutbox();
    assert.equal(sent.length, 1);
  });

  test("a stored PDF that cannot be fetched is named, instead of saying queued for ever", async () => {
    stored = false;
    const result = await releaseAndSend({ ...input(office()), recipients: ["agent"] });
    assert.ok(result.ok && /stored PDF could not be fetched/.test(result.message), JSON.stringify(result));
    assert.deepEqual((await emails()).map((e) => [e.state, e.attempts, e.last_error]), [["pending", 0, "document_unavailable"]]);
  });

  test("a refused address stops, and sending again goes straight away", async () => {
    answer = { status: "failed", reason: "recipient_not_allowed" };
    const result = await releaseAndSend({ ...input(office()), recipients: ["agent"] });
    assert.ok(result.ok && /was not sent/.test(result.message));
    answer = { status: "sent" };
    const [certificate] = await q<{ id: string }>(`select id from certificate`);
    const again = await requeueCertificateEmail({ session: office(), certificateId: certificate!.id, recipient: "agent" });
    assert.ok(again.ok);
    assert.equal((await sendNow(again.queuedIds!)).sent, true);
    assert.equal(sent.length, 1);
  });

  test("only what was just approved is sent, not everything waiting", async () => {
    const other = await q<{ id: string }>(`insert into outbound_email (job_id, kind, recipient, idempotency_key) values ($1, 'late-booking', 'internal', 'late-booking:x:internal') returning id`, [fx.jobId]);
    await releaseAndSend({ ...input(office()), recipients: ["customer"] });
    assert.deepEqual(sent.map((s) => s.to), ["ada@fixture.example.invalid"]);
    assert.deepEqual(await q(`select state, attempts from outbound_email where id = $1`, [other[0]!.id]), [{ state: "pending", attempts: 0 }]);
    assert.equal((await sendNow([])).sent, false);
  });
});

describe("a lead engineer releases", () => {
  test("an ordinary engineer and an agency cannot, even for the engineer's own job", async () => {
    for (const session of [engineer(), as("engineer", fx.otherEngineerUserId)]) {
      assert.equal((await releaseFromPhone(input(session))).ok, false);
      assert.equal((await releaseAndSend({ ...input(session), recipients: ["agent"] })).ok, false);
    }
    await assert.rejects(releaseAndSend({ ...input(as("agent_owner", fx.agentUserId)), recipients: ["agent"] }));
    assert.equal((await releaseFromPhone(input(as("agent_owner", fx.agentUserId)))).ok, false);
    assert.deepEqual([await issued(), sent], [[], []]);
  });

  test("private work goes to the customer, with the number and dates taken from the signed record", async () => {
    await privateJob();
    await makeLead();
    await record(signed);
    const result = await releaseFromPhone(input(engineer(), { ...typed, certificateNumber: "FORGED", nextDueDate: "2099-01-01" }));
    assert.ok(result.ok && /has been sent/.test(result.message), JSON.stringify(result));
    assert.ok(!/@/.test(result.message), "no address reaches a lead");
    assert.deepEqual(await issued(), [{ certificate_number: "BSCJ-FIXT01", next_due_date: "2027-12-27", issued_by: fx.engineerUserId }]);
    assert.deepEqual(sent, [{ to: "ada@fixture.example.invalid", attachments: 1 }]);
    const notes = [...(await certificateEmailNotes(fx.jobId))!.values()];
    assert.equal(notes.length, 1);
    assert.match(notes[0]!, /^Emailed to the customer/);
    assert.ok(!/@/.test(notes[0]!));
    assert.equal((await q(`select 1 from audit_event where kind = 'certificate.released' and actor_user_id = $1`, [fx.engineerUserId])).length, 1);
  });

  test("agency work goes to the agency and never to the landlord instead", async () => {
    await makeLead();
    assert.ok((await releaseFromPhone(input(engineer()))).ok);
    assert.deepEqual(sent.map((s) => s.to), ["agency@fixture.example.invalid"]);
  });

  test("with no address it is still issued, and they are told it was not emailed", async () => {
    await makeLead();
    await privateJob();
    await q(`update customer set email = null`);
    const result = await releaseFromPhone(input(engineer()));
    assert.ok(result.ok && /not emailed/.test(result.message), JSON.stringify(result));
    assert.deepEqual([(await issued()).length, sent], [1, []]);
  });

  test("an uploaded PDF still has to be typed and confirmed, and a record without the landlord is refused", async () => {
    await makeLead();
    assert.equal(await recordDetailsFor(fx.jobId, fx.documentIds[0]!), null);
    assert.equal((await releaseFromPhone(input(engineer(), { ...typed, landlordDetailsConfirmed: false }))).ok, false);
    assert.equal((await releaseFromPhone(input(engineer(), { ...typed, certificateNumber: "" }))).ok, false);
    await record({ ...signed, landlordAddress: "" });
    assert.equal((await releaseFromPhone(input(engineer()))).ok, false);
    assert.deepEqual([await issued(), sent], [[], []]);
  });

  test("it stops with the setting, and sending back stays with the office", async () => {
    await makeLead();
    await assert.rejects(returnCertificateForCorrection({ session: engineer(), jobId: fx.jobId, documentId: fx.documentIds[0]!, reason: "Wrong" }));
    assert.ok((await releaseFromPhone(input(engineer()))).ok);
    await makeLead(false);
    const [certificate] = await q<{ id: string }>(`select id from certificate`);
    assert.equal((await queueCertificateEmail({ session: engineer(), certificateId: certificate!.id, recipients: ["customer"] })).ok, false);
    assert.equal((await releaseFromPhone(input(engineer(), { ...typed, certificateNumber: "FIX-2", correctionReason: "x" }, fx.documentIds[1]!))).ok, false);
  });
});

test("the overview counts an email that has been waiting too long, and not one that has just been queued", async () => {
  await q(`insert into outbound_email (job_id, kind, recipient, idempotency_key, created_at) values ($1, 'late-booking', 'internal', 'late-booking:new:internal', now()), ($1, 'late-booking', 'internal', 'late-booking:old:internal', now() - interval '2 hours')`, [fx.jobId]);
  assert.equal((await readOverview({ kind: "all" }))!.stuckMessages, 1);
});
