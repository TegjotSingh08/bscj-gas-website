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

import { checkoutSessionParams, EXCLUDED_PAYMENT_METHOD_TYPES } from "./stripe-client";

describe("Checkout is card-only", () => {
  const input = {
    secretKey: "unused",
    idempotencyKey: "k",
    invoiceId: "inv-1",
    invoiceNumber: "BSCJ-000001",
    attemptId: "att-1",
    amountPence: 4500,
    currency: "gbp",
    successUrl: "https://example.test/ok",
    cancelUrl: "https://example.test/no",
    expiresAt: 1_800_000_000,
  };

  test("the removed `payment_method_types` parameter is never sent", () => {
    assert.equal("payment_method_types" in checkoutSessionParams(input), false);
  });

  test("card is never excluded, nothing is listed twice, and the known non-card methods are", () => {
    assert.ok(!EXCLUDED_PAYMENT_METHOD_TYPES.includes("card"));
    assert.equal(new Set(EXCLUDED_PAYMENT_METHOD_TYPES).size, EXCLUDED_PAYMENT_METHOD_TYPES.length);
    for (const type of ["klarna", "revolut_pay", "paypal", "afterpay_clearpay", "sepa_debit", "bacs_debit"]) {
      assert.ok(EXCLUDED_PAYMENT_METHOD_TYPES.includes(type), type);
    }
  });

  test("the encoded body carries every exclusion, indexed, and nothing else changes", () => {
    const body = decodeURIComponent(encodeForm(checkoutSessionParams(input)));
    const encoded = body.split("&").filter((p) => p.startsWith("excluded_payment_method_types["));
    assert.equal(encoded.length, EXCLUDED_PAYMENT_METHOD_TYPES.length);
    assert.ok(encoded.includes("excluded_payment_method_types[0]=acss_debit"));
    assert.ok(body.includes("excluded_payment_method_types[17]=klarna"));
    assert.match(body, /mode=payment/);
    assert.match(body, /line_items\[0\]\[price_data\]\[unit_amount\]=4500/);
    assert.match(body, /line_items\[0\]\[price_data\]\[currency\]=gbp/);
    assert.match(body, /expires_at=1800000000/);
    assert.doesNotMatch(body, /customer_email|receipt_email/);
  });
});
