/**
 * Whether, and how, this deployment may send text messages.
 *
 * **Off unless every one of these is set.** The switch alone is not enough: an enabled switch with no daily limit
 * would be an uncapped spend, so a missing limit refuses to send rather than assuming a number.
 *
 *   SMS_ENABLED=1              the switch (anything else is off)
 *   TWILIO_ACCOUNT_SID         provider account
 *   TWILIO_AUTH_TOKEN          provider secret (also signs delivery callbacks). Never logged, never returned.
 *   SMS_SENDER_ID              the alphanumeric sender shown to the tenant (1-11 letters/digits, one-way)
 *   SMS_STATUS_CALLBACK_URL    the exact public URL of /api/sms/status; part of what the signature covers
 *   SMS_DAILY_SEND_LIMIT       a whole number of messages in any rolling 24 hours (required; 0 sends nothing)
 *   SMS_ALLOWED_RECIPIENTS     optional comma-separated E.164 numbers; when set, nothing else is ever sent to
 *
 * A test deployment sets SMS_ALLOWED_RECIPIENTS to one number and a small limit; the pilot sets neither until
 * the owner has approved a real test.
 */
export type SmsConfig =
  | { enabled: false; reason: "switch_off" | "not_configured" }
  | {
      enabled: true;
      accountSid: string;
      authToken: string;
      senderId: string;
      callbackUrl: string;
      dailyLimit: number;
      allowed: string[] | null;
    };

export function readSmsConfig(env: Record<string, string | undefined> = process.env): SmsConfig {
  if (env.SMS_ENABLED !== "1") return { enabled: false, reason: "switch_off" };
  const accountSid = env.TWILIO_ACCOUNT_SID?.trim();
  const authToken = env.TWILIO_AUTH_TOKEN?.trim();
  const senderId = env.SMS_SENDER_ID?.trim();
  const callbackUrl = env.SMS_STATUS_CALLBACK_URL?.trim();
  const limit = env.SMS_DAILY_SEND_LIMIT?.trim();
  if (
    !accountSid || !/^AC[0-9a-f]{32}$/i.test(accountSid) ||
    !authToken || !senderId || !/^[A-Za-z0-9]{1,11}$/.test(senderId) || /^\d+$/.test(senderId) ||
    !callbackUrl || !/^https:\/\//.test(callbackUrl) ||
    !limit || !/^\d{1,4}$/.test(limit)
  ) {
    return { enabled: false, reason: "not_configured" };
  }
  const allowed = env.SMS_ALLOWED_RECIPIENTS?.split(",").map((n) => n.trim()).filter(Boolean) ?? null;
  return {
    enabled: true,
    accountSid,
    authToken,
    senderId,
    callbackUrl,
    dailyLimit: Number(limit),
    allowed: allowed && allowed.length ? allowed : null,
  };
}
