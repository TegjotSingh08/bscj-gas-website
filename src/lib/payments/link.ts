import "server-only";

import { eq } from "drizzle-orm";

import { isCollectionSuspended } from "@/lib/billing/holds";
import { resolveAppOrigin } from "@/lib/config/origin";
import { getDb } from "@/lib/db/client";
import { invoices } from "@/lib/db/schema";
import { paymentsConfig, paymentUrl } from "./config";

/**
 * The payment link for an invoice, or null if there should not be one.
 *
 * Null when online payment is not configured (the invoice is then paid the way
 * it always was), when the invoice is not payable, or when this deployment has
 * no origin to link to. Callers decide payability from the invoice's own
 * status; this only builds the URL.
 */
export function paymentLinkFor(invoice: { id: string; status: string }): string | null {
  if (invoice.status !== "issued" && invoice.status !== "sent") return null;
  const config = paymentsConfig();
  if (!config.ready) return null;
  const origin = resolveAppOrigin();
  if (!origin.ok) return null;
  return paymentUrl(origin.origin, invoice.id, config.linkSecret);
}

/**
 * The link to put in a message **now**: null if the invoice is not payable, if
 * collection is suspended for review, or if it is a monthly invoice, which has
 * no card payment path. A refund must never leave an invoice email or reminder
 * carrying a working "pay" button for the amount just refunded.
 */
export async function paymentLinkIfCollectable(invoice: {
  id: string;
  status: string;
}): Promise<string | null> {
  const link = paymentLinkFor(invoice);
  const db = getDb();
  if (!link || !db) return null;
  const [row] = await db.select({ periodStart: invoices.periodStart }).from(invoices).where(eq(invoices.id, invoice.id)).limit(1);
  if (!row || row.periodStart !== null) return null;
  return (await isCollectionSuspended(invoice.id)) ? null : link;
}
