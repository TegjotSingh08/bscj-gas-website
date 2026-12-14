import { NextResponse } from "next/server";

import { receiveSmsStatus } from "@/lib/sms/delivery";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * The text-message provider's delivery-status callback.
 *
 * Authenticated by the provider's signature over the configured URL and the form parameters, and nothing else: there is
 * no session or cookie. `403` for a signature that does not verify, `503` while text messaging is switched off, `200`
 * once a verified event has been handled (or recognised as not ours to track).
 *
 * This is **not** an inbound-message endpoint. A one-way sender ID cannot receive replies, so none are accepted here.
 */
export async function POST(request: Request) {
  let text: string;
  try {
    text = await request.text();
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  if (text.length > 20_000) return NextResponse.json({ ok: false }, { status: 400 });

  const params: Record<string, string> = {};
  for (const [key, value] of new URLSearchParams(text)) params[key] = value;

  const result = await receiveSmsStatus({ params, signature: request.headers.get("x-twilio-signature") });
  return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
}
