import { and, eq, inArray, isNull, or } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { outboundEmails } from "@/lib/db/schema";
import { readSmsConfig } from "./config";
import { KNOWN_DELIVERY_STATUSES, verifyTwilioSignature } from "./twilio";

const RANKS: Record<string, number> = { accepted: 1, queued: 1, sending: 2, sent: 3, delivered: 5, undelivered: 5, failed: 5 };

export type CallbackResult = { status: 200 | 400 | 403 | 503; body: { ok: boolean } };

/**
 * A delivery callback from the provider, authenticated by its signature and by nothing else.
 *
 * - **Signature first.** The URL is the configured one, not the request's `Host`, so a forged host cannot steer it.
 * - **Duplicates and out-of-order events are harmless.** A status only replaces a *lower-ranked* one, in a single
 *   guarded UPDATE, so a late "sent" can never overwrite "delivered" and a repeat changes nothing.
 * - **Accepted is not delivered.** `state = 'sent'` means the provider accepted it; `delivered_at` is set only by a
 *   `delivered` callback. An `undelivered` or `failed` one moves the row to `failed` for the office to see.
 * - **An unknown message id is acknowledged and ignored.** Asking the provider to retry would change nothing.
 * - Nothing in the body (the tenant's number, the message text) is stored or logged.
 */
export async function receiveSmsStatus(input: {
  params: Record<string, string>;
  signature: string | null;
}): Promise<CallbackResult> {
  const config = readSmsConfig();
  if (!config.enabled) return { status: 503, body: { ok: false } };
  if (!verifyTwilioSignature(config.authToken, config.callbackUrl, input.params, input.signature)) {
    return { status: 403, body: { ok: false } };
  }
  const sid = input.params.MessageSid;
  const status = (input.params.MessageStatus ?? input.params.SmsStatus ?? "").toLowerCase();
  if (!sid || !/^SM[0-9a-f]{32}$/i.test(sid) || !KNOWN_DELIVERY_STATUSES.includes(status)) {
    // A verified request about something we do not track (for example "read" or a status added later).
    return { status: 200, body: { ok: true } };
  }

  const db = getDb();
  if (!db) return { status: 503, body: { ok: false } };

  const lower = Object.keys(RANKS).filter((k) => RANKS[k] < RANKS[status]);
  const now = new Date();
  const failed = status === "undelivered" || status === "failed";
  await db
    .update(outboundEmails)
    .set({
      deliveryStatus: status,
      deliveryUpdatedAt: now,
      ...(status === "delivered" ? { deliveredAt: now } : {}),
      ...(failed ? { state: "failed" as const, lastError: "sms_undelivered" } : {}),
      updatedAt: now,
    })
    .where(
      and(
        eq(outboundEmails.providerMessageId, sid),
        eq(outboundEmails.channel, "sms"),
        or(isNull(outboundEmails.deliveryStatus), inArray(outboundEmails.deliveryStatus, lower)),
      ),
    );
  return { status: 200, body: { ok: true } };
}
