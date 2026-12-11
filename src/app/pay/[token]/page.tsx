import { notFound } from "next/navigation";

import { payableSummary } from "@/lib/payments/checkout";
import { paymentsConfig, readPaymentToken } from "@/lib/payments/config";
import { formatPence } from "@/lib/invoices/model";
import { PayButton } from "./PayButton";

export const dynamic = "force-dynamic";

const REFUSALS: Record<string, string> = {
  paid: "This invoice has been paid. Thank you.",
  void: "This invoice is no longer payable.",
  not_issued: "This invoice is not payable.",
  nothing_outstanding: "Nothing is outstanding on this invoice. Thank you.",
  disputed: "This invoice is being reviewed, so it cannot be paid online. Please contact us.",
  under_review: "This invoice is being reviewed, so it cannot be paid online right now. Please contact us.",
  monthly: "This invoice cannot be paid online. Please pay using the details printed on it.",
};

/**
 * Paying one invoice, with no account.
 *
 * Shows the invoice number and the amount owed — nothing about the payer, the
 * property or anyone else. An invalid token and a token for an invoice that
 * does not exist are the same 404, so the page is no use for finding out which
 * invoices exist. Nothing is written by looking at it.
 */
export default async function PayPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const config = paymentsConfig();
  const invoiceId = config.ready ? readPaymentToken(token, config.linkSecret) : null;
  if (!invoiceId) notFound();

  const summary = await payableSummary(invoiceId);
  if (!summary.found) notFound();

  return (
    <main className="mx-auto max-w-lg px-4 py-8">
      <h1 className="text-2xl font-extrabold text-navy-900">Invoice {summary.number}</h1>

      <div className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
        <dl className="grid gap-3">
          <div>
            <dt className="text-xs font-bold uppercase tracking-wide text-navy-600">Amount to pay</dt>
            <dd className="mt-0.5 text-3xl font-extrabold text-navy-900">
              {formatPence(summary.outstandingPence)}
            </dd>
          </div>
        </dl>

        {summary.refusal ? (
          <p role="status" className="mt-4 text-sm font-semibold text-navy-900">
            {REFUSALS[summary.refusal] ?? "This invoice cannot be paid online."}
          </p>
        ) : (
          <>
            <PayButton token={token} label={`Pay ${formatPence(summary.outstandingPence)} by card`} />
            <p className="mt-3 text-xs leading-relaxed text-navy-600">
              You will be taken to a secure payment page run by our payment
              provider. We never see or store your card details. Apple Pay and
              Google Pay appear there if your device supports them.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
