import "server-only";

import { and, desc, eq, sql } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { billingAttention } from "@/lib/db/schema";

/**
 * Billing things that need a person.
 *
 * The rule this exists to keep: **nothing about billing fails silently.**
 * Missing information, a changed price, a failed automation step, a duplicate
 * payment, a refund and a dispute each open one row here, keyed so that the
 * same problem noticed twice is one row, and each stays open until the code
 * that fixed it (or an administrator) resolves it.
 *
 * Never fatal: opening an attention row must not be able to fail the act that
 * noticed the problem, and every function degrades to a no-op without a
 * database.
 */

export const ATTENTION_CODES = {
  /** The job's payer, price or business configuration is not complete. */
  notReady: "not_ready",
  /** The invoice would not match the price the job was agreed at. */
  priceChanged: "price_changed",
  /** Further work was approved or done on this job, so a person decides what is charged. */
  furtherWork: "further_work",
  /** Somebody already started an invoice for this job. */
  draftExists: "draft_exists",
  /** An automation step failed and is waiting to be retried. */
  automationFailed: "automation_failed",
  /** Money arrived that did not settle its invoice. */
  duplicatePayment: "duplicate_payment",
  /** A payment event could not be tied to one of our invoices or amounts. */
  unmatchedPayment: "unmatched_payment",
  /** Money was refunded after being collected. */
  refund: "refund",
  /** A customer has disputed a charge. */
  dispute: "dispute",
  /** A provider event would not process after repeated tries. */
  eventFailed: "event_failed",
} as const;

export type AttentionCode = (typeof ATTENTION_CODES)[keyof typeof ATTENTION_CODES];

export type AttentionRow = {
  id: string;
  jobId: string | null;
  invoiceId: string | null;
  code: string;
  detail: string;
  attempts: number;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export const jobAttentionKey = (jobId: string, code: string) => `job:${jobId}:${code}`;
export const invoiceAttentionKey = (invoiceId: string, code: string, ref?: string) =>
  ref ? `invoice:${invoiceId}:${code}:${ref}` : `invoice:${invoiceId}:${code}`;

/** Opens the row, or — if the same problem is already open — refreshes it. */
export async function openAttention(input: {
  jobId?: string | null;
  invoiceId?: string | null;
  code: AttentionCode;
  detail: string;
  dedupeKey: string;
  error?: string | null;
  countAttempt?: boolean;
}): Promise<void> {
  const db = getDb();
  if (!db) return;
  try {
    await db
      .insert(billingAttention)
      .values({
        jobId: input.jobId ?? null,
        invoiceId: input.invoiceId ?? null,
        code: input.code,
        detail: input.detail.slice(0, 500),
        dedupeKey: input.dedupeKey,
        state: "open",
        attempts: input.countAttempt ? 1 : 0,
        lastError: input.error ?? null,
      })
      .onConflictDoUpdate({
        target: billingAttention.dedupeKey,
        targetWhere: sql`${billingAttention.state} = 'open'`,
        set: {
          detail: input.detail.slice(0, 500),
          lastError: input.error ?? null,
          attempts: input.countAttempt
            ? sql`${billingAttention.attempts} + 1`
            : billingAttention.attempts,
          updatedAt: new Date(),
        },
      });
  } catch {
    // A missing attention row is a smaller problem than the act that raised it.
  }
}

export async function resolveAttention(dedupeKey: string): Promise<void> {
  const db = getDb();
  if (!db) return;
  try {
    await db
      .update(billingAttention)
      .set({ state: "resolved", resolvedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(billingAttention.dedupeKey, dedupeKey), eq(billingAttention.state, "open")));
  } catch {
    // ignored
  }
}

export async function resolveAttentionById(id: string): Promise<boolean> {
  const db = getDb();
  if (!db) return false;
  const done = await db
    .update(billingAttention)
    .set({ state: "resolved", resolvedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(billingAttention.id, id), eq(billingAttention.state, "open")))
    .returning({ id: billingAttention.id });
  return done.length > 0;
}

export async function listOpenAttention(limit = 100): Promise<AttentionRow[]> {
  const db = getDb();
  if (!db) return [];
  return db
    .select({
      id: billingAttention.id,
      jobId: billingAttention.jobId,
      invoiceId: billingAttention.invoiceId,
      code: billingAttention.code,
      detail: billingAttention.detail,
      attempts: billingAttention.attempts,
      lastError: billingAttention.lastError,
      createdAt: billingAttention.createdAt,
      updatedAt: billingAttention.updatedAt,
    })
    .from(billingAttention)
    .where(eq(billingAttention.state, "open"))
    .orderBy(desc(billingAttention.createdAt))
    .limit(limit);
}

export async function countOpenAttention(): Promise<number> {
  const db = getDb();
  if (!db) return 0;
  try {
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(billingAttention)
      .where(eq(billingAttention.state, "open"));
    return row?.n ?? 0;
  } catch {
    return 0;
  }
}
