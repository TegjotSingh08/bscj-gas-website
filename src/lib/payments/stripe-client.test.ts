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
