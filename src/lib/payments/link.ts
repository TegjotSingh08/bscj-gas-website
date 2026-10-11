import "server-only";

import { resolveAppOrigin } from "@/lib/config/origin";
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
