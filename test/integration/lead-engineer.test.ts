process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";
process.env.BSCJ_DOCUMENT_STORE = "local";
process.env.BSCJ_DOCUMENT_DIR ??= "/tmp";
process.env.TZ = "UTC";

import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";
import { setDbForTesting } from "../../src/lib/db/client";
import type { Session } from "../../src/lib/auth/session";
import { loadCertificateDraft, saveCertificateDraft } from "../../src/lib/documents/certificate-drafts";
import { readDocumentFor } from "../../src/lib/documents/certificates";
import { listIssuedCertificates, listOpenCertificates } from "../../src/lib/documents/engineer-certificates";
import { engineerView, isLeadEngineer, setLeadEngineer } from "../../src/lib/engineers/lead";
import { getAssignedJob, listEngineerJobs, listJobsBetween } from "../../src/lib/jobs/engineer-queries";
import { completeWork, startWork } from "../../src/lib/jobs/work-actions";
import { websiteVisitsFor } from "../../src/lib/ops/engineer-website-visits";

/**
 * A lead engineer sees everybody's work. The one new thing they can do with it, releasing a
 * certificate, is tested in release-and-send.test.ts.
 * The job here is given to the *other* engineer throughout, unless a test says so.
 */
let conn: Connection;
let fx: Fixture;
before(async () => { await start(); conn = await connect(); setDbForTesting(conn.db as never); });
after(async () => { setDbForTesting(null); await stop(); });
beforeEach(async () => {
  await reset(conn);
  fx = await seed(conn);
  await q(`update job set assigned_engineer_id = $1, lifecycle_status = 'engineer_assigned', appointment_start = '2026-12-28T11:00:00Z', appointment_end = '2026-12-28T11:45:00Z' where id = $2`, [fx.otherEngineerUserId, fx.jobId]);
});
const q = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => conn.client.query(sql, params).then((r) => r.rows as T[]);
const as = (role: "admin" | "engineer", id: string): Session =>
  ({ user: { id, name: "Fixture", email: `${role}@fixture.example.invalid`, role }, scope: role === "admin" ? { kind: "all" } : { kind: "assigned", userId: id } }) as never;
const office = () => as("admin", fx.adminUserId);
const engineer = () => as("engineer", fx.engineerUserId);
const makeLead = async (lead = true) => assert.ok((await setLeadEngineer({ session: office(), userId: fx.engineerUserId, lead })).ok);
const from = new Date("2026-12-01T00:00:00Z");
const to = new Date("2027-01-01T00:00:00Z");

describe("who is a lead engineer", () => {
  test("nobody until the office says so, and it can be taken back, both on the record", async () => {
    assert.equal(await isLeadEngineer(fx.engineerUserId), false);
    await makeLead();
    assert.equal(await isLeadEngineer(fx.engineerUserId), true);
    assert.equal(await isLeadEngineer(fx.otherEngineerUserId), false);
    await makeLead(false);
    assert.equal(await isLeadEngineer(fx.engineerUserId), false);
    assert.deepEqual((await q<{ kind: string }>(`select kind from audit_event where kind like 'engineer.lead%' order by created_at`)).map((r) => r.kind), ["engineer.lead_granted", "engineer.lead_removed"]);
  });

  test("an engineer cannot grant it, and only an engineer can hold it", async () => {
    await assert.rejects(setLeadEngineer({ session: engineer(), userId: fx.engineerUserId, lead: true }));
    for (const userId of [fx.agentUserId, fx.adminUserId, "nonsense", "00000000-0000-4000-8000-00000000ffff"]) {
      assert.equal((await setLeadEngineer({ session: office(), userId, lead: true })).ok, false, userId);
      assert.equal(await isLeadEngineer(userId), false);
    }
  });

  test("it widens what is read and leaves the session's own scope alone", async () => {
    assert.deepEqual(await engineerView(engineer()), { lead: false, view: engineer().scope });
    await makeLead();
    const session = engineer();
    assert.deepEqual(await engineerView(session), { lead: true, view: { kind: "all" } });
    assert.deepEqual(session.scope, engineer().scope);
    // A setting left on an account that is no longer an engineer opens nothing.
    const agent = { user: { ...session.user, role: "agent_owner" }, scope: { kind: "organisation", organisationId: fx.organisationId } } as never as Session;
    assert.equal((await engineerView(agent)).lead, false);
  });
});

