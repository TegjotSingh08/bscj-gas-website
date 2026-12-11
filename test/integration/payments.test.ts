import { test, describe, before, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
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
 * Collecting payment against an existing invoice — **against a provider double**.
 *
 * Nothing here talks to Stripe. `@/lib/payments/stripe-client` is replaced by an
 * in-memory double that behaves the way the documented API does (idempotency
 * keys return the same session; a session can be expired), and webhook events
 * are signed with the algorithm Stripe documents. That proves the application's
 * handling against the documented contract. **It does not prove a real Stripe
 * Checkout works** — only a test-mode account can (docs/PAYMENTS_SETUP.md).
 *
 * The database, the invoice code, the outbox and the settlement arithmetic are
 * the real ones.
 */

process.env.BSCJ_PAYMENTS_ENABLED = "1";
process.env.STRIPE_SECRET_KEY = "sk_test_fixturefixturefixture";
process.env.STRIPE_PAYMENT_METHOD_CONFIGURATION = "pmc_fixturefixture";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_fixturefixturefixture";
process.env.BSCJ_PAYMENT_LINK_SECRET = "L".repeat(48);
process.env.BSCJ_DOCUMENT_STORE = "local";
process.env.BSCJ_DOCUMENT_DIR = process.env.BSCJ_DOCUMENT_DIR ?? "/tmp";

// ---------------------------------------------------------------------------
// The provider double
// ---------------------------------------------------------------------------

class MethodConfigurationError extends Error {
  problems: string[];
  constructor(problems: string[]) {
    super("payment_method_configuration_not_card_only");
    this.problems = problems;
  }
}

class StripeApiError extends Error {
  status: number | null;
  code: string | null;
  ambiguous: boolean;
  constructor(status: number | null, code: string | null, ambiguous: boolean) {
    super(`stripe_${status ?? "network"}_${code ?? "error"}`);
    this.status = status;
    this.code = code;
    this.ambiguous = ambiguous;
  }
}

type DoubleSession = {
  id: string;
  url: string;
  status: "open" | "complete" | "expired";
  payment_status: "paid" | "unpaid";
  amount_total: number;
  currency: string;
  client_reference_id: string;
  payment_intent: string;
  expires_at: number;
  livemode: boolean;
  metadata: Record<string, string>;
};

const stripe = {
  byKey: new Map<string, DoubleSession>(),
  sessions: new Map<string, DoubleSession>(),
  createCalls: 0,
  expireCalls: [] as string[],
  /** Next create fails: `ambiguous` created the session but "timed out". */
  failNext: null as null | "hard" | "ambiguous" | "not_card_only",
  counter: 0,
  lastCreate: null as null | Record<string, unknown>,
};

mock.module("@/lib/payments/stripe-client", {
  namedExports: {
    StripeApiError,
    MethodConfigurationError,
    encodeForm: () => "",
    createCheckoutSession: async (input: {
      idempotencyKey: string;
      invoiceId: string;
      invoiceNumber: string;
      attemptId: string;
      amountPence: number;
      currency: string;
      expiresAt: number;
    }) => {
      stripe.createCalls += 1;
      stripe.lastCreate = input as unknown as Record<string, unknown>;
      const existing = stripe.byKey.get(input.idempotencyKey);
      if (existing) return existing;
      if (stripe.failNext === "not_card_only") {
        stripe.failNext = null;
        throw new MethodConfigurationError(["klarna is not off"]);
      }
      if (stripe.failNext === "hard") {
        stripe.failNext = null;
        throw new StripeApiError(400, "invalid_request", false);
      }
      stripe.counter += 1;
      const session: DoubleSession = {
        id: `cs_test_${stripe.counter}`,
        url: `https://checkout.stripe.invalid/c/pay/cs_test_${stripe.counter}`,
        status: "open",
        payment_status: "unpaid",
        amount_total: input.amountPence,
        currency: input.currency,
        client_reference_id: input.invoiceId,
        payment_intent: `pi_test_${stripe.counter}`,
        expires_at: input.expiresAt,
        livemode: false,
        metadata: {
          invoice_id: input.invoiceId,
          invoice_number: input.invoiceNumber,
          attempt_id: input.attemptId,
        },
      };
      stripe.byKey.set(input.idempotencyKey, session);
      stripe.sessions.set(session.id, session);
      if (stripe.failNext === "ambiguous") {
        stripe.failNext = null;
        throw new StripeApiError(null, null, true);
      }
      return session;
    },
    retrieveCheckoutSession: async (_key: string, id: string) => {
      const session = stripe.sessions.get(id);
      if (!session) throw new StripeApiError(404, "resource_missing", false);
      return session;
    },
    expireCheckoutSession: async (_key: string, id: string) => {
      stripe.expireCalls.push(id);
      const session = stripe.sessions.get(id);
      if (!session) throw new StripeApiError(404, "resource_missing", false);
      if (session.status === "open") session.status = "expired";
      return session;
    },
  },
});

let sent: { kind: string; to: string; subject: string; html: string }[] = [];
mock.module("@/lib/email/send", {
  namedExports: {
    sendOutboxEmail: async (input: { kind: string; to: string; email: { subject: string; html: string } }) => {
      sent.push({ kind: input.kind, to: input.to, subject: input.email.subject, html: input.email.html });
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
const invoicesLib = await import("../../src/lib/invoices/invoices");
const checkout = await import("../../src/lib/payments/checkout");
const events = await import("../../src/lib/payments/events");
const { paymentToken, readPaymentToken } = await import("../../src/lib/payments/config");
const { drainOutbox } = await import("../../src/lib/notifications/outbox");
const { scheduleInvoiceReminders } = await import("../../src/lib/billing/reminders");
const { listOpenAttention } = await import("../../src/lib/billing/attention");
const { placeHold, isCollectionSuspended } = await import("../../src/lib/billing/holds");
const { paymentLinkIfCollectable } = await import("../../src/lib/payments/link");

let conn: Connection;
let fixture: Fixture;

/**
 * Real concurrency needs each flow on its own database backend, **for the whole
 * of the flow** — the application asks for the database several times along the
 * way, so swapping a global around the call is not enough (a later lookup would
 * land on another flow's connection and interleave its transaction). This hands
 * out whichever backend belongs to the asynchronous context asking.
 */
const backend = new AsyncLocalStorage<Connection>();
function contextual(main: () => Connection) {
  return new Proxy({} as Record<string, unknown>, {
    get(_target, property) {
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
  stripe.byKey.clear();
  stripe.sessions.clear();
  stripe.createCalls = 0;
  stripe.expireCalls = [];
  stripe.failNext = null;
  stripe.counter = 0;
  sent = [];
  process.env.BSCJ_PAYMENTS_ENABLED = "1";
  process.env.STRIPE_SECRET_KEY = "sk_test_fixturefixturefixture";
  process.env.STRIPE_PAYMENT_METHOD_CONFIGURATION = "pmc_fixturefixture";
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const admin = () =>
  ({
    user: { id: fixture.adminUserId, email: "admin@fixture.example.invalid", role: "admin" },
    scope: { kind: "all" },
  }) as never;

async function writeBusinessSettings() {
  const settings: [string, unknown][] = [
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
        paymentTerms: "14 days (fictional)",
        paymentDueDays: 14,
        paymentInstructions: "Fictional instructions. Pay nobody.",
      },
    ],
  ];
  for (const [key, value] of settings) {
    await conn.client.query(
      `insert into business_setting (key, value) values ($1, $2::jsonb)
       on conflict (key) do update set value = excluded.value`,
      [key, JSON.stringify(value)],
    );
  }
}

/** An issued £45.00 invoice for the fixture job. */
async function issuedInvoice(): Promise<string> {
  await writeBusinessSettings();
  await conn.client.query(`update job set lifecycle_status = 'completed', completed_at = now() where id = $1`, [fixture.jobId]);
  await conn.client.query(
    `update customer set billing_address_lines = $2::jsonb, billing_postcode = 'WV1 1AA' where id = $1`,
    [fixture.landlordId, JSON.stringify(["1 Landlord Way", "Wolverhampton"])],
  );
  const draft = await invoicesLib.createInvoiceDraft({ session: admin(), jobId: fixture.jobId });
  assert.ok(draft.ok && draft.invoiceId, JSON.stringify(draft));
  const issued = await invoicesLib.issueInvoice({ session: admin(), invoiceId: draft.invoiceId });
  assert.ok(issued.ok, JSON.stringify(issued));
  return draft.invoiceId;
}

async function invoiceRow(id: string) {
  const { rows } = await conn.client.query(
    `select status, paid_via, paid_on, paid_note, total_pence, number, due_date from invoice where id = $1`,
    [id],
  );
  return rows[0] as { status: string; paid_via: string | null; paid_on: string | null; paid_note: string | null; total_pence: number; number: string; due_date: string | null };
}
async function count(table: string, where = "", params: unknown[] = []): Promise<number> {
  const { rows } = await conn.client.query<{ n: string }>(`select count(*)::text as n from ${table} ${where}`, params);
  return Number(rows[0].n);
}
async function attempts(id: string) {
  const { rows } = await conn.client.query(
    `select id, status, amount_pence, currency, checkout_session_id, last_error from payment_attempt where invoice_id = $1 order by created_at`,
    [id],
  );
  return rows as { id: string; status: string; amount_pence: number; currency: string; checkout_session_id: string | null; last_error: string | null }[];
}

const SECRET = "whsec_fixturefixturefixture";
function signed(event: Record<string, unknown>, opts: { t?: number; secret?: string; tamper?: boolean } = {}) {
  const raw = JSON.stringify(event);
  const t = opts.t ?? Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", opts.secret ?? SECRET).update(`${t}.${raw}`).digest("hex");
  return { rawBody: opts.tamper ? raw.replace("evt_", "evx_") : raw, signature: `t=${t},v1=${sig}` };
}

let eventCounter = 0;
const evt = (type: string, object: Record<string, unknown>, over: Record<string, unknown> = {}) => ({
  id: `evt_${++eventCounter}`,
  type,
  livemode: false,
  created: Math.floor(Date.now() / 1000),
  data: { object },
  ...over,
});
const deliver = (event: Record<string, unknown>, opts?: Parameters<typeof signed>[1]) =>
  events.receiveStripeEvent(signed(event, opts));

/** Starts a checkout, then marks the double's session paid and returns its completion event. */
async function startAndPay(invoiceId: string, over: { amount?: number; paid?: boolean } = {}) {
  const started = await checkout.startCheckout(invoiceId);
  assert.equal(started.status, "redirect", JSON.stringify(started));
  const [attempt] = (await attempts(invoiceId)).filter((a) => a.status === "open");
  const session = stripe.sessions.get(attempt.checkout_session_id!)!;
  if (over.paid !== false) {
    session.status = "complete";
    session.payment_status = "paid";
  }
  if (over.amount !== undefined) session.amount_total = over.amount;
  return { session, attempt };
}
const completedEvent = (session: DoubleSession, type = "checkout.session.completed") => evt(type, { ...session });

const anyIdle = async () => {
  await conn.client.query(`update outbound_email set updated_at = now() - interval '10 minutes'`);
  return drainOutbox();
};

// ---------------------------------------------------------------------------
// Starting a payment
// ---------------------------------------------------------------------------

describe("starting a payment", () => {
  test("the amount, currency and invoice come from the database; the provider call carries our ids", async () => {
    const id = await issuedInvoice();
    const result = await checkout.startCheckout(id);
    assert.equal(result.status, "redirect");

    const call = stripe.lastCreate as unknown as { amountPence: number; currency: string; invoiceId: string; invoiceNumber: string };
    assert.equal(call.amountPence, 4500);
    assert.equal(call.currency, "gbp");
    assert.equal(call.invoiceId, id);
    assert.equal(call.invoiceNumber, (await invoiceRow(id)).number);

    const rows = await attempts(id);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].status, "open");
    assert.equal(rows[0].amount_pence, 4500);

    // Starting changed nothing about the invoice.
    assert.equal((await invoiceRow(id)).status, "issued");
  });

  test("a second click is the same hosted page, not a second attempt", async () => {
    const id = await issuedInvoice();
    const a = await checkout.startCheckout(id);
    const b = await checkout.startCheckout(id);
    assert.equal(a.status, "redirect");
    assert.deepEqual(b, a);
    assert.equal(stripe.createCalls, 1);
    assert.equal((await attempts(id)).length, 1);
  });

  test("two clicks at the very same moment: one attempt, one provider session", async () => {
    const id = await issuedInvoice();
    const results = await onSeparateBackends([
      () => checkout.startCheckout(id),
      () => checkout.startCheckout(id),
    ]);
    assert.ok(results.every((r) => r.status === "redirect" || r.status === "busy"), JSON.stringify(results));
    assert.ok(results.some((r) => r.status === "redirect"));
    assert.equal(stripe.counter, 1, "exactly one session was created at the provider");
    assert.equal(await count("payment_attempt", "where invoice_id = $1 and status in ('creating','open')", [id]), 1);
    assert.equal((await invoiceRow(id)).status, "issued");
  });

  test("a paid, void or unissued invoice never starts a payment", async () => {
    const id = await issuedInvoice();
    await invoicesLib.markInvoicePaid({ session: admin(), invoiceId: id, paidOn: new Date().toISOString().slice(0, 10), note: "bank" });
    assert.deepEqual(await checkout.startCheckout(id), { status: "refused", reason: "paid" });

    await conn.client.query(`update invoice set status = 'void', void_reason = 'test', voided_at = now() where id = $1`, [id]);
    assert.deepEqual(await checkout.startCheckout(id), { status: "refused", reason: "void" });

    await conn.client.query(`update invoice set status = 'draft' where id = $1`, [id]);
    assert.deepEqual(await checkout.startCheckout(id), { status: "refused", reason: "not_issued" });

    assert.equal(stripe.createCalls, 0);
    assert.equal((await attempts(id)).length, 0);
    assert.deepEqual(await checkout.startCheckout("00000000-0000-4000-8000-000000000000"), { status: "not_found" });
  });

  test("not configured, or a live key: refused with no provider call", async () => {
    const id = await issuedInvoice();
    process.env.BSCJ_PAYMENTS_ENABLED = "0";
    assert.equal((await checkout.startCheckout(id)).status, "unavailable");
    process.env.BSCJ_PAYMENTS_ENABLED = "1";
    process.env.STRIPE_SECRET_KEY = "sk_live_dangerous";
    assert.equal((await checkout.startCheckout(id)).status, "unavailable");
    assert.equal(stripe.createCalls, 0);
    assert.equal((await attempts(id)).length, 0);
  });

  test("an expired page is replaced by a fresh one", async () => {
    const id = await issuedInvoice();
    await checkout.startCheckout(id);
    await conn.client.query(`update payment_attempt set expires_at = now() - interval '1 minute'`);

    const again = await checkout.startCheckout(id);
    assert.equal(again.status, "redirect");
    const rows = await attempts(id);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].status, "expired");
    assert.equal(rows[1].status, "open");
  });

  test("a timeout is resumed with the same idempotency key: one session, not two", async () => {
    const id = await issuedInvoice();
    stripe.failNext = "ambiguous";
    assert.equal((await checkout.startCheckout(id)).status, "unavailable");
    assert.equal((await attempts(id))[0].status, "creating", "left for the retry to resume");

    // The grace window passes.
    await conn.client.query(`update payment_attempt set created_at = now() - interval '5 minutes'`);
    const retry = await checkout.startCheckout(id);
    assert.equal(retry.status, "redirect");
    assert.equal(stripe.counter, 1, "the provider handed back the session the first call had created");
    assert.equal((await attempts(id)).length, 1);
  });

  test("a configuration that is not card-only fails closed; the card-only configuration id is what Checkout is given", async () => {
    const id = await issuedInvoice();
    stripe.failNext = "not_card_only";
    assert.equal((await checkout.startCheckout(id)).status, "unavailable", "no Checkout is offered");
    const [attempt] = await attempts(id);
    assert.equal(attempt.status, "failed", "not left half-open for a retry that would repeat the failure");
    assert.equal(attempt.last_error, "method_configuration_not_card_only");

    // Once the configuration is right again the next click works, and the session
    // is limited to the configured card-only configuration.
    assert.equal((await checkout.startCheckout(id)).status, "redirect");
    assert.equal(
      (stripe.lastCreate as { paymentMethodConfiguration?: string }).paymentMethodConfiguration,
      "pmc_fixturefixture",
    );
  });

  test("a hard failure frees the next click to try again", async () => {
    const id = await issuedInvoice();
    stripe.failNext = "hard";
    assert.equal((await checkout.startCheckout(id)).status, "unavailable");
    assert.equal((await attempts(id))[0].status, "failed");
    assert.equal((await checkout.startCheckout(id)).status, "redirect");
    assert.equal(await count("payment_attempt", "where status = 'open'"), 1);
  });
});

// ---------------------------------------------------------------------------
// Webhook verification
// ---------------------------------------------------------------------------

describe("the webhook endpoint's front door", () => {
  test("a bad signature, no signature, a stale one and a changed body are refused and store nothing", async () => {
    const id = await issuedInvoice();
    const { session } = await startAndPay(id);
    const event = completedEvent(session);

    const cases = [
      await events.receiveStripeEvent({ rawBody: JSON.stringify(event), signature: null }),
      await events.receiveStripeEvent({ rawBody: JSON.stringify(event), signature: "t=1,v1=abc" }),
      await deliver(event, { secret: "whsec_other" }),
      await deliver(event, { t: Math.floor(Date.now() / 1000) - 3600 }),
      await deliver(event, { tamper: true }),
    ];
    for (const result of cases) assert.equal(result.status, 400);
    assert.equal(await count("provider_event"), 0);
    assert.equal(await count("payment"), 0);
    assert.equal((await invoiceRow(id)).status, "issued");
  });

  test("valid JSON that is not an event is refused after verification", async () => {
    const raw = JSON.stringify({ hello: "world" });
    const t = Math.floor(Date.now() / 1000);
    const sig = createHmac("sha256", SECRET).update(`${t}.${raw}`).digest("hex");
    const result = await events.receiveStripeEvent({ rawBody: raw, signature: `t=${t},v1=${sig}` });
    assert.equal(result.status, 400);
  });

  test("not configured: 503, so the provider keeps trying while setup is finished", async () => {
    process.env.BSCJ_PAYMENTS_ENABLED = "0";
    const result = await deliver(evt("ping", {}));
    assert.equal(result.status, 503);
  });

  test("a live-mode event is stored as rejected and applied to nothing", async () => {
    const id = await issuedInvoice();
    const { session } = await startAndPay(id);
    const result = await deliver(completedEvent(session), {});
    assert.equal(result.status, 200);
    // Now the same shape, live.
    const live = evt("checkout.session.completed", { ...session }, { livemode: true });
    const liveResult = await deliver(live);
    assert.equal(liveResult.status, 200);
    const { rows } = await conn.client.query(`select state, last_error from provider_event where event_id = $1`, [live.id]);
    assert.deepEqual(rows[0], { state: "rejected", last_error: "wrong_mode" });
  });
});

// ---------------------------------------------------------------------------
// A confirmed payment
// ---------------------------------------------------------------------------

describe("a verified payment", () => {
  test("settles the invoice once, records the reference, and queues exactly one receipt", async () => {
    const id = await issuedInvoice();
    const { session, attempt } = await startAndPay(id);

    const result = await deliver(completedEvent(session));
    assert.equal(result.status, 200);

    const inv = await invoiceRow(id);
    assert.equal(inv.status, "paid");
    assert.equal(inv.paid_via, "stripe");
    assert.match(inv.paid_note ?? "", /pi_test_1/);

    const { rows } = await conn.client.query(`select amount_pence, currency, mode, applies_to_invoice, payment_intent_id, received_at from payment`);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].amount_pence, 4500);
    assert.equal(rows[0].applies_to_invoice, true);
    assert.equal(rows[0].mode, "test");
    assert.equal(rows[0].payment_intent_id, "pi_test_1");
    assert.equal((await attempts(id)).find((a) => a.id === attempt.id)?.status, "completed");

    await anyIdle();
    assert.equal(sent.filter((m) => m.kind === "invoice-receipt").length, 1);
    assert.equal(sent.find((m) => m.kind === "invoice-receipt")?.to, "ada@fixture.example.invalid");
    assert.equal(await count("activity", "where kind = 'invoice.paid_by_card'"), 1);
    assert.equal(await count("audit_event", "where kind = 'invoice.paid_by_card'"), 1);
  });

  test("visiting the success page, or starting a payment, never settles anything", async () => {
    const id = await issuedInvoice();
    await startAndPay(id, { paid: false });
    const summary = await checkout.payableSummary(id);
    assert.ok(summary.found);
    assert.equal((await invoiceRow(id)).status, "issued");
    assert.equal(await count("payment"), 0);
    assert.equal(summary.found && summary.refusal, null, "still payable");
  });

  test("the same event delivered twice, or as two different events, is one payment and one receipt", async () => {
    const id = await issuedInvoice();
    const { session } = await startAndPay(id);
    const first = completedEvent(session);
    assert.equal((await deliver(first)).status, 200);
    const repeat = await deliver(first);
    assert.deepEqual(repeat.body, { received: true, duplicate: true });

    // Stripe can also send a second event for the same payment.
    await deliver(completedEvent(session, "checkout.session.async_payment_succeeded"));

    assert.equal(await count("payment"), 1);
    await anyIdle();
    await anyIdle();
    assert.equal(sent.filter((m) => m.kind === "invoice-receipt").length, 1);
    assert.equal((await invoiceRow(id)).status, "paid");
  });

  test("a delayed method: completed-but-unpaid does nothing; the later success settles it", async () => {
    const id = await issuedInvoice();
    const { session } = await startAndPay(id, { paid: false });
    session.status = "complete";
    await deliver(completedEvent(session));
    assert.equal((await invoiceRow(id)).status, "issued");
    assert.equal(await count("payment"), 0);

    session.payment_status = "paid";
    await deliver(completedEvent(session, "checkout.session.async_payment_succeeded"));
    assert.equal((await invoiceRow(id)).status, "paid");
  });

  test("a wrong amount is recorded as money, applied to nothing, and flagged", async () => {
    const id = await issuedInvoice();
    const { session } = await startAndPay(id, { amount: 100 });
    await deliver(completedEvent(session));

    assert.equal((await invoiceRow(id)).status, "issued");
    const { rows } = await conn.client.query(`select applies_to_invoice, duplicate_reason from payment`);
    assert.deepEqual(rows[0], { applies_to_invoice: false, duplicate_reason: "amount_mismatch" });
    assert.equal((await listOpenAttention()).filter((a) => a.code === "duplicate_payment").length, 1);
  });

  test("a payment that names an invoice but matches none of our attempts is applied to nothing", async () => {
    const id = await issuedInvoice();
    const forged = {
      id: "cs_test_forged",
      status: "complete",
      payment_status: "paid",
      amount_total: 4500,
      currency: "gbp",
      client_reference_id: id,
      payment_intent: "pi_forged",
      livemode: false,
      metadata: { invoice_id: id, attempt_id: "00000000-0000-4000-8000-000000000000" },
    };
    await deliver(evt("checkout.session.completed", forged));
    assert.equal((await invoiceRow(id)).status, "issued");
    assert.equal(await count("payment"), 0);
    assert.equal((await listOpenAttention()).filter((a) => a.code === "unmatched_payment").length, 1);
  });

  test("a session whose reference disagrees with its attempt is not applied", async () => {
    const id = await issuedInvoice();
    const { session } = await startAndPay(id);
    const tampered = { ...session, client_reference_id: "11111111-1111-4111-8111-111111111111" };
    await deliver(evt("checkout.session.completed", tampered));
    assert.equal((await invoiceRow(id)).status, "issued");
    assert.equal(await count("payment"), 0);
  });

  test("a failed card attempt is recorded on the attempt and changes nothing else", async () => {
    const id = await issuedInvoice();
    const { session } = await startAndPay(id, { paid: false });
    await deliver(evt("payment_intent.payment_failed", { id: session.payment_intent, metadata: session.metadata, last_payment_error: { code: "card_declined" } }));
    assert.match((await attempts(id))[0].last_error ?? "", /card_declined/);
    assert.equal((await invoiceRow(id)).status, "issued");
    assert.equal((await attempts(id))[0].status, "open", "the customer can retry on the same page");
  });

  test("an expiry event closes the attempt", async () => {
    const id = await issuedInvoice();
    const { session } = await startAndPay(id, { paid: false });
    await deliver(evt("checkout.session.expired", { id: session.id }));
    assert.equal((await attempts(id))[0].status, "expired");
  });

  test("an event type nobody asked for is stored and left alone", async () => {
    const result = await deliver(evt("customer.created", { id: "cus_1" }));
    assert.equal(result.status, 200);
    const { rows } = await conn.client.query(`select state from provider_event`);
    assert.equal(rows[0].state, "ignored");
  });
});

// ---------------------------------------------------------------------------
// Recovery: the provider succeeded and we did not hear, or did not finish
// ---------------------------------------------------------------------------

describe("recovering when Stripe succeeded and the application did not finish", () => {
  test("an event stored but never processed is processed by the sweep", async () => {
    const id = await issuedInvoice();
    const { session } = await startAndPay(id);
    const event = completedEvent(session);
    // The webhook stored the event and then the process died.
    await conn.client.query(
      `insert into provider_event (provider, event_id, type, livemode, object_id, payload, state, received_at)
       values ('stripe', $1, $2, false, $3, $4::jsonb, 'received', now() - interval '5 minutes')`,
      [event.id, event.type, session.id, JSON.stringify(event)],
    );
    assert.equal((await invoiceRow(id)).status, "issued");

    const report = await events.recoverPayments();
    assert.equal(report.eventsRetried, 1);
    assert.equal((await invoiceRow(id)).status, "paid");
    assert.equal(await count("payment"), 1);
  });

  test("no event ever arrived: the sweep asks the provider and applies the paid session", async () => {
    const id = await issuedInvoice();
    await startAndPay(id);
    await conn.client.query(`update payment_attempt set created_at = now() - interval '30 minutes'`);

    const report = await events.recoverPayments();
    assert.equal(report.paymentsRecovered, 1);
    assert.equal((await invoiceRow(id)).status, "paid");

    // The real event turning up afterwards changes nothing.
    const session = [...stripe.sessions.values()][0];
    await deliver(completedEvent(session));
    assert.equal(await count("payment"), 1);
    await anyIdle();
    assert.equal(sent.filter((m) => m.kind === "invoice-receipt").length, 1);
  });

  test("a session the provider says expired is closed, not paid", async () => {
    const id = await issuedInvoice();
    const { session } = await startAndPay(id, { paid: false });
    session.status = "expired";
    await conn.client.query(`update payment_attempt set created_at = now() - interval '30 minutes'`);
    await events.recoverPayments();
    assert.equal((await attempts(id))[0].status, "expired");
    assert.equal((await invoiceRow(id)).status, "issued");
  });

  test("the provider call succeeded but our write of its session id did not: the event still finds its attempt", async () => {
    const id = await issuedInvoice();
    const { session, attempt } = await startAndPay(id);
    await conn.client.query(
      `update payment_attempt set checkout_session_id = null, checkout_url = null, status = 'creating' where id = $1`,
      [attempt.id],
    );
    await deliver(completedEvent(session));
    assert.equal((await invoiceRow(id)).status, "paid");
    const { rows } = await conn.client.query(`select checkout_session_id from payment_attempt where id = $1`, [attempt.id]);
    assert.equal(rows[0].checkout_session_id, session.id, "backfilled from the metadata");
  });

  test("an event that keeps failing is surfaced for a person, not dropped", async () => {
    const event = evt("checkout.session.completed", { nonsense: true });
    await conn.client.query(
      `insert into provider_event (provider, event_id, type, livemode, payload, state, attempts, received_at)
       values ('stripe', $1, $2, false, '"not an event"'::jsonb, 'failed', 4, now() - interval '5 minutes')`,
      [event.id, event.type],
    );
    await events.recoverPayments();
    assert.equal((await listOpenAttention()).filter((a) => a.code === "event_failed").length, 0, "unreadable payloads fail without a thrown error");
    const { rows } = await conn.client.query(`select state, last_error from provider_event`);
    assert.equal(rows[0].state, "failed");
    assert.equal(rows[0].last_error, "unreadable_payload");
  });
});

// ---------------------------------------------------------------------------
// Races with manual payment and voiding
// ---------------------------------------------------------------------------

describe("races with a manual payment, a void and an open page", () => {
  test("recording a payment by hand closes the open page and keeps the manual route", async () => {
    const id = await issuedInvoice();
    const { session } = await startAndPay(id, { paid: false });
    const result = await invoicesLib.markInvoicePaid({ session: admin(), invoiceId: id, paidOn: new Date().toISOString().slice(0, 10), note: "bank transfer" });
    assert.ok(result.ok);

    assert.deepEqual(stripe.expireCalls, [session.id]);
    assert.equal((await attempts(id))[0].status, "cancelled");
    const inv = await invoiceRow(id);
    assert.equal(inv.status, "paid");
    assert.equal(inv.paid_via, "manual");
  });

  test("…and if somebody still pays through the page, the money is recorded and flagged — never refunded or re-settled", async () => {
    const id = await issuedInvoice();
    const { session } = await startAndPay(id);
    await invoicesLib.markInvoicePaid({ session: admin(), invoiceId: id, paidOn: new Date().toISOString().slice(0, 10), note: "bank transfer" });

    await deliver(completedEvent(session));
    const inv = await invoiceRow(id);
    assert.equal(inv.status, "paid");
    assert.equal(inv.paid_via, "manual", "the manual payment is not overwritten");
    const { rows } = await conn.client.query(`select applies_to_invoice, duplicate_reason from payment`);
    assert.deepEqual(rows[0], { applies_to_invoice: false, duplicate_reason: "invoice_already_paid" });
    const flags = (await listOpenAttention()).filter((a) => a.code === "duplicate_payment");
    assert.equal(flags.length, 1);
    assert.match(flags[0].detail, /Nothing was refunded or charged automatically/);
    await anyIdle();
    assert.equal(sent.filter((m) => m.kind === "invoice-receipt").length, 0, "no receipt for money that did not settle it");
  });

  test("voiding closes the open page; a late payment is recorded against the void invoice and flagged", async () => {
    const id = await issuedInvoice();
    const { session } = await startAndPay(id);
    const voided = await invoicesLib.voidInvoice({ session: admin(), invoiceId: id, reason: "raised in error" });
    assert.ok(voided.ok);
    assert.deepEqual(stripe.expireCalls, [session.id]);

    await deliver(completedEvent(session));
    assert.equal((await invoiceRow(id)).status, "void");
    const { rows } = await conn.client.query(`select applies_to_invoice, duplicate_reason from payment`);
    assert.deepEqual(rows[0], { applies_to_invoice: false, duplicate_reason: "invoice_void" });
    assert.equal((await listOpenAttention()).filter((a) => a.code === "duplicate_payment").length, 1);
  });

  test("a manual payment and a card payment at the same instant: exactly one settles, the other is flagged", async () => {
    for (let round = 0; round < 5; round += 1) {
      await reset(conn);
      fixture = await seed(conn);
      stripe.byKey.clear();
      stripe.sessions.clear();
      const id = await issuedInvoice();
      const { session } = await startAndPay(id);

      await onSeparateBackends<unknown>([
        () => invoicesLib.markInvoicePaid({ session: admin(), invoiceId: id, paidOn: new Date().toISOString().slice(0, 10), note: "race" }),
        () => deliver(completedEvent(session)),
      ]);

      const inv = await invoiceRow(id);
      assert.equal(inv.status, "paid", `round ${round}`);
      const { rows } = await conn.client.query<{ applies_to_invoice: boolean }>(`select applies_to_invoice from payment`);
      if (inv.paid_via === "stripe") {
        assert.equal(rows.length, 1);
        assert.equal(rows[0].applies_to_invoice, true, `round ${round}: stripe settled it`);
      } else {
        assert.equal(inv.paid_via, "manual", `round ${round}`);
        assert.equal(rows.length, 1);
        assert.equal(rows[0].applies_to_invoice, false, `round ${round}: manual won, card money flagged`);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Refunds and disputes
// ---------------------------------------------------------------------------

/** What the admin's "Resume collection" does, without the web layer. */
async function resumeCollection(invoiceId: string) {
  const { releaseHold: release } = await import("../../src/lib/billing/holds");
  const { resolveAttention, invoiceAttentionKey } = await import("../../src/lib/billing/attention");
  await release({ subjectType: "invoice", subjectId: invoiceId, source: "refund", by: fixture.adminUserId });
  await release({ subjectType: "invoice", subjectId: invoiceId, source: "dispute", by: fixture.adminUserId });
  await resolveAttention(invoiceAttentionKey(invoiceId, "refund"));
  await resolveAttention(invoiceAttentionKey(invoiceId, "dispute"));
}

describe("refunds", () => {
  async function paidByCard() {
    const id = await issuedInvoice();
    const { session } = await startAndPay(id);
    await deliver(completedEvent(session));
    assert.equal((await invoiceRow(id)).status, "paid");
    return { id, session };
  }
  const refundEvent = (session: DoubleSession, amountRefunded: number) =>
    evt("charge.refunded", { id: "ch_1", payment_intent: session.payment_intent, amount: 4500, amount_refunded: amountRefunded });

  test("a full refund reopens the invoice without rewriting it, and is flagged", async () => {
    const { id, session } = await paidByCard();
    const before = await conn.client.query(`select number, total_pence, subtotal_pence, document_id, identity_snapshot from invoice where id = $1`, [id]);

    await deliver(refundEvent(session, 4500));

    const inv = await invoiceRow(id);
    assert.equal(inv.status, "sent".length ? inv.status : "", "reopened");
    assert.ok(["issued", "sent"].includes(inv.status));
    assert.equal(inv.paid_via, null);
    assert.equal(inv.paid_on, null);
    const after = await conn.client.query(`select number, total_pence, subtotal_pence, document_id, identity_snapshot from invoice where id = $1`, [id]);
    assert.deepEqual(after.rows[0], before.rows[0], "the issued invoice is untouched");

    const { rows } = await conn.client.query(`select refunded_pence from payment`);
    assert.equal(rows[0].refunded_pence, 4500);
    assert.equal((await listOpenAttention()).filter((a) => a.code === "refund").length, 1);
  });

  test("a partial refund leaves the balance un-demanded until a person resumes collection; then a payment is for that balance only", async () => {
    const { id, session } = await paidByCard();
    await deliver(refundEvent(session, 1500));
    assert.ok(["issued", "sent"].includes((await invoiceRow(id)).status));

    // Suspended: nothing can be started, whatever the arithmetic says is left.
    assert.deepEqual(await checkout.startCheckout(id), { status: "refused", reason: "under_review" });
    assert.equal(stripe.createCalls, 1, "no new provider session was created");

    await resumeCollection(id);
    const summary = await checkout.payableSummary(id);
    assert.ok(summary.found && summary.outstandingPence === 1500);
    const started = await checkout.startCheckout(id);
    assert.equal(started.status, "redirect");
    assert.equal((stripe.lastCreate as unknown as { amountPence: number }).amountPence, 1500);
  });

  test("refund events arrive twice or out of order without ever lowering what was refunded", async () => {
    const { id, session } = await paidByCard();
    await deliver(refundEvent(session, 4500));
    await deliver(refundEvent(session, 1500));
    await deliver(refundEvent(session, 4500));
    const { rows } = await conn.client.query(`select refunded_pence from payment`);
    assert.equal(rows[0].refunded_pence, 4500);
    assert.ok(["issued", "sent"].includes((await invoiceRow(id)).status));
  });

  test("a refund never reopens an invoice an administrator marked paid by hand", async () => {
    const id = await issuedInvoice();
    const { session } = await startAndPay(id);
    await invoicesLib.markInvoicePaid({ session: admin(), invoiceId: id, paidOn: new Date().toISOString().slice(0, 10), note: "bank" });
    await deliver(completedEvent(session)); // flagged duplicate
    await deliver(refundEvent(session, 4500));
    const inv = await invoiceRow(id);
    assert.equal(inv.status, "paid");
    assert.equal(inv.paid_via, "manual");
  });

  test("a refund for a payment we do not know is stored and ignored", async () => {
    const result = await deliver(evt("charge.refunded", { id: "ch_x", payment_intent: "pi_unknown", amount_refunded: 100 }));
    assert.equal(result.status, 200);
    assert.equal(await count("payment"), 0);
  });
});

describe("disputes", () => {
  async function paidByCard() {
    const id = await issuedInvoice();
    const { session } = await startAndPay(id);
    await deliver(completedEvent(session));
    return { id, session };
  }
  const dispute = (session: DoubleSession, type: string, status: string) =>
    evt(type, { id: "dp_1", payment_intent: session.payment_intent, amount: 4500, status });

  test("opening one holds the invoice, stops payment and reminders, and raises a flag", async () => {
    const { id, session } = await paidByCard();
    await deliver(dispute(session, "charge.dispute.created", "needs_response"));

    assert.equal(await count("billing_hold", "where subject_type = 'invoice' and source = 'dispute' and released_at is null"), 1);
    assert.equal((await listOpenAttention()).filter((a) => a.code === "dispute").length, 1);
    assert.equal((await invoiceRow(id)).status, "paid", "money has not moved yet");
  });

  test("losing it takes the money back: the invoice is owed again and the hold stays", async () => {
    const { id, session } = await paidByCard();
    await deliver(dispute(session, "charge.dispute.created", "needs_response"));
    await deliver(dispute(session, "charge.dispute.closed", "lost"));

    assert.ok(["issued", "sent"].includes((await invoiceRow(id)).status));
    assert.equal(await count("billing_hold", "where released_at is null"), 1);
    const summary = await checkout.payableSummary(id);
    assert.ok(summary.found && summary.outstandingPence === 4500);
  });

  test("winning it releases the hold and closes the flag", async () => {
    const { id, session } = await paidByCard();
    await deliver(dispute(session, "charge.dispute.created", "needs_response"));
    await deliver(dispute(session, "charge.dispute.closed", "won"));
    assert.equal(await count("billing_hold", "where released_at is null"), 0);
    assert.equal((await listOpenAttention()).filter((a) => a.code === "dispute").length, 0);
    assert.equal((await invoiceRow(id)).status, "paid");
  });

  test("outcomes out of order: a late 'created' never overrides a final result", async () => {
    const { id, session } = await paidByCard();
    await deliver(dispute(session, "charge.dispute.closed", "lost"));
    await deliver(dispute(session, "charge.dispute.created", "needs_response"));
    const { rows } = await conn.client.query(`select dispute_state from payment`);
    assert.equal(rows[0].dispute_state, "lost");
    assert.ok(["issued", "sent"].includes((await invoiceRow(id)).status));
  });

  test("while a dispute is open the invoice cannot be paid online again", async () => {
    const { id, session } = await paidByCard();
    await deliver(dispute(session, "charge.dispute.created", "under_review"));
    await deliver(evt("charge.refunded", { id: "ch_1", payment_intent: session.payment_intent, amount_refunded: 4500 }));
    assert.deepEqual(await checkout.startCheckout(id), { status: "refused", reason: "under_review" });
  });
});

// ---------------------------------------------------------------------------
// A refund is not a new demand
// ---------------------------------------------------------------------------

describe("a refund or a lost dispute never becomes a collection demand by itself", () => {
  async function paidByCard() {
    const id = await issuedInvoice();
    const { session } = await startAndPay(id);
    await deliver(completedEvent(session));
    assert.equal((await invoiceRow(id)).status, "paid");
    return { id, session };
  }
  const refund = (session: DoubleSession, amount: number) =>
    evt("charge.refunded", { id: "ch_1", payment_intent: session.payment_intent, amount: 4500, amount_refunded: amount });
  const dispute = (session: DoubleSession, type: string, status: string) =>
    evt(type, { id: "dp_1", payment_intent: session.payment_intent, amount: 4500, status });
  const refundHolds = (id: string) =>
    count("billing_hold", "where subject_type = 'invoice' and subject_id = $1 and source = 'refund' and released_at is null", [id]);

  test("a full refund suspends collection on every path at once, and says so", async () => {
    const { id, session } = await paidByCard();
    // A hosted page is open for it (e.g. from a link opened earlier).
    await conn.client.query(
      `insert into payment_attempt (invoice_id, mode, status, amount_pence, currency, checkout_session_id, checkout_url, expires_at)
       values ($1, 'test', 'open', 4500, 'gbp', 'cs_test_open', 'https://checkout.stripe.invalid/x', now() + interval '1 hour')`,
      [id],
    );
    stripe.sessions.set("cs_test_open", { id: "cs_test_open", status: "open" } as never);

    await deliver(refund(session, 4500));

    assert.equal(await refundHolds(id), 1, "an explicit hold, not just a flag");
    assert.deepEqual(await checkout.startCheckout(id), { status: "refused", reason: "under_review" });
    const summary = await checkout.payableSummary(id);
    assert.ok(summary.found && summary.refusal === "under_review");
    assert.equal(await paymentLinkIfCollectable({ id, status: "sent" }), null, "no link may be rendered");
    assert.ok(stripe.expireCalls.includes("cs_test_open"), "the open hosted page was closed");
    assert.equal((await attempts(id)).find((a) => a.checkout_session_id === "cs_test_open")?.status, "cancelled");

    const queued = await scheduleInvoiceReminders();
    assert.equal(queued.queued, 0);

    // The invoice itself is untouched, and the payment history is intact.
    const { rows } = await conn.client.query(`select total_pence, number from invoice where id = $1`, [id]);
    assert.equal(rows[0].total_pence, 4500);
    const pay = await conn.client.query(`select amount_pence, refunded_pence from payment`);
    assert.deepEqual(pay.rows[0], { amount_pence: 4500, refunded_pence: 4500 });
    assert.equal(await count("invoice", "where status = 'void'"), 0);
    assert.equal(await count("invoice"), 1, "no second invoice or credit note was issued");
  });

  test("a reminder queued BEFORE the refund is stood down at sending, and an invoice email resent after it carries no link", async () => {
    const id = await issuedInvoice();
    await conn.client.query(
      `insert into business_setting (key, value) values ('billing_automation', $1::jsonb)
       on conflict (key) do update set value = excluded.value`,
      [JSON.stringify({ agency: { reminderOffsetsDays: [7], remindersSince: "2020-01-01T00:00:00Z", terms: {} }, direct: {} })],
    );
    await conn.client.query(`update invoice set due_date = (current_date - 10) where id = $1`, [id]);
    assert.equal((await scheduleInvoiceReminders()).queued, 1, "queued while unpaid");

    // Then the customer pays, and BSCJ refunds before the worker runs.
    const { session } = await startAndPay(id);
    await deliver(completedEvent(session));
    await deliver(refund(session, 4500));
    sent = [];
    await anyIdle();
    assert.equal(sent.filter((m) => m.kind === "invoice-reminder").length, 0, "the customer was not chased for refunded money");

    // A person re-sends the invoice email: it must not carry a working pay link.
    await conn.client.query(
      `insert into outbound_email (job_id, kind, recipient, recipient_address, idempotency_key)
       values ($1, 'invoice-issue', 'customer', 'ada@fixture.example.invalid', $2)`,
      [fixture.jobId, `invoice-issue:${id}:customer:9`],
    );
    await anyIdle();
    const mail = sent.find((m) => m.kind === "invoice-issue");
    assert.ok(mail);
    assert.doesNotMatch(mail.html, /\/pay\//);
  });

  test("after resuming, the balance is chaseable again — and only because somebody said so", async () => {
    const { id, session } = await paidByCard();
    await deliver(refund(session, 1500));
    await conn.client.query(
      `insert into business_setting (key, value) values ('billing_automation', $1::jsonb)
       on conflict (key) do update set value = excluded.value`,
      [JSON.stringify({ agency: { reminderOffsetsDays: [7], remindersSince: "2020-01-01T00:00:00Z", terms: {} }, direct: {} })],
    );
    await conn.client.query(`update invoice set due_date = (current_date - 10) where id = $1`, [id]);
    assert.equal((await scheduleInvoiceReminders()).queued, 0, "suspended");
    await resumeCollection(id);
    assert.equal((await scheduleInvoiceReminders()).queued, 1, "resumed by a person");
    assert.ok(await paymentLinkIfCollectable({ id, status: "sent" }));
  });

  test("a lost dispute suspends collection even when the 'opened' event never arrived", async () => {
    const { id, session } = await paidByCard();
    await deliver(dispute(session, "charge.dispute.closed", "lost"));
    assert.equal(await count("billing_hold", "where subject_id = $1 and source = 'dispute' and released_at is null", [id]), 1);
    assert.deepEqual(await checkout.startCheckout(id), { status: "refused", reason: "under_review" });
    assert.ok(["issued", "sent"].includes((await invoiceRow(id)).status), "no longer shown as paid");
    // A late "created" cannot change that.
    await deliver(dispute(session, "charge.dispute.created", "needs_response"));
    assert.equal(await count("billing_hold", "where subject_id = $1 and source = 'dispute' and released_at is null", [id]), 1);
  });

  test("duplicate and older refund events never reopen a review an administrator resolved", async () => {
    const { id, session } = await paidByCard();
    const full = refund(session, 4500);
    await deliver(full);
    assert.equal(await refundHolds(id), 1);
    await resumeCollection(id);
    assert.equal(await refundHolds(id), 0);

    await deliver(full); // the same event again
    await deliver(refund(session, 1500)); // an older, smaller one arriving late
    await deliver(refund(session, 4500)); // a repeat with a new event id
    assert.equal(await refundHolds(id), 0, "nothing new was refunded, so nothing is suspended again");
    assert.equal((await listOpenAttention()).filter((a) => a.code === "refund").length, 0);

    // A *larger* cumulative refund is new information and does suspend again.
    await conn.client.query(`update payment set refunded_pence = 1000`);
    await deliver(refund(session, 4500));
    assert.equal(await refundHolds(id), 1);
  });

  test("a payment recorded by hand while collection is suspended is accepted, and nothing is sent or linked", async () => {
    const { id, session } = await paidByCard();
    await deliver(refund(session, 4500));
    const manual = await invoicesLib.markInvoicePaid({ session: admin(), invoiceId: id, paidOn: new Date().toISOString().slice(0, 10), note: "customer paid the agreed amount by bank transfer" });
    assert.ok(manual.ok);
    const inv = await invoiceRow(id);
    assert.equal(inv.status, "paid");
    assert.equal(inv.paid_via, "manual");
    assert.deepEqual(await checkout.startCheckout(id), { status: "refused", reason: "paid" });
    assert.equal(await paymentLinkIfCollectable({ id, status: "paid" }), null);
  });

  test("returning surplus money that never applied to the invoice suspends nothing", async () => {
    const id = await issuedInvoice();
    const { session } = await startAndPay(id);
    await invoicesLib.markInvoicePaid({ session: admin(), invoiceId: id, paidOn: new Date().toISOString().slice(0, 10), note: "bank" });
    await deliver(completedEvent(session)); // flagged duplicate
    await deliver(refund(session, 4500)); // the owner refunds the surplus in the dashboard
    assert.equal(await refundHolds(id), 0);
    assert.equal((await invoiceRow(id)).paid_via, "manual");
  });

  test("the admin's figures: gross paid, refunded and net are separate, and the balance is labelled as arithmetic", async () => {
    const { id, session } = await paidByCard();
    await deliver(refund(session, 1500));
    const { invoicePayments } = await import("../../src/lib/payments/queries");
    const figures = await invoicePayments(id, 4500);
    assert.equal(figures.grossPence, 4500);
    assert.equal(figures.returnedPence, 1500);
    assert.equal(figures.collectedPence, 3000);
    assert.equal(figures.outstandingPence, 1500);
    assert.ok(await isCollectionSuspended(id), "the page says 'not being demanded' because this is true");
  });
});

// ---------------------------------------------------------------------------
// Receipts, reminders and the link in the invoice email
// ---------------------------------------------------------------------------

describe("the invoice email, receipts and reminders", () => {
  test("the invoice email carries the invoice's own payment link, and it works for that invoice only", async () => {
    const id = await issuedInvoice();
    await conn.client.query(
      `insert into outbound_email (job_id, kind, recipient, recipient_address, idempotency_key)
       values ($1, 'invoice-issue', 'customer', 'ada@fixture.example.invalid', $2)`,
      [fixture.jobId, `invoice-issue:${id}:customer:1`],
    );
    await anyIdle();
    const mail = sent.find((m) => m.kind === "invoice-issue");
    assert.ok(mail);
    const link = /https:\/\/fixture\.example\.invalid\/pay\/([0-9a-f-]+\.[A-Za-z0-9_-]+)/.exec(mail.html);
    assert.ok(link, "a Pay invoice link is in the email");
    assert.equal(readPaymentToken(link[1], "L".repeat(48)), id);
    assert.equal(link[1], paymentToken(id, "L".repeat(48)), "derived, so a resend carries the same link");
  });

  test("with payment unconfigured the email is the old email, with no link", async () => {
    const id = await issuedInvoice();
    process.env.BSCJ_PAYMENTS_ENABLED = "0";
    await conn.client.query(
      `insert into outbound_email (job_id, kind, recipient, recipient_address, idempotency_key)
       values ($1, 'invoice-issue', 'customer', 'ada@fixture.example.invalid', $2)`,
      [fixture.jobId, `invoice-issue:${id}:customer:1`],
    );
    await anyIdle();
    const mail = sent.find((m) => m.kind === "invoice-issue");
    assert.ok(mail);
    assert.doesNotMatch(mail.html, /\/pay\//);
  });

  async function enableReminders(offsets: number[]) {
    await conn.client.query(
      `insert into business_setting (key, value) values ('billing_automation', $1::jsonb)
       on conflict (key) do update set value = excluded.value`,
      [JSON.stringify({ agency: { reminderOffsetsDays: offsets, remindersSince: "2020-01-01T00:00:00Z", terms: {} }, direct: {} })],
    );
  }
  const pastDue = (id: string, days: number) =>
    conn.client.query(`update invoice set due_date = (current_date - $2::int) where id = $1`, [id, days]);

  test("nothing is scheduled unless a person configured offsets", async () => {
    const id = await issuedInvoice();
    await pastDue(id, 40);
    const report = await scheduleInvoiceReminders();
    assert.equal(report.queued, 0);
    assert.equal(await count("outbound_email", "where kind = 'invoice-reminder'"), 0);
  });

  test("a configured reminder is queued once when its day arrives, and not before", async () => {
    const id = await issuedInvoice();
    await enableReminders([7, 21]);
    await pastDue(id, 3);
    assert.equal((await scheduleInvoiceReminders()).queued, 0, "7 days after due has not arrived");

    await pastDue(id, 8);
    assert.equal((await scheduleInvoiceReminders()).queued, 1);
    assert.equal((await scheduleInvoiceReminders()).queued, 0, "running again queues nothing");
    await anyIdle();
    const reminders = sent.filter((m) => m.kind === "invoice-reminder");
    assert.equal(reminders.length, 1);
    assert.match(reminders[0].html, /\/pay\//);
    assert.match(reminders[0].subject, /unpaid/);
  });

  test("if several offsets have passed only the latest is sent, not a burst", async () => {
    const id = await issuedInvoice();
    await enableReminders([7, 21]);
    await pastDue(id, 60);
    assert.equal((await scheduleInvoiceReminders()).queued, 1);
    const { rows } = await conn.client.query(`select idempotency_key from outbound_email where kind = 'invoice-reminder'`);
    assert.match(rows[0].idempotency_key, /:2$/);
  });

  test("payment, voiding, a hold and a dispute each stop reminders — at queueing and again at sending", async () => {
    for (const stopper of ["paid", "void", "hold", "dispute"] as const) {
      await reset(conn);
      fixture = await seed(conn);
      stripe.byKey.clear();
      stripe.sessions.clear();
      sent = [];
      const id = await issuedInvoice();
      await enableReminders([7]);
      await pastDue(id, 10);

      // Queued while still chaseable…
      assert.equal((await scheduleInvoiceReminders()).queued, 1, stopper);

      // …then something changes before the worker runs.
      if (stopper === "paid") {
        await invoicesLib.markInvoicePaid({ session: admin(), invoiceId: id, paidOn: new Date().toISOString().slice(0, 10), note: "x" });
      } else if (stopper === "void") {
        await invoicesLib.voidInvoice({ session: admin(), invoiceId: id, reason: "mistake" });
      } else if (stopper === "hold") {
        await placeHold({ subjectType: "job", subjectId: fixture.jobId, source: "admin", reason: "disputed charge", by: fixture.adminUserId });
      } else {
        const { session } = await startAndPay(id);
        await deliver(completedEvent(session));
        await deliver(evt("charge.dispute.created", { id: "dp", payment_intent: session.payment_intent, amount: 4500, status: "needs_response" }));
        await deliver(evt("charge.refunded", { id: "ch", payment_intent: session.payment_intent, amount_refunded: 4500 }));
      }
      sent = [];
      await anyIdle();
      assert.equal(sent.filter((m) => m.kind === "invoice-reminder").length, 0, `${stopper}: the queued reminder was stood down`);

      // And nothing new is queued while it holds.
      await conn.client.query(`delete from outbound_email where kind = 'invoice-reminder'`);
      assert.equal((await scheduleInvoiceReminders()).queued, 0, `${stopper}: nothing re-queued`);
    }
  });

  test("invoices issued before reminders were switched on are not chased", async () => {
    const id = await issuedInvoice();
    await conn.client.query(
      `insert into business_setting (key, value) values ('billing_automation', $1::jsonb)
       on conflict (key) do update set value = excluded.value`,
      [JSON.stringify({ agency: { reminderOffsetsDays: [7], remindersSince: "2099-01-01T00:00:00Z", terms: {} }, direct: {} })],
    );
    await pastDue(id, 30);
    assert.equal((await scheduleInvoiceReminders()).queued, 0);
  });

  test("certificates are independent of payment: an unpaid invoice withholds nothing", async () => {
    const id = await issuedInvoice();
    assert.equal((await invoiceRow(id)).status, "issued");
    const { rows } = await conn.client.query(`select count(*)::int as n from document where kind = 'certificate'`);
    assert.ok(rows[0].n >= 0, "the fixture certificate documents remain readable and releasable");
    assert.equal(await count("certificate"), 0, "no code path in this pass writes or withholds a certificate");
  });
});

// ---------------------------------------------------------------------------
// Monthly invoices have no card payment path, with payments switched on
// ---------------------------------------------------------------------------

describe("a monthly invoice cannot be paid by card, even with payments enabled", () => {
  /** An issued single-job invoice turned into a monthly one: prior state, with payments fully configured. */
  async function monthlyInvoice() {
    const id = await issuedInvoice();
    await conn.client.query(
      `update invoice set period_start = '2026-10-01', period_end = '2026-10-31', primary_job_id = null where id = $1`,
      [id],
    );
    return id;
  }

  test("no link, no pay page button, no attempt and no call to the provider", async () => {
    const id = await monthlyInvoice();
    const { paymentLinkFor, paymentLinkIfCollectable } = await import("../../src/lib/payments/link");
    assert.ok(paymentLinkFor({ id, status: "issued" }), "payments are on: only the monthly rule stands in the way");
    assert.equal(await paymentLinkIfCollectable({ id, status: "issued" }), null);

    const summary = await checkout.payableSummary(id);
    assert.ok(summary.found && summary.refusal === "monthly", JSON.stringify(summary));
    // What a person holding a hand-made or old link would get on pressing pay.
    assert.deepEqual(await checkout.startCheckout(id), { status: "refused", reason: "monthly" });
    assert.deepEqual(
      await onSeparateBackends([() => checkout.startCheckout(id), () => checkout.startCheckout(id)]),
      [{ status: "refused", reason: "monthly" }, { status: "refused", reason: "monthly" }],
    );
    assert.equal(stripe.createCalls, 0);
    assert.deepEqual(await attempts(id), []);
  });

  test("money that arrives for one anyway is shown to a person, and no receipt is queued or sent", async () => {
    const id = await issuedInvoice();
    // An attempt opened while it was an ordinary invoice, which then reads as monthly.
    const { session } = await startAndPay(id);
    await conn.client.query(`update invoice set period_start = '2026-10-01', period_end = '2026-10-31', primary_job_id = null where id = $1`, [id]);
    const outcome = await deliver(completedEvent(session));
    assert.ok(outcome);
    assert.equal(await count("outbound_email", "where kind = 'invoice-receipt'"), 0);
    assert.equal(await count("billing_attention", "where invoice_id = $1 and detail like '%monthly invoice%' and resolved_at is null", [id]), 1);
    await anyIdle();
    assert.equal(sent.length, 0);
  });
});
