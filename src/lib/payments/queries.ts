import "server-only";

import { desc, eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { paymentAttempts, payments } from "@/lib/db/schema";
import { collectedPence, outstandingPence } from "./model";

export type InvoicePayments = {
  payments: {
    id: string;
    amountPence: number;
    refundedPence: number;
    disputeState: string | null;
    appliesToInvoice: boolean;
    duplicateReason: string | null;
    mode: string;
    paymentIntentId: string;
    receivedAt: Date;
  }[];
  attempts: {
    id: string;
    status: string;
    amountPence: number;
    lastError: string | null;
    createdAt: Date;
  }[];
  collectedPence: number;
  outstandingPence: number;
};

/** Everything the admin invoice page shows about card payments. Never a URL. */
export async function invoicePayments(
  invoiceId: string,
  totalPence: number,
): Promise<InvoicePayments> {
  const db = getDb();
  if (!db) return { payments: [], attempts: [], collectedPence: 0, outstandingPence: totalPence };

  const [paymentRows, attemptRows] = await Promise.all([
    db
      .select({
        id: payments.id,
        amountPence: payments.amountPence,
        refundedPence: payments.refundedPence,
        disputeState: payments.disputeState,
        disputedPence: payments.disputedPence,
        appliesToInvoice: payments.appliesToInvoice,
        duplicateReason: payments.duplicateReason,
        mode: payments.mode,
        paymentIntentId: payments.paymentIntentId,
        receivedAt: payments.receivedAt,
      })
      .from(payments)
      .where(eq(payments.invoiceId, invoiceId))
      .orderBy(desc(payments.receivedAt)),
    db
      .select({
        id: paymentAttempts.id,
        status: paymentAttempts.status,
        amountPence: paymentAttempts.amountPence,
        lastError: paymentAttempts.lastError,
        createdAt: paymentAttempts.createdAt,
      })
      .from(paymentAttempts)
      .where(eq(paymentAttempts.invoiceId, invoiceId))
      .orderBy(desc(paymentAttempts.createdAt))
      .limit(10),
  ]);

  return {
    payments: paymentRows,
    attempts: attemptRows,
    collectedPence: collectedPence(paymentRows),
    outstandingPence: outstandingPence(totalPence, paymentRows),
  };
}
