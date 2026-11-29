import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";

/**
 * The send budget through the **real transport** and a real database. Only the network is replaced: `fetch` is a
 * recorder, so nothing can leave this process.
 */
process.env.RESEND_API_KEY = "fixture-resend-key";
process.env.BOOKING_EMAIL_FROM = "fixtures@example.invalid";

type Behaviour = "ok" | "400" | "429" | "500" | "network" | "garbled";
let requests: string[] = [];
let behaviour: Behaviour = "ok";
let delayMs = 0;
const realFetch = globalThis.fetch;

const { setDbForTesting } = await import("../../src/lib/db/client");
const send = await import("../../src/lib/email/send");
const store = await import("../../src/lib/email/send-budget-store");

const email = { subject: "Fixture", preheader: "Fixture", html: "<p>Fixture</p>", text: "Fixture" };
let n = 0;
const confirmation = (to = "inbox@example.invalid") => send.sendBookingConfirmation({ to, email, reference: `BSCJ-T${(n += 1)}` });

let conn: Connection;
before(async () => {
  await start();
  conn = await connect();
  setDbForTesting(conn.db as never);
  globalThis.fetch = (async (url: unknown, init?: { body?: string }) => {
    assert.match(String(url), /api\.resend\.com/);
    requests.push((JSON.parse(init?.body ?? "{}") as { to: string[] }).to[0]!);
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    if (behaviour === "network") throw new Error("socket closed");
    if (behaviour === "garbled") return new Response("not json", { status: 200 });
    if (behaviour === "ok") return new Response(JSON.stringify({ id: "msg" }), { status: 200 });
    return new Response("{}", { status: Number(behaviour) });
  }) as typeof fetch;
});
after(async () => {
  globalThis.fetch = realFetch;
  setDbForTesting(null);
  await stop();
});
beforeEach(async () => {
  await reset(conn);
  requests = [];
  behaviour = "ok";
  delayMs = 0;
  delete process.env.BSCJ_EMAIL_MAX_SEND_ATTEMPTS;
  delete process.env.BSCJ_EMAIL_MAX_ACCEPTED;
  delete process.env.BSCJ_EMAIL_ALLOWED_RECIPIENTS;
});

const limit = (attempts?: string, accepted?: string) => {
  if (attempts !== undefined) process.env.BSCJ_EMAIL_MAX_SEND_ATTEMPTS = attempts;
  if (accepted !== undefined) process.env.BSCJ_EMAIL_MAX_ACCEPTED = accepted;
};
const reasons = (results: Awaited<ReturnType<typeof confirmation>>[]) =>
  results.map((r) => (r.status === "failed" ? r.reason : r.status));

describe("many senders at once", () => {
  test("never exceed the attempt limit: 25 together, 5 requests", async () => {
    limit("5");
    delayMs = 20;
    const results = await Promise.all(Array.from({ length: 25 }, () => confirmation()));
    assert.equal(requests.length, 5);
    assert.equal(reasons(results).filter((r) => r === "budget_exhausted").length, 20);
    assert.deepEqual(await store.sendCounters(), { attempts: 5, accepted: 5, uncertain: 0, pending: 0 });
  });

  test("never exceed the accepted-send limit, even while the answers are still outstanding", async () => {
    limit("50", "3");
    delayMs = 60;
    await Promise.all(Array.from({ length: 20 }, () => confirmation()));
    assert.equal(requests.length, 3);
    assert.equal((await store.sendCounters())?.accepted, 3);
  });
});