describe("what each engineer sees", () => {
  const all = async () => {
    const { view, lead } = await engineerView(engineer());
    const contact = lead ? "always" as const : "while_needed" as const;
    return {
      calendar: (await listJobsBetween(view, from, to, contact)).length,
      jobs: (await listEngineerJobs(view, { list: "all", search: "", page: 0, contact })).total,
      job: await getAssignedJob(view, fx.jobId, contact),
      certificates: (await listOpenCertificates(view))?.length,
    };
  };

  test("another engineer's visit is not there, until they are a lead", async () => {
    await q(`update job set lifecycle_status = 'in_progress' where id = $1`, [fx.jobId]);
    assert.deepEqual(await all(), { calendar: 0, jobs: 0, job: null, certificates: 0 });
    await makeLead();
    const seen = await all();
    assert.deepEqual([seen.calendar, seen.jobs, seen.certificates], [1, 1, 1]);
    assert.equal(seen.job!.assignedTo, "Other Fixture Engineer");
    await makeLead(false);
    assert.equal((await all()).job, null);
  });

  test("a lead still sees who a finished job was for; no price or email is on it", async () => {
    await q(`update job set lifecycle_status = 'completed', completed_at = now() where id = $1`, [fx.jobId]);
    await q(`insert into certificate (job_id, property_id, certificate_number, inspection_date, next_due_date, document_id) values ($1, $2, 'FIX-9', '2026-12-28', '2027-12-27', $3)`, [fx.jobId, fx.propertyId, fx.documentIds[0]]);
    await makeLead();
    const { job } = await all();
    assert.equal(job!.customerName, "Ada Fixture");
    assert.ok(!/[Pp]ence|£|@/.test(JSON.stringify(job)));
    // The engineer whose visit it was, who is not a lead, still loses it as before.
    const own = await getAssignedJob(as("engineer", fx.otherEngineerUserId).scope, fx.jobId);
    assert.deepEqual([own!.customerName, own!.detailsClosed], [null, true]);
  });

  test("the lists split to do from done, and search reads the address, the postcode and the reference literally", async () => {
    await makeLead();
    const { view } = await engineerView(engineer());
    const total = async (list: "upcoming" | "done" | "all", search = "") => (await listEngineerJobs(view, { list, search, page: 0, contact: "always" })).total;
    assert.deepEqual([await total("upcoming"), await total("done"), await total("all")], [1, 0, 1]);
    for (const term of ["fixture street", "WV11AA", "wv1 1aa", "FIXT01", "Ada"]) assert.equal(await total("all", term), 1, term);
    for (const term of ["%", "_", "\\", "nowhere"]) assert.equal(await total("all", term), 0, term);
    await q(`update job set lifecycle_status = 'completed', completed_at = now() where id = $1`, [fx.jobId]);
    assert.deepEqual([await total("upcoming"), await total("done")], [0, 1]);
  });
});

test("a lead cannot start, finish, open the form of or write the record for a visit that is not theirs", async () => {
  await makeLead();
  assert.equal((await startWork({ session: engineer(), jobId: fx.jobId })).ok, false);
  await q(`update job set lifecycle_status = 'in_progress' where id = $1`, [fx.jobId]);
  assert.equal((await completeWork({ session: engineer(), jobId: fx.jobId })).ok, false);
  assert.equal((await loadCertificateDraft({ session: engineer(), jobId: fx.jobId })).ok, false);
  assert.equal((await saveCertificateDraft({ session: engineer(), jobId: fx.jobId, fields: { certNo: "X" }, expectedRevision: 0 })).ok, false);
  assert.deepEqual(await q(`select lifecycle_status, (select count(*)::int from certificate_draft) as drafts from job where id = $1`, [fx.jobId]), [{ lifecycle_status: "in_progress", drafts: 0 }]);

  await q(`update job set assigned_engineer_id = $1 where id = $2`, [fx.engineerUserId, fx.jobId]);
  assert.ok((await saveCertificateDraft({ session: engineer(), jobId: fx.jobId, fields: { certNo: "X" }, expectedRevision: 0 })).ok, "and can once it is");
});

test("a lead may be served any certificate and never an invoice", async () => {
  const kind = async (value: string) => q(`update document set kind = $2 where id = $1`, [fx.documentIds[0], value]);
  const status = async (lead: boolean) => {
    const result = await readDocumentFor(engineer().scope, fx.documentIds[0]!, lead);
    return result.ok ? 200 : result.status;
  };
  assert.equal(await status(false), 404);
  // 503 is past the permission check: the fixture has a row and no file behind it.
  assert.equal(await status(true), 503);
  await kind("invoice");
  assert.equal(await status(true), 404);
  await q(`update job set assigned_engineer_id = $1 where id = $2`, [fx.engineerUserId, fx.jobId]);
  assert.equal(await status(true), 404, "not even for their own visit");
});

