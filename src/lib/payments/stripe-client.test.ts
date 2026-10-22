import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { encodeForm } from "./stripe-client";

describe("Stripe form encoding", () => {
  test("nested objects and arrays use Stripe's bracket notation", () => {
    const body = decodeURIComponent(
      encodeForm({
        mode: "payment",
        line_items: [{ quantity: 1, price_data: { currency: "gbp", unit_amount: 4500, product_data: { name: "Invoice X" } } }],
        metadata: { invoice_id: "abc" },
        payment_intent_data: { metadata: { attempt_id: "def" } },
      }),
    );
    assert.match(body, /mode=payment/);
    assert.match(body, /line_items\[0\]\[quantity\]=1/);
    assert.match(body, /line_items\[0\]\[price_data\]\[unit_amount\]=4500/);
    assert.match(body, /line_items\[0\]\[price_data\]\[product_data\]\[name\]=Invoice X/);
    assert.match(body, /payment_intent_data\[metadata\]\[attempt_id\]=def/);
  });

  test("values are escaped and nulls are dropped", () => {
    const body = encodeForm({ a: "x&y=z", b: null, c: undefined, d: 0 });
    assert.equal(body, "a=x%26y%3Dz&d=0");
  });
});

import {
  checkoutSessionParams,
  createCheckoutSession,
  MethodConfigurationError,
  resetMethodConfigurationCache,
} from "./stripe-client";

const CARD_ONLY = {
  object: "payment_method_configuration",
  livemode: false,
  active: true,
  card: { available: true, display_preference: { value: "on" } },
  link: { available: true, display_preference: { value: "off" } },
  klarna: { available: true, display_preference: { value: "off" } },
};

const input = {
  secretKey: "sk_test_unused",
  idempotencyKey: "k",
  invoiceId: "inv-1",
  invoiceNumber: "BSCJ-000001",
  attemptId: "att-1",
  amountPence: 4500,
  currency: "gbp",
  successUrl: "https://example.test/ok",
  cancelUrl: "https://example.test/no",
  expiresAt: 1_800_000_000,
  paymentMethodConfiguration: "pmc_cardonly",
};

describe("Checkout is limited to a card-only configuration", () => {
  test("the request names the configuration and never the removed or blocklist parameters", () => {
    const body = decodeURIComponent(encodeForm(checkoutSessionParams(input)));
    assert.match(body, /payment_method_configuration=pmc_cardonly/);
    assert.doesNotMatch(body, /payment_method_types|excluded_payment_method_types/);
    assert.match(body, /mode=payment/);
    assert.match(body, /line_items\[0\]\[price_data\]\[unit_amount\]=4500/);
    assert.match(body, /expires_at=1800000000/);
    assert.doesNotMatch(body, /customer_email|receipt_email/);
  });

  function stubFetch(handler: (url: string, init?: RequestInit) => { status: number; body: unknown }) {
    const calls: { url: string; method: string; body: string | null }[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? "GET", body: (init?.body as string) ?? null });
      const out = handler(url, init);
      return new Response(JSON.stringify(out.body), { status: out.status });
    }) as typeof fetch;
    return { calls, restore: () => (globalThis.fetch = original) };
  }

  test("a card-only configuration lets the session be created, after one read of the configuration", async () => {
    resetMethodConfigurationCache();
    const stub = stubFetch((url) =>
      url.includes("/payment_method_configurations/")
        ? { status: 200, body: CARD_ONLY }
        : { status: 200, body: { id: "cs_test_1", url: "https://checkout.example/x", livemode: false } },
    );
    try {
      const session = await createCheckoutSession(input);
      assert.equal(session.id, "cs_test_1");
      assert.deepEqual(stub.calls.map((c) => `${c.method} ${new URL(c.url).pathname}`), [
        "GET /v1/payment_method_configurations/pmc_cardonly",
        "POST /v1/checkout/sessions",
      ]);
      await createCheckoutSession(input);
      assert.equal(stub.calls.filter((c) => c.method === "GET").length, 1, "the verdict is cached");
    } finally {
      stub.restore();
    }
  });

  test("a configuration that offers anything else stops the session before it is created", async () => {
    resetMethodConfigurationCache();
    const stub = stubFetch(() => ({
      status: 200,
      body: { ...CARD_ONLY, klarna: { available: true, display_preference: { value: "on" } } },
    }));
    try {
      await assert.rejects(createCheckoutSession(input), (e: unknown) => {
        assert.ok(e instanceof MethodConfigurationError);
        assert.deepEqual((e as MethodConfigurationError).problems, ["klarna is not off"]);
        return true;
      });
      assert.equal(stub.calls.some((c) => c.method === "POST"), false, "no session was requested");
    } finally {
      stub.restore();
    }
  });

  test("an unknown configuration id (Stripe error) stops the session too", async () => {
    resetMethodConfigurationCache();
    const stub = stubFetch(() => ({ status: 404, body: { error: { code: "resource_missing" } } }));
    try {
      await assert.rejects(createCheckoutSession(input));
      assert.equal(stub.calls.some((c) => c.method === "POST"), false);
    } finally {
      stub.restore();
    }
  });
});
