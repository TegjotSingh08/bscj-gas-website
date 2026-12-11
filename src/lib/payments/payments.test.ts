import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

import {
  MIN_LINK_SECRET,
  paymentsConfig,
  paymentToken,
  paymentUrl,
  readPaymentToken,
} from "./config";
import {
  checkoutRefusal,
  collectedPence,
  countedPence,
  disputeStateFor,
  mergeDisputeState,
  outstandingPence,
  type PaymentRowFacts,
} from "./model";
import { SIGNATURE_TOLERANCE_SECONDS, verifyStripeSignature } from "./stripe-signature";

const GOOD = {
  BSCJ_PAYMENTS_ENABLED: "1",
  STRIPE_SECRET_KEY: "sk_test_fixturefixture",
  STRIPE_WEBHOOK_SECRET: "whsec_fixturefixture",
  STRIPE_PAYMENT_METHOD_CONFIGURATION: "pmc_fixturefixture",
  BSCJ_PAYMENT_LINK_SECRET: "L".repeat(40),
};

describe("payment configuration", () => {
  test("is ready only with every secret present and a test-mode key", () => {
    const config = paymentsConfig(GOOD);
    assert.equal(config.ready, true);
    assert.equal(config.ready && config.mode, "test");
  });

  test("is off unless explicitly switched on", () => {
    const config = paymentsConfig({ ...GOOD, BSCJ_PAYMENTS_ENABLED: undefined });
    assert.equal(config.ready, false);
    assert.equal(paymentsConfig({}).ready, false);
  });

  test("names what is missing, never a value", () => {
    const config = paymentsConfig({ BSCJ_PAYMENTS_ENABLED: "1", STRIPE_SECRET_KEY: "sk_test_x" });
    assert.equal(config.ready, false);
    assert.ok(!config.ready && config.missing.includes("STRIPE_WEBHOOK_SECRET"));
    assert.ok(!config.ready && config.missing.includes("BSCJ_PAYMENT_LINK_SECRET"));
    assert.doesNotMatch(JSON.stringify(config), /sk_test_x/);
  });

  test("a LIVE key is refused, whatever else is set", () => {
    for (const key of ["sk_live_abc", "rk_live_abc"]) {
      const config = paymentsConfig({ ...GOOD, STRIPE_SECRET_KEY: key });
      assert.equal(config.ready, false);
      assert.match(!config.ready ? config.reason : "", /Live collection is disabled/);
    }
    assert.equal(paymentsConfig({ ...GOOD, STRIPE_SECRET_KEY: "not-a-key" }).ready, false);
  });

  test("is not ready without a card-only configuration id, or with something that is not one", () => {
    const missing = paymentsConfig({ ...GOOD, STRIPE_PAYMENT_METHOD_CONFIGURATION: undefined });
    assert.ok(!missing.ready && missing.missing.includes("STRIPE_PAYMENT_METHOD_CONFIGURATION"));
    assert.equal(paymentsConfig({ ...GOOD, STRIPE_PAYMENT_METHOD_CONFIGURATION: "pm_123" }).ready, false);
    const ok = paymentsConfig(GOOD);
    assert.ok(ok.ready && ok.paymentMethodConfiguration === "pmc_fixturefixture");
  });

  test("refuses a short link secret and a non-webhook secret", () => {
    assert.equal(paymentsConfig({ ...GOOD, BSCJ_PAYMENT_LINK_SECRET: "short" }).ready, false);
    assert.ok("x".repeat(MIN_LINK_SECRET - 1).length < MIN_LINK_SECRET);
    assert.equal(paymentsConfig({ ...GOOD, STRIPE_WEBHOOK_SECRET: "abc" }).ready, false);
  });
});