describe("failures, retries, crashes and uncertain answers", () => {
  test("a definite refusal spends the attempt but frees the accepted-send capacity", async () => {
    for (const refusal of ["400", "429"] as const) {
      await reset(conn);
      requests = [];
      limit("3", "1");
      behaviour = refusal;
      await confirmation();
      behaviour = "ok";
      assert.equal((await confirmation()).status, "sent", refusal);
      assert.deepEqual(await store.sendCounters(), { attempts: 2, accepted: 1, uncertain: 0, pending: 0 });
    }
  });

  test("a server error, a lost connection or an unreadable answer keeps holding capacity: it may have been accepted", async () => {
    for (const unsure of ["500", "network", "garbled"] as const) {
      await reset(conn);
      requests = [];
      limit("10", "1");
      behaviour = unsure;
      await confirmation();
      behaviour = "ok";
      const next = await confirmation();
      assert.equal(next.status === "failed" && next.reason, "budget_exhausted", unsure);
      assert.equal(requests.length, 1, "the retry made no second request");
      assert.deepEqual(await store.sendCounters(), { attempts: 1, accepted: 0, uncertain: 1, pending: 0 });
    }
  });

  test("a process that dies after reserving leaves the place taken", async () => {
    limit("10", "1");
    assert.equal(await store.reserveSend({ maxAttempts: 10, maxAccepted: 1 }), "granted");
    const next = await confirmation();
    assert.equal(next.status === "failed" && next.reason, "budget_exhausted");
    assert.equal(requests.length, 0);
    assert.equal((await store.sendCounters())?.pending, 1);
  });

  test("each retry is counted as a new request", async () => {
    limit("2");
    behaviour = "429";
    await confirmation();
    await confirmation();
    const third = await confirmation();
    assert.equal(third.status === "failed" && third.reason, "budget_exhausted");
    assert.equal(requests.length, 2);
  });

  test("a counter that cannot be read refuses rather than sends", async () => {
    limit("10");
    await conn.client.query(`insert into business_setting (key, value) values ('email_send_budget', '{"attempts":"broken"}'::jsonb)`);
    const result = await confirmation();
    assert.equal(result.status === "failed" && result.reason, "budget_unavailable");
    assert.equal(requests.length, 0);
  });
});

describe("every path, the same rules", () => {
  const paths: [string, () => Promise<{ status: string; reason?: string }>][] = [
    ["booking confirmation", () => confirmation()],
    ["internal booking alert", () => send.sendBookingNotification({ email, reference: `N${(n += 1)}` } as never)],
    ...(
      [
        "tenant-invitation", "tenant-appointment", "late-booking-agent", "late-booking-internal", "certificate-release",
        "invoice-issue", "invoice-receipt", "invoice-reminder", "account-invitation", "account-password-reset",
      ] as const
    ).map((kind): [string, () => Promise<{ status: string; reason?: string }>] => [
      kind,
      () => send.sendOutboxEmail({ kind, to: "inbox@example.invalid", email, reference: "R", idempotencySuffix: String((n += 1)) }),
    ]),
  ];

  test("an exhausted budget stops all of them before any request", async () => {
    process.env.BOOKING_NOTIFICATION_EMAIL = "inbox@example.invalid";
    limit("0");
    for (const [name, call] of paths) assert.equal((await call()).reason, "budget_exhausted", name);
    assert.equal(requests.length, 0);
  });

  test("the recipient restriction stops all of them, and spends nothing", async () => {
    process.env.BOOKING_NOTIFICATION_EMAIL = "inbox@example.invalid";
    process.env.BSCJ_EMAIL_ALLOWED_RECIPIENTS = "only-this@example.invalid";
    limit("12", "12");
    for (const [name, call] of paths) assert.equal((await call()).reason, "recipient_not_allowed", name);
    assert.equal(requests.length, 0);
    assert.equal(await store.sendCounters(), null);
  });

  test("a malformed limit means zero", async () => {
    limit("twelve");
    assert.equal((await confirmation()).status, "failed");
    assert.equal(requests.length, 0);
  });

  test("unset: sends as before and counts nothing", async () => {
    for (let i = 0; i < 3; i += 1) assert.equal((await confirmation()).status, "sent");
    assert.equal(requests.length, 3);
    assert.equal(await store.sendCounters(), null);
  });
});
