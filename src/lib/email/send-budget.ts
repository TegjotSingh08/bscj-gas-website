/**
 * Hard limits on how much an isolated test deployment may send. The rules, with no database in them.
 *
 * Two optional limits, **both absent on the pilot and any ordinary deployment (no limit, nothing counted)**:
 *
 * - `BSCJ_EMAIL_MAX_SEND_ATTEMPTS` — the most requests that may ever be made to the email provider.
 * - `BSCJ_EMAIL_MAX_ACCEPTED` — the most of those that may be accepted **or might have been**.
 *
 * "Accepted" means the provider's API answered success. It does **not** mean delivered: delivery and arrival in an
 * inbox are checked separately, by a person and in the provider's own log.
 *
 * Counting, conservatively (`send-budget-store.ts` makes the reservation atomically):
 *
 * - Capacity is **reserved before** the request. Each retry is a new request and a new reservation, even when the
 *   provider would deduplicate it by idempotency key.
 * - A definite refusal by the provider (4xx) spends the attempt and releases the accepted-send capacity.
 * - A timeout, network error, 5xx, unreadable answer or "already in flight" is **uncertain**: it may have been
 *   accepted, so it keeps holding accepted-send capacity.
 * - A process that dies between reserving and recording leaves the reservation **pending**, which also keeps holding
 *   capacity. Nothing releases it automatically.
 * - A recipient the allowlist refuses, or a deployment with no email credentials, makes no request and spends nothing.
 *
 * A value that is present but not a whole number of at least zero is **zero**: a typo narrows a limit, never widens it.
 */

type Env = Record<string, string | undefined>;

export const MAX_ATTEMPTS_VARIABLE = "BSCJ_EMAIL_MAX_SEND_ATTEMPTS";
export const MAX_ACCEPTED_VARIABLE = "BSCJ_EMAIL_MAX_ACCEPTED";

/** `null` when unset (no limit); otherwise a whole number, with anything unreadable meaning 0. */
export function readLimit(name: string, env: Env = process.env): number | null {
  const raw = env[name];
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  return /^\d{1,6}$/.test(trimmed) ? Number(trimmed) : 0;
}

export type SendBudget = { maxAttempts: number | null; maxAccepted: number | null };

export function sendBudget(env: Env = process.env): SendBudget {
  return { maxAttempts: readLimit(MAX_ATTEMPTS_VARIABLE, env), maxAccepted: readLimit(MAX_ACCEPTED_VARIABLE, env) };
}

export function isLimited(budget: SendBudget): boolean {
  return budget.maxAttempts !== null || budget.maxAccepted !== null;
}

/** What became of one reserved request. */
export type SendOutcome = "accepted" | "refused" | "uncertain";
