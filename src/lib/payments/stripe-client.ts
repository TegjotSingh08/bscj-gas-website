import "server-only";

/**
 * The only module that talks to Stripe.
 *
 * Plain `fetch` against the documented REST API rather than an SDK: three
 * calls are needed, the signing check is written out separately, and a
 * dependency that reaches the network is a dependency the next review has to
 * read. Everything the rest of the application knows about Stripe passes
 * through the types below, which is also what makes a provider double a
 * ten-line replacement in tests (`mock.module` on this file).
 *
 * **Secrets stay here.** The key is passed in by the caller from
 * `paymentsConfig` and never logged; errors carry a status and Stripe's error
 * *code*, never its message or the request, either of which can echo input.
 */

import { cardOnlyProblems } from "./method-config";

const API = "https://api.stripe.com/v1";
const TIMEOUT_MS = 15_000;

export class StripeApiError extends Error {
  readonly status: number | null;
  readonly code: string | null;
  /** True when the outcome is unknown (timeout, dropped connection). */
  readonly ambiguous: boolean;

  constructor(status: number | null, code: string | null, ambiguous: boolean) {
    super(`stripe_${status ?? "network"}_${code ?? "error"}`);
    this.name = "StripeApiError";
    this.status = status;
    this.code = code;
    this.ambiguous = ambiguous;
  }
}

export type CheckoutSessionObject = {
  id: string;
  url: string | null;
  status: "open" | "complete" | "expired" | null;
  payment_status: "paid" | "unpaid" | "no_payment_required" | null;
  amount_total: number | null;
  currency: string | null;
  client_reference_id: string | null;
  payment_intent: string | null;
  expires_at: number | null;
  livemode: boolean;
  metadata: Record<string, string> | null;
};

/** Flattens nested params into Stripe's bracketed form encoding. */
export function encodeForm(params: Record<string, unknown>): string {
  const pairs: [string, string][] = [];
  const walk = (prefix: string, value: unknown) => {
    if (value === undefined || value === null) return;
    if (Array.isArray(value)) {
      value.forEach((item, index) => walk(`${prefix}[${index}]`, item));
    } else if (typeof value === "object") {
      for (const [key, inner] of Object.entries(value)) walk(`${prefix}[${key}]`, inner);
    } else {
      pairs.push([prefix, String(value)]);
    }
  };
  for (const [key, value] of Object.entries(params)) walk(key, value);
  return pairs
    .map(([k, v]) => `${encodeURIComponent(k).replace(/%5B/g, "[").replace(/%5D/g, "]")}=${encodeURIComponent(v)}`)
    .join("&");
}

async function call<T>(
  secretKey: string,
  method: "GET" | "POST",
  path: string,
  body?: Record<string, unknown>,
  idempotencyKey?: string,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${secretKey}`,
        ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      body: body ? encodeForm(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new StripeApiError(null, null, true);
  }

  if (!response.ok) {
    let code: string | null = null;
    try {
      const json = (await response.json()) as { error?: { code?: string; type?: string } };
      code = json.error?.code ?? json.error?.type ?? null;
    } catch {
      code = null;
    }
    // A 5xx may or may not have created the object; the idempotency key makes
    // retrying it safe, so it is reported as ambiguous.
    throw new StripeApiError(response.status, code, response.status >= 500);
  }
  return (await response.json()) as T;
}

export type CreateCheckoutInput = {
  secretKey: string;
  idempotencyKey: string;
  invoiceId: string;
  invoiceNumber: string;
  attemptId: string;
  amountPence: number;
  currency: string;
  successUrl: string;
  cancelUrl: string;
  /** Unix seconds; Stripe allows 30 minutes to 24 hours from creation. */
  expiresAt: number;
  /** The card-only configuration (`pmc_…`) this session is limited to. */
  paymentMethodConfiguration: string;
};

/** The request body for one invoice's Checkout Session. Exported so it can be tested. */
export function checkoutSessionParams(input: CreateCheckoutInput): Record<string, unknown> {
  const metadata = {
    invoice_id: input.invoiceId,
    invoice_number: input.invoiceNumber,
    attempt_id: input.attemptId,
  };
  return {
    mode: "payment",
    client_reference_id: input.invoiceId,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: input.currency,
          unit_amount: input.amountPence,
          product_data: { name: `Invoice ${input.invoiceNumber}` },
        },
      },
    ],
    payment_method_configuration: input.paymentMethodConfiguration,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    expires_at: input.expiresAt,
    metadata,
    payment_intent_data: { metadata },
  };
}

/**
 * A hosted Checkout Session for one invoice's outstanding amount, limited to a
 * card-only payment-method configuration.
 *
 * **Fails closed.** Before the session is created the configuration is read from
 * Stripe and checked (`cardOnlyProblems`); if it offers anything but cards and card
 * wallets, or cannot be read, no session is created. The verdict is cached for a
 * minute per configuration so a payer's click is not two round trips every time.
 *
 * Wallets (Apple Pay, Google Pay) need nothing here: they are card payments and
 * Stripe offers them on the hosted page when the Dashboard enables them and the
 * device supports them.
 *
 * No `customer_email` and no `receipt_email`: BSCJ sends the receipt (one owner
 * for it), and nothing about the payer is sent to Stripe that Stripe does not
 * collect itself. The identifiers in metadata are our own opaque ids and the
 * invoice number.
 */
export async function createCheckoutSession(
  input: CreateCheckoutInput,
): Promise<CheckoutSessionObject> {
  await assertCardOnly(input.secretKey, input.paymentMethodConfiguration);
  return call<CheckoutSessionObject>(
    input.secretKey,
    "POST",
    "/checkout/sessions",
    checkoutSessionParams(input),
    input.idempotencyKey,
  );
}

export class MethodConfigurationError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`payment_method_configuration_not_card_only`);
    this.name = "MethodConfigurationError";
    this.problems = problems;
  }
}

const VERDICT_TTL_MS = 60_000;
const verdicts = new Map<string, { at: number; problems: string[] }>();

/** Test hook: forget cached verdicts. */
export function resetMethodConfigurationCache(): void {
  verdicts.clear();
}

async function assertCardOnly(secretKey: string, configurationId: string): Promise<void> {
  const cached = verdicts.get(configurationId);
  let problems: string[];
  if (cached && Date.now() - cached.at < VERDICT_TTL_MS) {
    problems = cached.problems;
  } else {
    const config = await call<unknown>(
      secretKey,
      "GET",
      `/payment_method_configurations/${encodeURIComponent(configurationId)}`,
    );
    problems = cardOnlyProblems(config);
    verdicts.set(configurationId, { at: Date.now(), problems });
  }
  if (problems.length > 0) throw new MethodConfigurationError(problems);
}

export function retrieveCheckoutSession(
  secretKey: string,
  sessionId: string,
): Promise<CheckoutSessionObject> {
  return call<CheckoutSessionObject>(
    secretKey,
    "GET",
    `/checkout/sessions/${encodeURIComponent(sessionId)}`,
  );
}

export function expireCheckoutSession(
  secretKey: string,
  sessionId: string,
): Promise<CheckoutSessionObject> {
  return call<CheckoutSessionObject>(
    secretKey,
    "POST",
    `/checkout/sessions/${encodeURIComponent(sessionId)}/expire`,
    {},
  );
}
