"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { clientKey, pruneRateLimits, rateLimit, rateLimits } from "@/lib/booking/rate-limit";
import { paymentsConfig, readPaymentToken } from "@/lib/payments/config";
import { startCheckout } from "@/lib/payments/checkout";

export type PayState = { error?: string };

/**
 * Pressing **Pay by card**.
 *
 * The only input is the token from the address. It is verified here, the
 * invoice is read here, and the amount, currency and eligibility are decided
 * here — nothing the browser sends can change what is charged, because nothing
 * the browser sends is read except the token.
 */
export async function startPaymentAction(
  _previous: PayState,
  form: FormData,
): Promise<PayState> {
  const config = paymentsConfig();
  if (!config.ready) return { error: "Online payment is not available just now." };

  const invoiceId = readPaymentToken(String(form.get("token") ?? ""), config.linkSecret);
  if (!invoiceId) return { error: "This payment link is not valid." };

  pruneRateLimits();
  const requestHeaders = await headers();
  const limited = await rateLimit(
    `pay:${clientKey(new Request("http://x", { headers: requestHeaders }))}`,
    rateLimits.paymentStart.limit,
    rateLimits.paymentStart.windowSeconds,
  );
  if (!limited.ok) return { error: "Too many attempts. Please wait a few minutes and try again." };

  const result = await startCheckout(invoiceId);

  switch (result.status) {
    case "redirect":
      // Leaves the application for the provider's hosted page.
      redirect(result.url);
    case "busy":
      return { error: "Your payment is being set up. Please try again in a few seconds." };
    case "refused":
      return {
        error:
          result.reason === "paid"
            ? "This invoice has already been paid."
            : result.reason === "void"
              ? "This invoice can no longer be paid."
              : "This invoice cannot be paid online right now.",
      };
    case "not_found":
      return { error: "This payment link is not valid." };
    default:
      return { error: "Online payment is not available just now. You can pay as described on the invoice." };
  }
}