describe("the payment link token", () => {
  const secret = "S".repeat(40);
  const id = "3f1c0a52-8b0d-4a0a-9a47-0d1d2a9a0c11";
  const other = "9a1c0a52-8b0d-4a0a-9a47-0d1d2a9a0c22";

  test("round-trips, and is the same every time for the same invoice", () => {
    const token = paymentToken(id, secret);
    assert.equal(readPaymentToken(token, secret), id);
    assert.equal(paymentToken(id, secret), token);
  });

  test("a token for one invoice never opens another, and a wrong secret opens nothing", () => {
    const token = paymentToken(id, secret);
    const forged = `${other}.${token.split(".")[1]}`;
    assert.equal(readPaymentToken(forged, secret), null);
    assert.equal(readPaymentToken(token, "T".repeat(40)), null);
  });

  test("a bare invoice id, garbage and tampering are all refused", () => {
    const token = paymentToken(id, secret);
    for (const bad of [id, "", "x", `${id}.`, `${id}.abc`, token + "x", token.slice(0, -2), 12, null, undefined, "a".repeat(500)]) {
      assert.equal(readPaymentToken(bad, secret), null, String(bad));
    }
  });

  test("the URL carries the token and nothing about the payer", () => {
    const url = paymentUrl("https://app.example/", id, secret);
    assert.equal(url, `https://app.example/pay/${paymentToken(id, secret)}`);
    assert.doesNotMatch(url, /@|name|postcode/i);
  });
});

describe("verifying a webhook signature", () => {
  const secret = "whsec_fixturefixture";
  const body = JSON.stringify({ id: "evt_1", type: "x" });
  const now = 1_800_000_000;
  const sign = (t: number, payload = body, key = secret) =>
    createHmac("sha256", key).update(`${t}.${payload}`).digest("hex");

  test("accepts a genuine, fresh signature (computed independently here)", () => {
    const header = `t=${now},v1=${sign(now)}`;
    assert.deepEqual(verifyStripeSignature({ payload: body, header, secret, nowSeconds: now }), { ok: true });
  });

  test("accepts any one of several v1 signatures (a rolled secret) and ignores v0", () => {
    const header = `t=${now},v1=${"0".repeat(64)},v1=${sign(now)},v0=${sign(now)}`;
    assert.equal(verifyStripeSignature({ payload: body, header, secret, nowSeconds: now }).ok, true);
    const onlyV0 = `t=${now},v0=${sign(now)}`;
    assert.deepEqual(
      verifyStripeSignature({ payload: body, header: onlyV0, secret, nowSeconds: now }),
      { ok: false, reason: "malformed" },
    );
  });

  test("refuses a missing header, a malformed one, a wrong secret and a changed body", () => {
    assert.deepEqual(verifyStripeSignature({ payload: body, header: null, secret, nowSeconds: now }), { ok: false, reason: "missing" });
    for (const header of ["", "garbage", `t=abc,v1=${sign(now)}`, `v1=${sign(now)}`, `t=${now}`]) {
      assert.equal(verifyStripeSignature({ payload: body, header, secret, nowSeconds: now }).ok, false, header);
    }
    const good = `t=${now},v1=${sign(now)}`;
    assert.deepEqual(verifyStripeSignature({ payload: body, header: good, secret: "whsec_other", nowSeconds: now }), { ok: false, reason: "mismatch" });
    assert.deepEqual(verifyStripeSignature({ payload: body + " ", header: good, secret, nowSeconds: now }), { ok: false, reason: "mismatch" });
  });

  test("a captured request cannot be replayed outside the tolerance", () => {
    const header = `t=${now},v1=${sign(now)}`;
    assert.equal(verifyStripeSignature({ payload: body, header, secret, nowSeconds: now + SIGNATURE_TOLERANCE_SECONDS }).ok, true);
    assert.deepEqual(
      verifyStripeSignature({ payload: body, header, secret, nowSeconds: now + SIGNATURE_TOLERANCE_SECONDS + 1 }),
      { ok: false, reason: "stale" },
    );
    assert.deepEqual(
      verifyStripeSignature({ payload: body, header, secret, nowSeconds: now - SIGNATURE_TOLERANCE_SECONDS - 1 }),
      { ok: false, reason: "stale" },
    );
  });

  test("a tolerance of zero does not switch the recency check off", () => {
    const header = `t=${now},v1=${sign(now)}`;
    assert.equal(verifyStripeSignature({ payload: body, header, secret, nowSeconds: now + 99999, toleranceSeconds: 0 }).ok, false);
  });
});

const row = (over: Partial<PaymentRowFacts> = {}): PaymentRowFacts => ({
  amountPence: 4500,
  refundedPence: 0,
  disputeState: null,
  disputedPence: 0,
  appliesToInvoice: true,
  ...over,
});

