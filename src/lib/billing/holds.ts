import "server-only";

import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { billingHolds } from "@/lib/db/schema";

/**
 * Billing holds: a reason not to invoice, collect or chase.
 *
 * A hold on a **job**, an **agency**, a **customer** or an **invoice** stops
 * automatic invoicing and automatic reminders for everything it covers. It does
 * not stop a person doing something deliberately, and it does not stop a
 * customer paying an invoice they are holding a link to — a dispute is the one
 * exception, handled in `payments/model.ts`.
 *
 * `source` keeps an administrator's hold and a dispute's hold apart: releasing
 * one never releases the other.
 */

export type HoldSubject = {
  jobId?: string | null;
  organisationId?: string | null;
  customerId?: string | null;
  invoiceId?: string | null;
};

export type ActiveHold = { subjectType: string; source: string; reason: string };

export async function activeHoldsFor(subject: HoldSubject): Promise<ActiveHold[]> {
  const db = getDb();
  if (!db) return [];

  const clauses: ReturnType<typeof and>[] = [];
  const add = (type: string, id: string | null | undefined) => {
    if (id) clauses.push(and(eq(billingHolds.subjectType, type), eq(billingHolds.subjectId, id)));
  };
  add("job", subject.jobId);
  add("organisation", subject.organisationId);
  add("customer", subject.customerId);
  add("invoice", subject.invoiceId);
  if (clauses.length === 0) return [];

  return db
    .select({
      subjectType: billingHolds.subjectType,
      source: billingHolds.source,
      reason: billingHolds.reason,
    })
    .from(billingHolds)
    .where(and(isNull(billingHolds.releasedAt), or(...clauses)));
}

export async function placeHold(input: {
  subjectType: "job" | "organisation" | "customer" | "invoice";
  subjectId: string;
  source: "admin" | "dispute" | "refund";
  reason: string;
  by: string | null;
}): Promise<boolean> {
  const db = getDb();
  if (!db) return false;
  const inserted = await db
    .insert(billingHolds)
    .values({
      subjectType: input.subjectType,
      subjectId: input.subjectId,
      source: input.source,
      reason: input.reason.slice(0, 300),
      createdBy: input.by,
    })
    .onConflictDoNothing()
    .returning({ id: billingHolds.id });
  return inserted.length > 0;
}

export async function releaseHold(input: {
  subjectType: string;
  subjectId: string;
  source: "admin" | "dispute" | "refund";
  by: string | null;
}): Promise<boolean> {
  const db = getDb();
  if (!db) return false;
  const released = await db
    .update(billingHolds)
    .set({ releasedAt: new Date(), releasedBy: input.by })
    .where(
      and(
        eq(billingHolds.subjectType, input.subjectType),
        eq(billingHolds.subjectId, input.subjectId),
        eq(billingHolds.source, input.source),
        isNull(billingHolds.releasedAt),
      ),
    )
    .returning({ id: billingHolds.id });
  return released.length > 0;
}

export async function countActiveHolds(): Promise<number> {
  const db = getDb();
  if (!db) return 0;
  try {
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(billingHolds)
      .where(isNull(billingHolds.releasedAt));
    return row?.n ?? 0;
  } catch {
    return 0;
  }
}

export type HoldRow = {
  id: string;
  subjectType: string;
  subjectId: string;
  source: string;
  reason: string;
  createdAt: Date;
};

export async function listActiveHolds(limit = 100): Promise<HoldRow[]> {
  const db = getDb();
  if (!db) return [];
  return db
    .select({
      id: billingHolds.id,
      subjectType: billingHolds.subjectType,
      subjectId: billingHolds.subjectId,
      source: billingHolds.source,
      reason: billingHolds.reason,
      createdAt: billingHolds.createdAt,
    })
    .from(billingHolds)
    .where(isNull(billingHolds.releasedAt))
    .limit(limit);
}

/**
 * Whether collection of this invoice is suspended pending a person's decision.
 *
 * True while a **refund** or a **dispute** hold is active on the invoice. An
 * administrator's hold on a job or an agency (which stops *automation*) does
 * not stop a customer paying an invoice they hold a link to; these two do,
 * because the money has moved the other way and nobody has yet decided what,
 * if anything, is still owed.
 */
export async function isCollectionSuspended(invoiceId: string): Promise<boolean> {
  const db = getDb();
  if (!db) return false;
  const rows = await db
    .select({ id: billingHolds.id })
    .from(billingHolds)
    .where(
      and(
        eq(billingHolds.subjectType, "invoice"),
        eq(billingHolds.subjectId, invoiceId),
        inArray(billingHolds.source, ["refund", "dispute"]),
        isNull(billingHolds.releasedAt),
      ),
    )
    .limit(1);
  return rows.length > 0;
}
