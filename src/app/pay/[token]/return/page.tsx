import { notFound } from "next/navigation";

import { payableSummary } from "@/lib/payments/checkout";
import { paymentsConfig, readPaymentToken } from "@/lib/payments/config";

export const dynamic = "force-dynamic";

/**
 * Where the payment page sends the customer back.
 *
 * **Looking at this page proves nothing and changes nothing.** Anybody can type
 * the address, and the provider's redirect says the customer left its page, not
 * that money moved. It reads the invoice's state as the database now holds it —
 * which only a verified provider event, or a person, can have changed — and
 * says what is true: either that the invoice is paid, or that confirmation is
 * pending.
 */
export default async function PayReturnPage({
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

  const paid = summary.refusal === "paid" || summary.refusal === "nothing_outstanding";

  return (
    <main className="mx-auto max-w-lg px-4 py-8">
      <h1 className="text-2xl font-extrabold text-navy-900">Invoice {summary.number}</h1>
      <div role="status" className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5 text-sm leading-relaxed text-navy-800">
        {paid ? (
          <p className="font-semibold text-navy-900">Payment received. Thank you — a receipt is on its way by email.</p>
        ) : (
          <>
            <p className="font-semibold text-navy-900">We are confirming your payment.</p>
            <p className="mt-2">
              This page does not confirm it. We send a receipt by email once the payment provider has
              confirmed it, which is usually within a minute. If you did not complete the payment, you
              can go back and try again from your invoice email.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
