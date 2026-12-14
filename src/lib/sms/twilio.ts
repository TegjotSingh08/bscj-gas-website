import { createHmac, timingSafeEqual } from "node:crypto";

import { readSmsConfig, type SmsConfig } from "./config";

/**
 * The one place that talks to the text-message provider (Twilio's Messages API) and checks what it says back.
 * Plain `fetch`, no SDK, so nothing new enters the dependency tree.
 */

export type SmsSendResult =
  | { status: "accepted"; providerMessageId: string }
  | { status: "not_enabled"; reason: "switch_off" | "not_configured" }
  | { status: "recipient_not_allowed" }
  | { status: "budget_exhausted" }
  | { status: "rate_limited" }
  /** The provider refused the request outright: nothing was sent and retrying the same request cannot help. */
  | { status: "rejected"; reason: string }
  /**
   * **We do not know whether it was sent.** A timeout, a dropped connection or a server error after the request left.
   * The Messages API has no idempotency key, so retrying could text the tenant twice: this is stopped for a person.
   */
  | { status: "uncertain"; reason: "timeout" | "provider_error" };

const TIMEOUT_MS = 8000;

export async function sendSms(input: {
  to: string;
  body: string;
  /** Messages already accepted in the last 24 hours, supplied by the caller from the database. */
  sentInLast24h: number;
  config?: SmsConfig;
  fetchImpl?: typeof fetch;
}): Promise<SmsSendResult> {
  const config = input.config ?? readSmsConfig();
  if (!config.enabled) return { status: "not_enabled", reason: config.reason };
  if (config.allowed && !config.allowed.includes(input.to)) return { status: "recipient_not_allowed" };
  if (input.sentInLast24h >= config.dailyLimit) return { status: "budget_exhausted" };

  const params = new URLSearchParams({
    To: input.to,
    From: config.senderId,
    Body: input.body,
    StatusCallback: config.callbackUrl,
  });
  const authorisation = Buffer.from(`${config.accountSid}:${config.authToken}`).toString("base64");

  let response: Response;
  try {
    response = await (input.fetchImpl ?? fetch)(
      `https://api.twilio.com/2010-04-01/Accounts/${config.accountSid}/Messages.json`,
      {
        method: "POST",
        headers: { Authorization: `Basic ${authorisation}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: params,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );
  } catch {
    return { status: "uncertain", reason: "timeout" };
  }

  if (response.status === 429) return { status: "rate_limited" };
  if (response.status >= 500) return { status: "uncertain", reason: "provider_error" };
  if (response.status === 401 || response.status === 403) return { status: "rejected", reason: "unauthorised" };
  if (!response.ok) return { status: "rejected", reason: "provider_refused" };

  try {
    const json = (await response.json()) as { sid?: unknown };
    if (typeof json.sid === "string" && /^SM[0-9a-f]{32}$/i.test(json.sid)) {
      return { status: "accepted", providerMessageId: json.sid };
    }
  } catch {
    /* fall through */
  }
  // 2xx with a body we cannot read: it was probably accepted. Treat as uncertain, never as "not sent".
  return { status: "uncertain", reason: "provider_error" };
}

// ---------------------------------------------------------------------------
// Callbacks
// ---------------------------------------------------------------------------

/**
 * Twilio's signature: HMAC-SHA1 (key: the account auth token) over the full callback URL followed by every form
 * parameter's name and value, parameters sorted by name; base64. Compared in constant time.
 */
export function twilioSignature(authToken: string, url: string, params: Record<string, string>): string {
  const data = Object.keys(params)
    .sort()
    .reduce((acc, key) => acc + key + params[key], url);
  return createHmac("sha1", authToken).update(Buffer.from(data, "utf8")).digest("base64");
}

export function verifyTwilioSignature(
  authToken: string,
  url: string,
  params: Record<string, string>,
  header: string | null,
): boolean {
  if (!header) return false;
  const expected = Buffer.from(twilioSignature(authToken, url, params));
  const given = Buffer.from(header);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Provider statuses in the order a message can only move forward through. `delivered` is final and good. */
const RANK: Record<string, number> = {
  accepted: 1,
  queued: 1,
  sending: 2,
  sent: 3,
  delivered: 5,
  // Both are final failures. Neither may be overwritten by a late, out-of-order "sent".
  undelivered: 5,
  failed: 5,
};

export const KNOWN_DELIVERY_STATUSES = Object.keys(RANK);

/** Whether `incoming` may replace `current`. Equal rank never does, so a duplicate callback changes nothing. */
export function advances(current: string | null, incoming: string): boolean {
  const next = RANK[incoming];
  if (next === undefined) return false;
  if (current === null) return true;
  const now = RANK[current];
  return now === undefined || next > now;
}
