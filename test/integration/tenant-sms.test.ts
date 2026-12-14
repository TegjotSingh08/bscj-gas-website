import { test, describe, before, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

/**
 * Tenant text messages, end to end against a real database with the real outbox.
 *
 * Only two things are replaced: the email transport (so an email going out when it should not is visible) and the
 * network (`fetch`, standing in for the provider). Nothing here contacts anyone: the numbers are the reserved
 * 07700 900xxx drama range and the sender, account and token are fictional.
 */

let emails: { to: string }[] = [];
mock.module("@/lib/email/send", {
  namedExports: {
    sendOutboxEmail: async (input: { to: string }) => {
      emails.push({ to: input.to });
      return { status: "sent", id: `msg-${emails.length}` };
    },
    internalNotificationRecipient: () => "bscj@fixture.example.invalid",
    MAX_ATTACHMENT_BYTES: 15 * 1024 * 1024,
  },
});
mock.module("@/lib/config/origin", {
  namedExports: { resolveAppOrigin: () => ({ ok: true, origin: "https://fixture.example.invalid" }) },
});

const SID = `AC${"a".repeat(32)}`;
const TOKEN = "fixture-auth-token";
const CALLBACK = "https://fixture.example.invalid/api/webhooks/sms";
const MOBILE = "07700 900123";
const E164 = "+447700900123";

type Call = { to: string; body: string; from: string; callback: string };
let calls: Call[] = [];
let plan: ("ok" | "429" | "500" | "timeout" | "401")[] = [];
let counter = 0;
const realFetch = globalThis.fetch;
function installFetch() {
  globalThis.fetch = (async (_url: string, init: { body: URLSearchParams }) => {
    const step = plan.shift() ?? "ok";
    if (step === "timeout") throw new Error("timeout");
    calls.push({ to: init.body.get("To")!, body: init.body.get("Body")!, from: init.body.get("From")!, callback: init.body.get("StatusCallback")! });
    if (step === "429") return new Response("{}", { status: 429 });
    if (step === "500") return new Response("{}", { status: 500 });
    if (step === "401") return new Response("{}", { status: 401 });
    counter += 1;
    return new Response(JSON.stringify({ sid: `SM${String(counter).padStart(32, "0")}` }), { status: 201 });
  }) as never;
}
const sid = (n: number) => `SM${String(n).padStart(32, "0")}`;

function enable(over: Record<string, string | undefined> = {}) {
  const env: Record<string, string | undefined> = {
    SMS_ENABLED: "1", TWILIO_ACCOUNT_SID: SID, TWILIO_AUTH_TOKEN: TOKEN, SMS_SENDER_ID: "BSCJ",
    SMS_STATUS_CALLBACK_URL: CALLBACK, SMS_DAILY_SEND_LIMIT: "5", SMS_ALLOWED_RECIPIENTS: E164, ...over,
  };
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}
const disable = () => { for (const k of ["SMS_ENABLED", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "SMS_SENDER_ID", "SMS_STATUS_CALLBACK_URL", "SMS_DAILY_SEND_LIMIT", "SMS_ALLOWED_RECIPIENTS"]) delete process.env[k]; };

const { setDbForTesting } = await import("../../src/lib/db/client");
const mutations = await import("../../src/lib/portfolio/mutations");
const { drainOutbox } = await import("../../src/lib/notifications/outbox");
const { receiveSmsStatus } = await import("../../src/lib/sms/delivery");
const { twilioSignature } = await import("../../src/lib/sms/twilio");
const { confirmationKey } = await import("../../src/lib/notifications/kinds");

let conn: Connection;
let fx: Fixture;
before(async () => { await start(); conn = await connect(); setDbForTesting(conn.db as never); });
after(async () => { setDbForTesting(null); globalThis.fetch = realFetch; disable(); await stop(); });
beforeEach(async () => {
  await reset(conn);
  fx = await seed(conn);
  emails = []; calls = []; plan = []; counter = 0;
  installFetch();
  enable();
});

const q = <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => conn.client.query(sql, p).then((r) => r.rows as T[]);

async function tenant(over: { channel?: string; permission?: boolean; phone?: string | null; email?: string | null } = {}) {
  const [row] = await q<{ id: string; updated_at: Date }>(
    `insert into tenancy (property_id, name, email, phone, message_channel, sms_permission_at)
     values ($1, 'Fixture Tenant', $2, $3, $4, ${over.permission === false ? "null" : "now()"}) returning id, updated_at`,
    [fx.propertyId, over.email === undefined ? "t@fixture.example.invalid" : over.email, over.phone === undefined ? MOBILE : over.phone, over.channel ?? "sms"],
  );
  await q(`update job set tenancy_id = $1, lifecycle_status = 'tenant_outreach' where id = $2`, [row.id, fx.jobId]);
  return { id: row.id, updatedAt: row.updated_at.toISOString() };
}
async function queueInvitation(tag = "a") {
  await q(`insert into outbound_email (job_id, kind, recipient, idempotency_key, state) values ($1, 'tenant-scheduling-invitation', 'tenant', $2, 'pending')`, [fx.jobId, `tenant-scheduling-invitation:${fx.jobId}:${tag}`]);
}
const past = () => q(`update outbound_email set updated_at = now() - interval '10 minutes'`);
const rows = () => q<{ state: string; last_error: string | null; channel: string; provider_message_id: string | null; delivery_status: string | null; attempts: number }>(
  `select state, last_error, channel, provider_message_id, delivery_status, attempts from outbound_email where job_id = $1 order by created_at`, [fx.jobId]);

async function callback(params: Record<string, string>, over: { signature?: string | null } = {}) {
  const signature = over.signature === undefined ? twilioSignature(TOKEN, CALLBACK, params) : over.signature;
  return receiveSmsStatus({ params, signature });
}

describe("who is texted, and only then", () => {
  test("a tenant who chose text gets one text, by the sender name, with the secure link — and no email", async () => {
    await tenant();
    await queueInvitation();
    const report = await drainOutbox();
    assert.equal(report.accepted, 1);
    assert.equal(calls.length, 1);
    assert.deepEqual([calls[0].to, calls[0].from, calls[0].callback], [E164, "BSCJ", CALLBACK]);
    assert.match(calls[0].body, /^BSCJ Gas & Heating:/);
    assert.match(calls[0].body, /https:\/\/fixture\.example\.invalid\/schedule\/[A-Za-z0-9_-]{20,}/);
    assert.match(calls[0].body, /Replies are not read/);
    assert.doesNotMatch(calls[0].body, /£|key.?safe|access code|lock/i, "no price, no access information");
    assert.deepEqual(emails, [], "never both");
    assert.deepEqual(await rows(), [{ state: "sent", last_error: null, channel: "sms", provider_message_id: sid(1), delivery_status: "accepted", attempts: 1 }]);
  });

  test("the default is still email, and nothing is texted", async () => {
    await tenant({ channel: "email" });
    await queueInvitation();
    await drainOutbox();
    assert.equal(emails.length, 1);
    assert.equal(calls.length, 0);
  });

  test("text chosen but no permission recorded: it waits by name, and does not go by email instead", async () => {
    await tenant({ permission: false });
    await queueInvitation();
    await drainOutbox();
    assert.deepEqual([calls.length, emails.length], [0, 0]);
    assert.equal((await rows())[0].last_error, "sms_permission_missing");
  });

  test("a landline, a short number and a missing number are each named and never sent", async () => {
    for (const [phone, why] of [["01902 000001", "tenant_mobile_invalid"], ["07700 9001", "tenant_mobile_invalid"], [null, "tenant_mobile_missing"]] as const) {
      await reset(conn); fx = await seed(conn); calls = [];
      await tenant({ phone });
      await queueInvitation();
      await drainOutbox();
      assert.equal((await rows())[0].last_error, why);
      assert.equal(calls.length + emails.length, 0);
    }
  });

  test("'we contact them' sends nothing automatically", async () => {
    await tenant({ channel: "office" });
    await queueInvitation();
    await drainOutbox();
    assert.deepEqual([calls.length, emails.length, (await rows())[0].last_error], [0, 0, "tenant_office_contact"]);
  });

  test("switched off (the default): named, nothing sent, no email fallback", async () => {
    disable();
    await tenant();
    await queueInvitation();
    await drainOutbox();
    assert.deepEqual([calls.length, emails.length, (await rows())[0].last_error], [0, 0, "sms_not_enabled"]);
  });

  test("a number outside the allow-list is refused before any request", async () => {
    enable({ SMS_ALLOWED_RECIPIENTS: "+447700900999" });
    await tenant();
    await queueInvitation();
    await drainOutbox();
    assert.deepEqual([calls.length, (await rows())[0].state, (await rows())[0].last_error], [0, "failed", "recipient_not_allowed"]);
  });

  test("a job that has been cancelled, and a tenant who has moved out, are not texted", async () => {
    const t = await tenant();
    await queueInvitation();
    await q(`update job set lifecycle_status = 'cancelled', cancelled_at = now() where id = $1`, [fx.jobId]);
    await drainOutbox();
    assert.equal(calls.length, 0);
    await q(`update job set lifecycle_status = 'tenant_outreach', cancelled_at = null where id = $1`, [fx.jobId]);
    await q(`update outbound_email set state = 'pending', last_error = null, attempts = 0`);
    await q(`update tenancy set ended_on = current_date where id = $1`, [t.id]);
    await past();
    await drainOutbox();
    assert.equal(calls.length, 0);
    assert.equal((await rows())[0].last_error, "tenant_replaced");
  });
});

describe("spend and failure", () => {
  test("the daily limit stops further texts, by name, and sends nothing late by itself", async () => {
    enable({ SMS_DAILY_SEND_LIMIT: "1", SMS_ALLOWED_RECIPIENTS: undefined });
    await tenant();
    await queueInvitation("one");
    await drainOutbox();
    await queueInvitation("two");
    await past();
    await drainOutbox();
    assert.equal(calls.length, 1);
    assert.deepEqual((await rows()).map((r) => [r.state, r.last_error]), [["sent", null], ["failed", "budget_exhausted"]]);
  });

  test("a limit of nothing, or none configured, sends nothing", async () => {
    enable({ SMS_DAILY_SEND_LIMIT: "0" });
    await tenant();
    await queueInvitation();
    await drainOutbox();
    assert.deepEqual([calls.length, (await rows())[0].last_error], [0, "budget_exhausted"]);
    disable(); process.env.SMS_ENABLED = "1"; process.env.TWILIO_ACCOUNT_SID = SID; process.env.TWILIO_AUTH_TOKEN = TOKEN; process.env.SMS_SENDER_ID = "BSCJ"; process.env.SMS_STATUS_CALLBACK_URL = CALLBACK;
    await q(`update outbound_email set state = 'pending', last_error = null, attempts = 0, delivery_status = null`);
    await past();
    await drainOutbox();
    assert.equal(calls.length, 0, "no limit configured is not 'unlimited'");
  });

  test("an unanswered request is never retried automatically: it stops for a person, and a restart cannot resend it", async () => {
    plan = ["timeout"];
    await tenant();
    await queueInvitation();
    await drainOutbox();
    assert.equal((await rows())[0].last_error, "sms_outcome_unknown");
    assert.equal((await rows())[0].state, "failed");
    await past();
    await drainOutbox();
    assert.equal(calls.length, 0, "nothing further was attempted");
  });

  test("a text whose outcome is unknown still counts against the daily limit", async () => {
    enable({ SMS_DAILY_SEND_LIMIT: "1", SMS_ALLOWED_RECIPIENTS: undefined });
    plan = ["timeout"];
    await tenant();
    await queueInvitation("one");
    await drainOutbox();
    await queueInvitation("two");
    await past();
    await drainOutbox();
    assert.equal(calls.length, 0, "the first never reported, and may have gone: the second is held back");
    assert.deepEqual((await rows()).map((r) => r.last_error), ["sms_outcome_unknown", "budget_exhausted"]);
  });

  test("a crash between marking and recording is found on the next claim and not resent", async () => {
    await tenant();
    await queueInvitation();
    await q(`update outbound_email set delivery_status = 'attempting', channel = 'sms', attempts = 1, updated_at = now() - interval '10 minutes'`);
    await drainOutbox();
    assert.deepEqual([calls.length, (await rows())[0].last_error], [0, "sms_outcome_unknown"]);
  });

  test("a clean rate-limit refusal is retried, a refusal is not, and retries are bounded", async () => {
    plan = ["429", "ok"];
    await tenant();
    await queueInvitation();
    await drainOutbox();
    assert.deepEqual([(await rows())[0].state, (await rows())[0].last_error], ["pending", "rate_limited"]);
    await past();
    await drainOutbox();
    assert.equal((await rows())[0].state, "sent");

    await reset(conn); fx = await seed(conn); calls = []; counter = 0; plan = ["401"];
    await tenant(); await queueInvitation();
    await drainOutbox();
    assert.deepEqual([(await rows())[0].state, (await rows())[0].last_error], ["failed", "unauthorised"]);

    await reset(conn); fx = await seed(conn); calls = []; plan = ["429", "429", "429", "429", "429", "429"];
    await tenant(); await queueInvitation();
    for (let i = 0; i < 7; i += 1) { await drainOutbox(); await past(); }
    assert.ok((await rows())[0].attempts <= 5);
    assert.equal((await rows())[0].state, "failed");
  });

  test("a hand retry after a failure is a deliberate second send", async () => {
    plan = ["500", "ok"];
    await tenant();
    await queueInvitation();
    await drainOutbox();
    assert.equal((await rows())[0].last_error, "sms_outcome_unknown");
    const { retryFailedNotification } = await import("../../src/lib/notifications/outbox");
    const [{ id }] = await q<{ id: string }>(`select id from outbound_email`);
    await retryFailedNotification({ id, actorUserId: fx.adminUserId } as never);
    await past();
    await drainOutbox();
    assert.equal((await rows())[0].state, "sent");
    assert.equal(calls.length, 2);
  });
});

describe("delivery callbacks", () => {
  async function sent() { await tenant(); await queueInvitation(); await drainOutbox(); }

  test("delivered is recorded apart from accepted, and a repeat or a late 'sent' changes nothing", async () => {
    await sent();
    assert.equal((await rows())[0].delivery_status, "accepted");
    assert.equal((await callback({ MessageSid: sid(1), MessageStatus: "sent" })).status, 200);
    assert.equal((await rows())[0].delivery_status, "sent");
    assert.equal((await callback({ MessageSid: sid(1), MessageStatus: "delivered" })).status, 200);
    const [{ delivered_at }] = await q<{ delivered_at: Date | null }>(`select delivered_at from outbound_email`);
    assert.ok(delivered_at);
    await callback({ MessageSid: sid(1), MessageStatus: "delivered" });
    await callback({ MessageSid: sid(1), MessageStatus: "sent" });
    const [{ delivered_at: again }] = await q<{ delivered_at: Date | null }>(`select delivered_at from outbound_email`);
    assert.equal(again?.getTime(), delivered_at?.getTime(), "a duplicate did not move it");
    assert.deepEqual([(await rows())[0].delivery_status, (await rows())[0].state], ["delivered", "sent"]);
  });

  test("undelivered turns the row to failed so the office sees it, and a later 'sent' cannot undo that", async () => {
    await sent();
    await callback({ MessageSid: sid(1), MessageStatus: "undelivered", ErrorCode: "30003" });
    await callback({ MessageSid: sid(1), MessageStatus: "sent" });
    assert.deepEqual([(await rows())[0].state, (await rows())[0].last_error, (await rows())[0].delivery_status], ["failed", "sms_undelivered", "undelivered"]);
  });

  test("a callback with a missing or wrong signature, a wrong token, or altered parameters is refused and changes nothing", async () => {
    await sent();
    const params = { MessageSid: sid(1), MessageStatus: "delivered" };
    assert.equal((await callback(params, { signature: null })).status, 403);
    assert.equal((await callback(params, { signature: "AAAA" })).status, 403);
    assert.equal((await callback(params, { signature: twilioSignature("another-token", CALLBACK, params) })).status, 403);
    assert.equal((await callback({ ...params, MessageStatus: "failed" }, { signature: twilioSignature(TOKEN, CALLBACK, params) })).status, 403);
    assert.equal((await receiveSmsStatus({ params, signature: twilioSignature(TOKEN, "https://elsewhere.example.invalid/x", params) })).status, 403, "the configured URL is what is signed, not the request's");
    assert.equal((await rows())[0].delivery_status, "accepted");
  });

  test("an unknown message id, an unknown status and a switched-off deployment are handled quietly", async () => {
    await sent();
    assert.equal((await callback({ MessageSid: sid(99), MessageStatus: "delivered" })).status, 200);
    assert.equal((await callback({ MessageSid: sid(1), MessageStatus: "read" })).status, 200);
    assert.equal((await rows())[0].delivery_status, "accepted");
    disable();
    assert.equal((await callback({ MessageSid: sid(1), MessageStatus: "delivered" })).status, 503);
  });

  test("a status never touches an email row", async () => {
    await q(`insert into outbound_email (job_id, kind, recipient, idempotency_key, state, provider_message_id) values ($1, 'tenant-scheduling-invitation', 'tenant', 'k', 'sent', $2)`, [fx.jobId, sid(7)]);
    await callback({ MessageSid: sid(7), MessageStatus: "delivered" });
    assert.equal((await rows())[0].delivery_status, null);
  });
});

describe("appointments, changes and the tenant's choice", () => {
  const book = async (start: string) => {
    await q(`update job set appointment_start = $1::timestamptz, appointment_end = $1::timestamptz + interval '45 minutes', calendar_sync_state = 'synced', lifecycle_status = 'scheduled' where id = $2`, [start, fx.jobId]);
    return new Date(start);
  };

  test("a confirmation is texted for the current appointment only; one for a moved appointment is stood down unsent", async () => {
    await tenant();
    const first = await book("2027-03-02T10:00:00Z");
    await q(`insert into outbound_email (job_id, kind, recipient, idempotency_key, state) values ($1, 'tenant-appointment-confirmation', 'tenant', $2, 'pending')`, [fx.jobId, confirmationKey(fx.jobId, first)]);
    await book("2027-03-03T11:00:00Z");
    await drainOutbox();
    assert.equal(calls.length, 0);
    assert.equal((await rows())[0].state, "cancelled");

    await q(`insert into outbound_email (job_id, kind, recipient, idempotency_key, state) values ($1, 'tenant-appointment-confirmation', 'tenant', $2, 'pending')`, [fx.jobId, confirmationKey(fx.jobId, new Date("2027-03-03T11:00:00Z"))]);
    await drainOutbox();
    assert.equal(calls.length, 1);
    assert.match(calls[0].body, /is booked for .*03 March 2027|3 March 2027/);
    assert.doesNotMatch(calls[0].body, /https?:\/\//, "a confirmation carries no link");
  });

  test("the same event is texted once: a second pass finds nothing to do", async () => {
    await tenant();
    await queueInvitation();
    await drainOutbox();
    await past();
    await drainOutbox();
    assert.equal(calls.length, 1);
  });

  test("changing the tenant's mobile withdraws the recorded permission; messages then wait rather than going to the new number or by email", async () => {
    const t = await tenant();
    await queueInvitation();
    const done = await mutations.updateTenancyContact(fx.organisationId, fx.propertyId, t.id,
      { name: "Fixture Tenant", email: "t@fixture.example.invalid", phone: "07700 900456", startedOn: null, notes: null } as never, t.updatedAt, fx.agentUserId);
    assert.equal(done.status, "ok");
    await drainOutbox();
    assert.deepEqual([calls.length, emails.length, (await rows())[0].last_error], [0, 0, "sms_permission_missing"]);
  });

  test("choosing text needs a UK mobile and a confirmed permission; another agency cannot set it", async () => {
    const t = await tenant({ channel: "email", permission: false });
    const set = (org: string, channel: "email" | "sms" | "office", ok: boolean) =>
      mutations.setTenantChannel(org, fx.propertyId, t.id, channel, ok, fx.agentUserId);
    assert.equal((await set(fx.organisationId, "sms", false)).status, "needs_permission");
    assert.equal((await set(fx.otherOrganisationId, "sms", true)).status, "not_found");
    assert.equal((await set(fx.organisationId, "sms", true)).status, "ok");
    assert.deepEqual((await q<{ message_channel: string; has: boolean }>(`select message_channel, sms_permission_at is not null as has from tenancy where id = $1`, [t.id]))[0], { message_channel: "sms", has: true });
    assert.equal((await set(fx.organisationId, "office", false)).status, "ok");
    assert.equal((await q<{ has: boolean }>(`select sms_permission_at is not null as has from tenancy where id = $1`, [t.id]))[0].has, false, "another channel clears the permission");
    await q(`update tenancy set phone = '01902 000001' where id = $1`, [t.id]);
    assert.equal((await set(fx.organisationId, "sms", true)).status, "needs_mobile");
  });
});
