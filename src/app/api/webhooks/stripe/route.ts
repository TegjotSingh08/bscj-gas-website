import { NextResponse } from "next/server";

import { receiveStripeEvent } from "@/lib/payments/events";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * The payment provider's webhook endpoint.
 *
 * **Authenticated by the signature and by nothing else.** There is no session,
 * no cookie, and no same-origin check — a provider's server is not a browser —
 * so the one thing standing between this URL and the invoices is the HMAC over
 * the exact bytes received, keyed by the endpoint's signing secret and bounded
 * to a five-minute window. It is verified before the body is parsed, and a
 * body that does not verify is never looked at again.
 *
 * **The raw body is read as text and never re-serialised.** The signature
 * covers the bytes as sent.
 *
 * Replies carry no detail: `400` for anything that does not verify or parse,
 * `503` when payment is not configured (so the provider keeps retrying while
 * the owner finishes setup), `500` only if the event could not be stored, and
 * `200` once it has been — whether or not processing then succeeded, because
 * a stored event is recovered by the sweep and asking the provider to deliver
 * it again would only repeat the failure.
 */
export async function POST(request: Request) {
  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  if (rawBody.length > 1_000_000) {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }

  const result = await receiveStripeEvent({
    rawBody,
    signature: request.headers.get("stripe-signature"),
  });
  return NextResponse.json(result.body, {
    status: result.status,
    headers: { "Cache-Control": "no-store" },
  });
}
