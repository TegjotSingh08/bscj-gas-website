/**
 * Hard limits on how much an isolated test deployment may send.
 *
 * Two optional counters, each read from the environment, both **absent on the pilot and any ordinary deployment (no
 * limit, behaviour unchanged)**:
 *
 * - `BSCJ_EMAIL_MAX_SEND_ATTEMPTS` — the most provider attempts the outbox may ever make. Every attempt is counted
 *   before it is made (the outbox already spends the attempt first), including retries and refusals.
 * - `BSCJ_EMAIL_MAX_DELIVERED` — the most messages the provider may ever have accepted.
 *
 * Both count rows already in the database, so the limit survives restarts, redeploys and serverless instances, and
 * applies to every kind of message the outbox sends. A value that is present but not a whole number of at least zero
 * is treated as **zero**: a typo narrows the limit, never widens it.
 */

type Env = Record<string, string | undefined>;

export const MAX_ATTEMPTS_VARIABLE = "BSCJ_EMAIL_MAX_SEND_ATTEMPTS";
export const MAX_DELIVERED_VARIABLE = "BSCJ_EMAIL_MAX_DELIVERED";

/** `null` when unset (no limit); otherwise a whole number, with anything unreadable meaning 0. */
export function readLimit(name: string, env: Env = process.env): number | null {
  const raw = env[name];
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  return /^\d{1,6}$/.test(trimmed) ? Number(trimmed) : 0;
}

export type SendBudget = { maxAttempts: number | null; maxDelivered: number | null };

export function sendBudget(env: Env = process.env): SendBudget {
  return { maxAttempts: readLimit(MAX_ATTEMPTS_VARIABLE, env), maxDelivered: readLimit(MAX_DELIVERED_VARIABLE, env) };
}

/** Whether another attempt may be made, given what has already been spent. */
export function budgetAllows(budget: SendBudget, spent: { attempts: number; delivered: number }): boolean {
  if (budget.maxAttempts !== null && spent.attempts >= budget.maxAttempts) return false;
  if (budget.maxDelivered !== null && spent.delivered >= budget.maxDelivered) return false;
  return true;
}
