/**
 * What a payment does to an invoice, as arithmetic. Pure.
 *
 * **The invoice document is never edited by a payment.** Its number, payer,
 * lines, totals and PDF are what was issued. What a payment changes is the
 * invoice's *settlement*: whether enough money has been collected, and by whom
 * it was recorded. That is worked out here from the payment rows, so a refund
 * or a lost dispute reopens the invoice by reducing what counts as collected —
 * not by rewriting anything that was issued.
 *
 * Money is integer pence, as everywhere else.
 */

export const PAYMENT_CURRENCY = "gbp";

export type PaymentRowFacts = {
  amountPence: number;
  refundedPence: number;
  disputeState: string | null;
  disputedPence: number;
  appliesToInvoice: boolean;
};

/**
 * What one payment still counts for.
 *
 * Refunded money is not collected. A **lost** dispute is money taken back, so
 * it is not collected either; an open one is still counted (the money has not
 * moved yet) but the invoice carries a hold and an attention row, and a won
 * one counts in full. A payment that did not apply to this invoice (it arrived
 * after the invoice was settled or voided) never counts here at all.
 */
export function countedPence(payment: PaymentRowFacts): number {
  if (!payment.appliesToInvoice) return 0;
  const lost = payment.disputeState === "lost" ? payment.disputedPence : 0;
  return Math.max(0, payment.amountPence - payment.refundedPence - lost);
}

export function collectedPence(payments: readonly PaymentRowFacts[]): number {
  return payments.reduce((sum, payment) => sum + countedPence(payment), 0);
}

/** What is still owed, never below zero. */
export function outstandingPence(
  totalPence: number,
  payments: readonly PaymentRowFacts[],
): number {
  return Math.max(0, totalPence - collectedPence(payments));
}

/** Whether payments alone have settled the invoice. */
export function isSettledBy(
  totalPence: number,
  payments: readonly PaymentRowFacts[],
): boolean {
  return totalPence > 0 && collectedPence(payments) >= totalPence;
}

export type CheckoutRefusal =
  | "paid"
  | "void"
  | "not_issued"
  | "nothing_outstanding"
  | "disputed"
  /**
   * A refund or a lost dispute suspended collection pending an administrator's
   * decision. Money *collected* and money the business has *decided* remains
   * payable are different things: a refund may be an agreed reduction or a
   * cancellation, so it never becomes a demand for the refunded amount by
   * itself.
   */
  | "under_review"
  /**
   * A monthly agency invoice. Card collection is not supported for it: there is no receipt and no follow-up, so no
   * payment is ever started, whether or not online payment is switched on.
   */
  | "monthly";

/**
 * Whether a payment may be started, and if not, why.
 *
 * Decided from the invoice **as it is now**, every time one is started. A link
 * in an old email is a request to pay *this invoice*, not a promise that it is
 * still payable.
 */
export function checkoutRefusal(input: {
  status: string;
  totalPence: number;
  payments: readonly PaymentRowFacts[];
  /** An active refund/dispute review hold on the invoice (see `holds.ts`). */
  underReview?: boolean;
  /** True for a monthly invoice (it has a billing period). */
  monthly: boolean;
}): CheckoutRefusal | null {
  if (input.status === "paid") return "paid";
  if (input.status === "void") return "void";
  if (input.status !== "issued" && input.status !== "sent") return "not_issued";
  if (input.monthly) return "monthly";
  if (input.underReview) return "under_review";
  if (input.payments.some((p) => p.disputeState === "open")) return "disputed";
  if (outstandingPence(input.totalPence, input.payments) <= 0) {
    return "nothing_outstanding";
  }
  return null;
}

/** The provider's dispute status, folded to the three states we keep. */
export function disputeStateFor(status: unknown): "open" | "won" | "lost" | null {
  switch (status) {
    case "won":
      return "won";
    case "lost":
      return "lost";
    case "warning_needs_response":
    case "warning_under_review":
    case "needs_response":
    case "under_review":
      return "open";
    // `warning_closed` means an early warning closed with no dispute raised.
    case "warning_closed":
      return "won";
    default:
      return null;
  }
}

/**
 * Events can arrive in any order. A final dispute outcome is never replaced by
 * a later-arriving "still open".
 */
export function mergeDisputeState(
  current: string | null,
  incoming: "open" | "won" | "lost",
): "open" | "won" | "lost" {
  if (current === "won" || current === "lost") {
    return incoming === "open" ? current : incoming;
  }
  return incoming;
}
