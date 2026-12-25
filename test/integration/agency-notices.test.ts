process.env.BSCJ_APP_ORIGIN = "https://pilot.example.invalid";
process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";

import { test, describe, before, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

/**
 * Telling an agency that a job needs it. The queue, the worker and the database are real; the email
 * provider is a stand-in and nothing leaves the machine.
 */

let sent: { kind: string; to: string; key: string; subject: string; text: string; html: string }[] = [];
let mail: "ok" | "timeout" = "ok";
mock.module("@/lib/email/send", {
  namedExports: {
    sendOutboxEmail: async (input: { kind: string; to: string; reference: string; idempotencySuffix: string; email: { subject: string; text: string; html: string } }) => {
      if (mail === "timeout") return { status: "failed", reason: "timeout" };
      sent.push({ kind: input.kind, to: input.to, key: `${input.reference}-${input.idempotencySuffix}`, ...input.email });
      return { status: "sent", id: "stub" };
    },
    MAX_ATTACHMENT_BYTES: 15 * 1024 * 1024,
    internalNotificationRecipient: () => null,
    isEmailConfigured: () => true,
  },
});

const { setDbForTesting } = await import("../../src/lib/db/client");
const { agencyNoticeOffers, sendAgencyNotice } = await import("../../src/lib/agency-notices/service");
const { drainOutbox } = await import("../../src/lib/notifications/outbox");

let conn: Connection;
let fx: Fixture;
before(async () => { await start(); conn = await connect(); });
after(async () => { setDbForTesting(null); await stop(); });
beforeEach(async () => {
  await reset(conn);
  fx = await seed(conn);
  setDbForTesting(conn.db as never);
  sent = [];
  mail = "ok";
  await q("delete from outbound_email");
  await q("insert into tenancy (property_id, name, phone, email) values ($1, 'Very Private Tenant', '+447700900555', 'private-tenant@fixture.example.invalid')", [fx.propertyId]);
});

const q = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => conn.client.query(sql, params).then((r) => r.rows as T[]);
const session = (role = "admin") => ({ user: { id: fx.adminUserId, email: "admin@fixture.example.invalid", role }, scope: { kind: role === "admin" ? "all" : "organisation", organisationId: fx.organisationId } }) as never;
const rows = () => q<{ kind: string; state: string; recipient_address: string; last_error: string | null; idempotency_key: string }>("select * from outbound_email where kind like 'agency-%' order by created_at");
const offer = async (reason: string) => (await agencyNoticeOffers(fx.jobId))!.find((o) => o.reason === reason);
const send = async (reason: string, version?: string | null) => sendAgencyNotice({ session: session(), jobId: fx.jobId, reason, version: version ?? (await offer(reason))?.version });

async function askApproval(pence = 12050) {
  await q("update job set lifecycle_status = 'remedial_required' where id = $1", [fx.jobId]);
  const [row] = await q<{ id: string }>(
    "insert into remedial (job_id, property_id, agent_organisation_id, description, notes, status, estimated_cost_pence) values ($1, $2, $3, 'Replace the flexi hose', 'Engineer note', 'awaiting_approval', $4) returning id",
    [fx.jobId, fx.propertyId, fx.organisationId, pence],
  );
  return row!.id;
}

describe("asking for an answer", () => {
  test("nothing is queued until the button is pressed; then one email, with a sign-in link and nothing private", async () => {
    await askApproval();
    const shown = (await offer("approval"))!;
    assert.equal((await rows()).length, 0, "looking queues nothing");
    assert.ok((await send("approval", shown.version)).ok);
    const again = await send("approval", shown.version);
    assert.equal(again.ok, false);
    assert.equal((await rows()).length, 1);
    await drainOutbox();
    await drainOutbox();
    assert.equal(sent.length, 1);
    assert.equal(sent[0]!.to, shown.to);
    assert.equal(sent[0]!.text, shown.email!.text, "what was read is what went");
    assert.ok(sent[0]!.text.includes(`https://pilot.example.invalid/portal/jobs/${fx.jobId}`));
    for (const secret of ["Private", "900555", "120.50", "flexi hose", "Engineer note", "token"]) assert.ok(!(sent[0]!.html + sent[0]!.text).includes(secret), secret);
    assert.equal((await rows())[0]!.state, "sent");
    assert.match((await offer("approval"))!.why!, /24 hours/);
  });

  test("two people pressing at once queue one", async () => {
    await askApproval();
    const { version } = (await offer("approval"))!;
    const results = await Promise.all([send("approval", version), send("approval", version)]);
    assert.ok(results.some((r) => r.ok));
    assert.equal((await rows()).length, 1);
  });

  test("answered, re-priced or withdrawn before it goes: stood down, not sent", async () => {
    for (const change of ["update remedial set status = 'approved', approved_at = now()", "update remedial set estimated_cost_pence = 99900", "update remedial set status = 'declined'", "update job set lifecycle_status = 'completed', completed_at = now()"]) {
      await reset(conn);
      fx = await seed(conn);
      await q("delete from outbound_email");
      await askApproval();
      assert.ok((await send("approval")).ok, change);
      await q(change);
      await drainOutbox();
      const [row] = await rows();
      assert.deepEqual([row!.state, row!.last_error], ["cancelled", "agency_notice_settled"], change);
    }
    assert.equal(sent.length, 0);
  });

  test("an address changed after it was approved, or an agency switched off, is not written to", async () => {
    await askApproval();
    await send("approval");
    await q("update agent_organisation set email = 'somebody-else@fixture.example.invalid'");
    await drainOutbox();
    assert.equal((await rows())[0]!.last_error, "approved_address_changed");
    assert.match((await offer("approval"))!.to, /somebody-else/, "it can be read and sent again to the new one");
    await send("approval");
    await q("update agent_organisation set is_active = false");
    await drainOutbox();
    assert.equal((await rows())[1]!.last_error, "agency_deactivated");
    assert.equal(sent.length, 0);
    assert.match((await offer("approval"))!.why!, /switched off/);
  });

  test("a page that is out of date is refused, and so is anybody but the office", async () => {
    const id = await askApproval();
    const { version } = (await offer("approval"))!;
    await q("update remedial set estimated_cost_pence = 1 where id = $1", [id]);
    const stale = await send("approval", version);
    assert.ok(!stale.ok && /changed since/.test(stale.error));
    for (const role of ["agent_owner", "engineer"]) await assert.rejects(sendAgencyNotice({ session: session(role), jobId: fx.jobId, reason: "approval", version }));
    assert.equal((await rows()).length, 0);
  });

  test("a send nobody can be sure of is tried again under the same key, then left for a person; no second one is offered", async () => {
    await askApproval();
    await send("approval");
    mail = "timeout";
    for (let i = 0; i < 6; i += 1) {
      await drainOutbox();
      await q("update outbound_email set updated_at = now() - interval '1 hour'");
    }
    assert.equal((await rows())[0]!.state, "failed");
    const blocked = (await offer("approval"))!;
    assert.equal(blocked.version, null);
    assert.match(blocked.why!, /Emails page/);
    assert.equal((await rows()).length, 1);
  });
});

describe("the other two reasons", () => {
  test("only what the agency alone can sort out is offered, and it is stood down once sorted", async () => {
    await q("update job set lifecycle_status = 'awaiting_tenant', appointment_start = null, appointment_end = null, tenancy_id = (select id from tenancy where property_id = job.property_id limit 1) where id = $1", [fx.jobId]);
    assert.equal(await offer("access"), undefined, "a reachable tenant is the office's to ring");
    await q("update tenancy set email = null, phone = null");
    assert.ok((await send("access")).ok);
    await q("update tenancy set phone = '+447700900555'");
    await drainOutbox();
    assert.deepEqual([(await rows())[0]!.state, sent.length], ["cancelled", 0]);
  });

  test("a cancelled visit names the time, never the office's reason, and is not sent once rebooked", async () => {
    const was = new Date("2027-01-12T10:00:00Z");
    await q("update job set lifecycle_status = 'awaiting_tenant', appointment_start = null, appointment_end = null where id = $1", [fx.jobId]);
    await q("insert into activity (job_id, kind, actor, detail) values ($1, 'appointment.cancelled', 'office', $2)", [fx.jobId, JSON.stringify({ previousStart: was.toISOString(), reason: "Tenant in hospital" })]);
    const shown = (await offer("cancelled"))!;
    assert.match(shown.email!.text, /12 January 2027/);
    assert.ok(!shown.email!.text.includes("hospital"));
    await send("cancelled", shown.version);
    await q("update job set lifecycle_status = 'scheduled', appointment_start = $2, appointment_end = $2::timestamptz + interval '45 minutes' where id = $1", [fx.jobId, was]);
    await drainOutbox();
    assert.deepEqual([(await rows())[0]!.last_error, sent.length], ["agency_notice_settled", 0]);
  });

  test("a cancelled job is still told, although everything else about a cancelled job is stood down", async () => {
    await q("update job set lifecycle_status = 'cancelled', cancelled_at = now(), appointment_start = null, appointment_end = null where id = $1", [fx.jobId]);
    assert.ok((await send("cancelled")).ok);
    await drainOutbox();
    assert.equal(sent.length, 1);
    assert.match(sent[0]!.subject, /cancelled/);
  });

  test("a private job has no agency to tell, and what cannot be read is not 'nothing'", async () => {
    await q("update job set lifecycle_status = 'cancelled', cancelled_at = now(), agent_organisation_id = null where id = $1", [fx.jobId]);
    assert.deepEqual(await agencyNoticeOffers(fx.jobId), []);
    setDbForTesting({ select: () => { throw new Error("down"); } } as never);
    assert.equal(await agencyNoticeOffers(fx.jobId), null);
  });
});