describe("what a payment counts for", () => {
  test("a refund is not collected; a lost dispute is not collected; a won one is", () => {
    assert.equal(countedPence(row()), 4500);
    assert.equal(countedPence(row({ refundedPence: 1000 })), 3500);
    assert.equal(countedPence(row({ refundedPence: 4500 })), 0);
    assert.equal(countedPence(row({ disputeState: "lost", disputedPence: 4500 })), 0);
    assert.equal(countedPence(row({ disputeState: "won", disputedPence: 4500 })), 4500);
    assert.equal(countedPence(row({ disputeState: "open", disputedPence: 4500 })), 4500);
  });

  test("money that did not apply never counts, and nothing goes negative", () => {
    assert.equal(countedPence(row({ appliesToInvoice: false })), 0);
    assert.equal(countedPence(row({ refundedPence: 9000 })), 0);
    assert.equal(collectedPence([row(), row({ appliesToInvoice: false })]), 4500);
  });

  test("outstanding is what is left, and checkout is refused unless something is", () => {
    assert.equal(outstandingPence(4500, []), 4500);
    assert.equal(outstandingPence(4500, [row({ refundedPence: 1500 })]), 1500);
    assert.equal(checkoutRefusal({ monthly: false, status: "sent", totalPence: 4500, payments: [] }), null);
    assert.equal(checkoutRefusal({ monthly: false, status: "paid", totalPence: 4500, payments: [row()] }), "paid");
    assert.equal(checkoutRefusal({ monthly: false, status: "void", totalPence: 4500, payments: [] }), "void");
    assert.equal(checkoutRefusal({ monthly: false, status: "draft", totalPence: 4500, payments: [] }), "not_issued");
    assert.equal(checkoutRefusal({ monthly: false, status: "issued", totalPence: 4500, payments: [row()] }), "nothing_outstanding");
    assert.equal(
      checkoutRefusal({ monthly: false, status: "sent", totalPence: 4500, payments: [row({ disputeState: "open" })] }),
      "disputed",
    );
    assert.equal(checkoutRefusal({ monthly: false, status: "sent", totalPence: 0, payments: [] }), "nothing_outstanding");
    // A refund is money back, not a decision that it is owed again.
    assert.equal(
      checkoutRefusal({ monthly: false, status: "sent", totalPence: 4500, payments: [row({ refundedPence: 4500 })], underReview: true }),
      "under_review",
    );
    assert.equal(checkoutRefusal({ monthly: false, status: "sent", totalPence: 4500, payments: [row({ refundedPence: 4500 })] }), null, "released by a person");
    assert.equal(checkoutRefusal({ monthly: false, status: "paid", totalPence: 4500, payments: [row()], underReview: true }), "paid");
  });

  test("a monthly invoice is never payable by card, whatever else is true of it", () => {
    for (const status of ["issued", "sent"]) {
      assert.equal(checkoutRefusal({ monthly: true, status, totalPence: 4500, payments: [] }), "monthly");
      assert.equal(checkoutRefusal({ monthly: true, status, totalPence: 4500, payments: [row()], underReview: true }), "monthly");
    }
    // The more final answers still come first.
    assert.equal(checkoutRefusal({ monthly: true, status: "paid", totalPence: 4500, payments: [] }), "paid");
    assert.equal(checkoutRefusal({ monthly: true, status: "void", totalPence: 4500, payments: [] }), "void");
    assert.equal(checkoutRefusal({ monthly: true, status: "draft", totalPence: 4500, payments: [] }), "not_issued");
  });
});

describe("disputes arrive in any order", () => {
  test("provider statuses fold to open, won or lost", () => {
    for (const s of ["needs_response", "under_review", "warning_needs_response", "warning_under_review"]) {
      assert.equal(disputeStateFor(s), "open");
    }
    assert.equal(disputeStateFor("won"), "won");
    assert.equal(disputeStateFor("lost"), "lost");
    assert.equal(disputeStateFor("something_new"), null);
    assert.equal(disputeStateFor(undefined), null);
  });

  test("a final outcome is never replaced by a late 'still open'", () => {
    assert.equal(mergeDisputeState("won", "open"), "won");
    assert.equal(mergeDisputeState("lost", "open"), "lost");
    assert.equal(mergeDisputeState(null, "open"), "open");
    assert.equal(mergeDisputeState("open", "lost"), "lost");
    assert.equal(mergeDisputeState("lost", "won"), "won");
  });
});
