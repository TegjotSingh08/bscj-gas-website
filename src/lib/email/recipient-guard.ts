/**
 * The recipient allowlist for an isolated, email-sending test deployment.
 *
 * `BSCJ_EMAIL_ALLOWED_RECIPIENTS` is a list of exact addresses (separated by
 * commas, semicolons or whitespace, compared case-insensitively). When the
 * variable is **present** — even empty — a message may be handed to the email
 * provider only if its recipient is on the list. A message to anyone else is
 * refused *before* any request is made, and the outbox treats that as terminal
 * (no retries), so it can neither leave the building nor spin.
 *
 * - **Unset (the pilot and any ordinary deployment): no restriction.** Behaviour
 *   is exactly what it was.
 * - **Set but empty or all-invalid: nothing is allowed.** The restriction fails
 *   closed rather than open.
 * - **Exact addresses only**, no wildcards and no domains: a typo can only ever
 *   narrow the list.
 *
 * Every send passes through one transport function (`deliver` in `send.ts`), so
 * this covers invitations, invoices, receipts, reminders, password resets and
 * the internal alerts, whether they were sent first time or retried from the queue.
 */

type Env = Record<string, string | undefined>;

export const RECIPIENT_ALLOWLIST_VARIABLE = "BSCJ_EMAIL_ALLOWED_RECIPIENTS";

/** A deliberately plain shape check; the provider validates properly. */
const ADDRESS = /^[^\s@,;<>()]+@[^\s@,;<>()]+\.[^\s@,;<>()]+$/;

/** `null` when no restriction is configured; otherwise the permitted set (possibly empty). */
export function allowedRecipients(env: Env = process.env): Set<string> | null {
  const raw = env[RECIPIENT_ALLOWLIST_VARIABLE];
  if (raw === undefined) return null;
  return new Set(
    raw
      .split(/[\s,;]+/)
      .map((part) => part.trim().toLowerCase())
      .filter((part) => ADDRESS.test(part)),
  );
}

export function isRecipientAllowed(to: string, env: Env = process.env): boolean {
  const allowed = allowedRecipients(env);
  if (allowed === null) return true;
  return allowed.has(to.trim().toLowerCase());
}
