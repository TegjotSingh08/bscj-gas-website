import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Verifying that a webhook came from Stripe.
 *
 * Written out rather than imported because it is short, security-critical and
 * documented precisely (docs.stripe.com/webhooks, "Verify manually"):
 *
 * 1. `Stripe-Signature` is `t=<unix seconds>,v1=<hex>[,v1=<hex>…][,v0=…]`.
 * 2. The signed payload is `<t>.<raw request body>`.
 * 3. The expected signature is HMAC-SHA256 of that, keyed by the endpoint
 *    secret (`whsec_…`), hex-encoded.
 * 4. Only `v1` is accepted — `v0` exists for test events and accepting it would
 *    be a downgrade. More than one `v1` appears while a secret is being rolled.
 * 5. Compare in constant time, and refuse a timestamp outside the tolerance
 *    (five minutes), which is what stops a captured request being replayed.
 *
 * **The body must be the raw bytes** as received. A parsed-and-reserialised
 * body does not verify, and a handler that verifies a re-serialisation is
 * verifying something Stripe did not sign.
 */

export const SIGNATURE_TOLERANCE_SECONDS = 300;

export type SignatureCheck =
  | { ok: true }
  | { ok: false; reason: "missing" | "malformed" | "stale" | "mismatch" };

export function verifyStripeSignature(input: {
  payload: string;
  header: string | null;
  secret: string;
  /** Seconds since the epoch. Injected so tests control the clock. */
  nowSeconds?: number;
  toleranceSeconds?: number;
}): SignatureCheck {
  const { payload, header, secret } = input;
  if (!header) return { ok: false, reason: "missing" };

  let timestamp: string | null = null;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const eq = part.indexOf("=");
    if (eq < 1) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key === "t") timestamp = value;
    else if (key === "v1") signatures.push(value);
  }

  if (!timestamp || !/^\d{1,12}$/.test(timestamp) || signatures.length === 0) {
    return { ok: false, reason: "malformed" };
  }

  const expected = createHmac("sha256", secret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  const expectedBuffer = Buffer.from(expected);

  const matches = signatures.some((candidate) => {
    const buffer = Buffer.from(candidate);
    return buffer.length === expectedBuffer.length && timingSafeEqual(buffer, expectedBuffer);
  });
  if (!matches) return { ok: false, reason: "mismatch" };

  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const tolerance = input.toleranceSeconds ?? SIGNATURE_TOLERANCE_SECONDS;
  // A tolerance of zero would disable the recency check, so it is not honoured.
  if (tolerance <= 0 || Math.abs(now - Number(timestamp)) > tolerance) {
    return { ok: false, reason: "stale" };
  }

  return { ok: true };
}
