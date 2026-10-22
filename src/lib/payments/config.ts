import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Payment configuration and the payment link's token. Pure: nothing here
 * touches a database or the network, so every rule is testable on its own.
 *
 * **Test mode only, enforced in code.** A live key is *refused*, not merely
 * unused: `paymentsConfig` returns `not_ready` for `sk_live_…` / `rk_live_…`
 * whatever else is set. Live collection is a separate activation with its own
 * checklist (`docs/PAYMENTS_SETUP.md`), and the day it happens is the day this
 * refusal is deliberately changed in a reviewed commit — not a variable
 * somebody sets by accident.
 *
 * **Nothing is read from a request.** Every value comes from the server's own
 * environment, which an HTTP client cannot set.
 */

export type PaymentsConfig =
  | {
      ready: true;
      mode: "test";
      secretKey: string;
      webhookSecret: string;
      linkSecret: string;
      /** The card-only payment-method configuration (`pmc_…`) Checkout is limited to. */
      paymentMethodConfiguration: string;
    }
  | { ready: false; reason: string; missing: string[] };

type Env = Record<string, string | undefined>;

/** Minimum length for the link-signing secret. 32 random bytes is far more. */
export const MIN_LINK_SECRET = 32;

export function paymentsConfig(env: Env = process.env): PaymentsConfig {
  const missing: string[] = [];

  if (env.BSCJ_PAYMENTS_ENABLED !== "1") {
    return {
      ready: false,
      reason: "Online payment is switched off (BSCJ_PAYMENTS_ENABLED is not 1).",
      missing: ["BSCJ_PAYMENTS_ENABLED"],
    };
  }

  const secretKey = (env.STRIPE_SECRET_KEY ?? "").trim();
  const webhookSecret = (env.STRIPE_WEBHOOK_SECRET ?? "").trim();
  const linkSecret = (env.BSCJ_PAYMENT_LINK_SECRET ?? "").trim();
  const methodConfiguration = (env.STRIPE_PAYMENT_METHOD_CONFIGURATION ?? "").trim();

  if (!secretKey) missing.push("STRIPE_SECRET_KEY");
  if (!webhookSecret) missing.push("STRIPE_WEBHOOK_SECRET");
  if (linkSecret.length < MIN_LINK_SECRET) missing.push("BSCJ_PAYMENT_LINK_SECRET");
  if (!methodConfiguration) missing.push("STRIPE_PAYMENT_METHOD_CONFIGURATION");

  if (missing.length > 0) {
    return {
      ready: false,
      reason: `Payment configuration is incomplete: ${missing.join(", ")}.`,
      missing,
    };
  }

  if (/^(sk|rk)_live_/.test(secretKey)) {
    return {
      ready: false,
      reason:
        "A live Stripe key is configured. Live collection is disabled in this build; use a test-mode key.",
      missing: [],
    };
  }
  if (!/^(sk|rk)_test_/.test(secretKey)) {
    return {
      ready: false,
      reason: "STRIPE_SECRET_KEY is not a Stripe test-mode key.",
      missing: [],
    };
  }
  if (!/^whsec_/.test(webhookSecret)) {
    return {
      ready: false,
      reason: "STRIPE_WEBHOOK_SECRET is not a webhook signing secret.",
      missing: [],
    };
  }

  if (!/^pmc_[A-Za-z0-9]+$/.test(methodConfiguration)) {
    return {
      ready: false,
      reason: "STRIPE_PAYMENT_METHOD_CONFIGURATION is not a payment method configuration id (pmc_…).",
      missing: [],
    };
  }

  return {
    ready: true,
    mode: "test",
    secretKey,
    webhookSecret,
    linkSecret,
    paymentMethodConfiguration: methodConfiguration,
  };
}

// ---------------------------------------------------------------------------
// The payment link
// ---------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mac(invoiceId: string, secret: string): string {
  return createHmac("sha256", secret)
    .update(`bscj-pay:v1:${invoiceId.toLowerCase()}`)
    .digest("base64url");
}

/**
 * The token in an invoice's payment link: `<invoice id>.<keyed MAC>`.
 *
 * **Derived, not stored.** The same invoice always yields the same link, so a
 * resent email and a retried send carry a link that still works, and nothing
 * has to be kept (or leaked from a database) to honour it. The id is a random
 * UUID and the MAC is keyed, so knowing one invoice's link reveals nothing
 * about another's, and the link cannot be guessed or enumerated.
 *
 * It grants exactly one thing — starting a payment for *this* invoice, and
 * only while it is payable. It does not show the payer's name or address, and
 * it is not a session.
 */
export function paymentToken(invoiceId: string, linkSecret: string): string {
  return `${invoiceId.toLowerCase()}.${mac(invoiceId, linkSecret)}`;
}

/** The invoice a token names, if (and only if) its MAC is genuine. */
export function readPaymentToken(token: unknown, linkSecret: string): string | null {
  if (typeof token !== "string" || token.length > 120) return null;
  const dot = token.indexOf(".");
  if (dot !== 36) return null;
  const invoiceId = token.slice(0, dot);
  const given = token.slice(dot + 1);
  if (!UUID.test(invoiceId) || given === "") return null;

  const expected = mac(invoiceId, linkSecret);
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return null;
  return timingSafeEqual(a, b) ? invoiceId.toLowerCase() : null;
}

/** The link as it appears in an email. */
export function paymentUrl(origin: string, invoiceId: string, linkSecret: string): string {
  return `${origin.replace(/\/$/, "")}/pay/${paymentToken(invoiceId, linkSecret)}`;
}