test("a certificate moves from to write, to draft, to the office, to sent back, to issued", async () => {
  await q(`delete from document`);
  await q(`update job set assigned_engineer_id = $1 where id = $2`, [fx.engineerUserId, fx.jobId]);
  const open = async () => (await listOpenCertificates(engineer().scope))!;
  const stage = async () => (await open())[0]?.stage;
  assert.equal(await stage(), undefined, "nothing to write before the visit starts");
  await q(`update job set lifecycle_status = 'in_progress' where id = $1`, [fx.jobId]);
  assert.equal(await stage(), "to_write");
  assert.ok((await saveCertificateDraft({ session: engineer(), jobId: fx.jobId, fields: { certNo: "FIX-1" }, expectedRevision: 0 })).ok);
  assert.equal(await stage(), "draft");

  const file = async (at: string) => (await q<{ id: string }>(`insert into document (job_id, kind, filename, blob_key, content_type, size_bytes, uploaded_at) values ($1, 'certificate', 'r.pdf', gen_random_uuid()::text, 'application/pdf', 10, $2) returning id`, [fx.jobId, at]))[0]!.id;
  const first = await file("2026-12-28T12:00:00Z");
  assert.deepEqual([(await open())[0]!.stage, (await open())[0]!.waitingDocumentId], ["with_office", first]);
  await q(`update document set returned_at = '2026-12-28T13:00:00Z', return_reason = 'A reading is missing', returned_by = $2 where id = $1`, [first, fx.adminUserId]);
  assert.deepEqual([(await open())[0]!.stage, (await open())[0]!.returnReason], ["sent_back", "A reading is missing"]);
  const second = await file("2026-12-28T14:00:00Z");
  assert.equal(await stage(), "with_office");
  await q(`insert into certificate (job_id, property_id, certificate_number, inspection_date, next_due_date, document_id) values ($1, $2, 'FIX-1', '2026-12-28', '2027-12-27', $3)`, [fx.jobId, fx.propertyId, second]);
  assert.deepEqual(await open(), []);

  const issued = (await listIssuedCertificates(engineer().scope, "fix-1"))!;
  assert.deepEqual(issued.map((c) => [c.certificateNumber, c.nextDueDate, c.documentId, c.current]), [["FIX-1", "2027-12-27", second, true]]);
  assert.deepEqual(await listIssuedCertificates(engineer().scope, "%"), []);
  assert.deepEqual(await listIssuedCertificates(as("engineer", fx.otherEngineerUserId).scope), [], "nobody else's");
});

test("the standalone boiler service never asks for a gas safety record", async () => {
  await q(`update job set assigned_engineer_id = $1, lifecycle_status = 'in_progress', product_id = 'boiler-service' where id = $2`, [fx.engineerUserId, fx.jobId]);
  assert.deepEqual(await listOpenCertificates(engineer().scope), []);
});

test("bookings from the website reach a lead only, without the price or the email address", async () => {
  const now = new Date("2026-12-28T09:00:00Z");
  const lines = ["Service: CP12 + Annual Boiler Service", "Customer: Synthetic Landlord", "Phone: +447700900555", "Email: synthetic@fixture.example.invalid", "Customer type: Landlord", "Property: 7 Private Road, Wolverhampton, WV1 1AB", "Access notes: Ring the top bell", "Appliances: 2", "Price: £90 total (£90 base)", "Terms accepted: v2026-08-31", "Booking source: website"];
  let reads = 0;
  const events = async () => {
    reads += 1;
    return [{ id: "bscjsynthetic", status: "confirmed", start: new Date("2026-12-29T11:00:00Z"), end: new Date("2026-12-29T12:00:00Z"), createdAt: new Date("2026-12-23T12:00:00Z"), description: lines.join("\n") }];
  };
  assert.deepEqual(await websiteVisitsFor(false, now, events), { status: "hidden" });
  assert.equal(reads, 0, "the calendar is not even read");
  const seen = await websiteVisitsFor(true, now, events);
  assert.ok(seen.status === "ok" && seen.visits.length === 1, JSON.stringify(seen));
  const [visit] = seen.visits;
  assert.deepEqual([visit!.customerName, visit!.phone, visit!.accessNotes], ["Synthetic Landlord", "+447700900555", "Ring the top bell"]);
  assert.ok(!/£|@|[Pp]rice|[Pp]ence/.test(JSON.stringify(seen)));
  assert.deepEqual(await websiteVisitsFor(true, now, async () => { throw new Error("down"); }), { status: "unavailable" });
});
