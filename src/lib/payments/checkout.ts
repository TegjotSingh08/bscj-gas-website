import "server-only";

import { and, desc, eq, inArray, lt } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { invoices, paymentAttempts, payments } from "@/lib/db/schema";
import { resolveAppOrigin } from "@/lib/config/origin";
import { isCollectionSuspended } from "@/lib/billing/holds";
import {
  checkoutRefusal,
  outstandingPence,
  PAYMENT_CURRENCY,
  type CheckoutRefusal,
  type PaymentRowFacts,
} from "./model";
import { paymentsConfig, paymentToken, type PaymentsConfig } from "./config";
import {
  createCheckoutSession,
  expireCheckoutSession,
  MethodConfigurationError,
  StripeApiError,
} from "./stripe-client";

/**
 * Starting a payment for an issued invoice.
 *
 * **Everything that matters is decided here, from the database, now.** The
 * browser supplies a token naming an invoice and nothing else: no amount, no
 * currency, no status. The amount is the invoice's outstanding amount — total
 * less what verified payments have already collected — and the currency is
 * fixed.
 *
 * **One live attempt per invoice**, enforced by a partial unique index rather
 * than by reading first. Two simultaneous clicks insert two rows; one wins and
 * the other finds the winner's, and is sent to the same hosted page. The
 * provider call carries the attempt's id as its idempotency key, so a retry of
 * an attempt whose outcome was unknown (a timeout) returns the *same* session
 * instead of creating a second.
 *
 * **Nothing here marks anything paid.** Starting a payment, redirecting to the
 * hosted page and coming back from it prove nothing. See `events.ts`.
 */

/** How long a hosted page stays open. Stripe allows 30 minutes to 24 hours. */
export const CHECKOUT_LIFETIME_SECONDS = 60 * 60;
/** A `creating` row younger than this is probably still being created. */
const CREATING_GRACE_MS = 20_000;

export type StartResult =
  | { status: "redirect"; url: string }
  | { status: "refused"; reason: CheckoutRefusal }
  | { status: "busy" }
  | { status: "unavailable"; reason: string }
  | { status: "not_found" };

type Db = NonNullable<ReturnType<typeof getDb>>;

export async function loadPaymentsFor(db: Db, invoiceId: string): Promise<PaymentRowFacts[]> {
  return db
    .select({
      amountPence: payments.amountPence,
      refundedPence: payments.refundedPence,
      disputeState: payments.disputeState,
      disputedPence: payments.disputedPence,
      appliesToInvoice: payments.appliesToInvoice,
    })
    .from(payments)
    .where(eq(payments.invoiceId, invoiceId));
}

/** The facts the public pay page may show: nothing about the payer. */
export type PayableSummary =
  | { found: false }
  | {
      found: true;
      number: string;
      totalPence: number;
      outstandingPence: number;
      refusal: CheckoutRefusal | null;
    };

export async function payableSummary(invoiceId: string): Promise<PayableSummary> {
  const db = getDb();
  if (!db) return { found: false };
  const [invoice] = await db
    .select({ number: invoices.number, status: invoices.status, totalPence: invoices.totalPence, periodStart: invoices.periodStart })
    .from(invoices)
    .where(eq(invoices.id, invoiceId))
    .limit(1);
  if (!invoice || !invoice.number || invoice.status === "draft") return { found: false };

  const rows = await loadPaymentsFor(db, invoiceId);
  return {
    found: true,
    number: invoice.number,
    totalPence: invoice.totalPence,
    outstandingPence: outstandingPence(invoice.totalPence, rows),
    refusal: checkoutRefusal({
      status: invoice.status,
      totalPence: invoice.totalPence,
      payments: rows,
      underReview: await isCollectionSuspended(invoiceId),
      monthly: invoice.periodStart !== null,
    }),
  };
}

function readyConfig(): Extract<PaymentsConfig, { ready: true }> | null {
  const config = paymentsConfig();
  return config.ready ? config : null;
}

export async function startCheckout(invoiceId: string): Promise<StartResult> {
  const config = readyConfig();
  if (!config) {
    return { status: "unavailable", reason: "Online payment is not available just now." };
  }

  const db = getDb();
  if (!db) return { status: "unavailable", reason: "The database is not available." };

  const [invoice] = await db
    .select({
      id: invoices.id,
      number: invoices.number,
      status: invoices.status,
      totalPence: invoices.totalPence,
      periodStart: invoices.periodStart,
    })
    .from(invoices)
    .where(eq(invoices.id, invoiceId))
    .limit(1);
  if (!invoice || !invoice.number) return { status: "not_found" };

  const rows = await loadPaymentsFor(db, invoice.id);
  const refusal = checkoutRefusal({
    status: invoice.status,
    totalPence: invoice.totalPence,
    payments: rows,
    underReview: await isCollectionSuspended(invoice.id),
    monthly: invoice.periodStart !== null,
  });
  if (refusal) return { status: "refused", reason: refusal };

  const amount = outstandingPence(invoice.totalPence, rows);
  const now = new Date();

  const origin = resolveAppOrigin();
  if (!origin.ok) {
    return { status: "unavailable", reason: "This deployment has no application origin." };
  }

  // Up to two passes: the second happens only if a live attempt had to be retired.
  for (let pass = 0; pass < 2; pass += 1) {
    const [live] = await db
      .select()
      .from(paymentAttempts)
      .where(
        and(
          eq(paymentAttempts.invoiceId, invoice.id),
          inArray(paymentAttempts.status, ["creating", "open"]),
        ),
      )
      .orderBy(desc(paymentAttempts.createdAt))
      .limit(1);

    let attemptId: string;

    if (live) {
      if (
        live.status === "open" &&
        live.checkoutUrl &&
        live.amountPence === amount &&
        live.expiresAt !== null &&
        live.expiresAt.getTime() > now.getTime() + 60_000
      ) {
        // The same hosted page. A second click is not a second attempt.
        return { status: "redirect", url: live.checkoutUrl };
      }

      if (live.status === "creating") {
        if (now.getTime() - live.createdAt.getTime() < CREATING_GRACE_MS) {
          return { status: "busy" };
        }
        if (live.amountPence === amount) {
          // Resume. Same idempotency key, so the provider hands back the session
          // the earlier, uncertain call may have created.
          attemptId = live.id;
          return await finishAttempt(db, config, origin.origin, invoice, live.id, amount, now);
        }
      }

      // Stale, expired, or for an amount that is no longer what is owed.
      await retireAttempt(db, config, live, "superseded");
      continue;
    }

    attemptId = crypto.randomUUID();
    try {
      await db.insert(paymentAttempts).values({
        id: attemptId,
        invoiceId: invoice.id,
        provider: "stripe",
        mode: config.mode,
        status: "creating",
        amountPence: amount,
        currency: PAYMENT_CURRENCY,
      });
    } catch {
      // Lost the race to another click. Look again; the winner's row is there.
      continue;
    }

    return await finishAttempt(db, config, origin.origin, invoice, attemptId, amount, now);
  }

  return { status: "busy" };
}

async function finishAttempt(
  db: Db,
  config: Extract<PaymentsConfig, { ready: true }>,
  origin: string,
  invoice: { id: string; number: string | null },
  attemptId: string,
  amount: number,
  now: Date,
): Promise<StartResult> {
  const token = paymentToken(invoice.id, config.linkSecret);
  const expiresAtSeconds = Math.floor(now.getTime() / 1000) + CHECKOUT_LIFETIME_SECONDS;

  try {
    const session = await createCheckoutSession({
      secretKey: config.secretKey,
      idempotencyKey: `bscj-attempt-${attemptId}`,
      invoiceId: invoice.id,
      invoiceNumber: invoice.number ?? "",
      attemptId,
      amountPence: amount,
      currency: PAYMENT_CURRENCY,
      successUrl: `${origin.replace(/\/$/, "")}/pay/${token}/return`,
      cancelUrl: `${origin.replace(/\/$/, "")}/pay/${token}`,
      expiresAt: expiresAtSeconds,
      paymentMethodConfiguration: config.paymentMethodConfiguration,
    });

    if (!session.url || session.livemode) {
      // A live-mode session from a test configuration is refused outright.
      await db
        .update(paymentAttempts)
        .set({ status: "failed", lastError: session.livemode ? "unexpected_live_session" : "no_url", updatedAt: new Date() })
        .where(eq(paymentAttempts.id, attemptId));
      return { status: "unavailable", reason: "Online payment is not available just now." };
    }

    await db
      .update(paymentAttempts)
      .set({
        status: "open",
        checkoutSessionId: session.id,
        paymentIntentId: session.payment_intent,
        checkoutUrl: session.url,
        expiresAt: new Date((session.expires_at ?? expiresAtSeconds) * 1000),
        lastError: null,
        updatedAt: new Date(),
      })
      .where(and(eq(paymentAttempts.id, attemptId), eq(paymentAttempts.status, "creating")));

    return { status: "redirect", url: session.url };
  } catch (error) {
    const misconfigured = error instanceof MethodConfigurationError;
    const ambiguous = misconfigured ? false : error instanceof StripeApiError ? error.ambiguous : true;
    const category = misconfigured
      ? "method_configuration_not_card_only"
      : error instanceof StripeApiError
        ? error.message
        : "provider_error";
    if (ambiguous) {
      // Left as `creating`: the next click resumes it with the same key.
      await db
        .update(paymentAttempts)
        .set({ lastError: category, updatedAt: new Date() })
        .where(eq(paymentAttempts.id, attemptId))
        .catch(() => undefined);
    } else {
      await db
        .update(paymentAttempts)
        .set({ status: "failed", lastError: category, updatedAt: new Date() })
        .where(eq(paymentAttempts.id, attemptId))
        .catch(() => undefined);
    }
    return { status: "unavailable", reason: "Online payment is not available just now." };
  }
}

type AttemptRow = typeof paymentAttempts.$inferSelect;

/**
 * Takes an attempt out of the live slot, and tells the provider where it can.
 *
 * Marking it `cancelled`/`expired` frees the slot for a fresh attempt. It does
 * **not** make a later payment against it impossible — a customer with the page
 * already open may still pay — so a payment arriving for a retired attempt is
 * still recorded, and flagged if it no longer applies (see `events.ts`).
 */
async function retireAttempt(
  db: Db,
  config: Extract<PaymentsConfig, { ready: true }>,
  attempt: AttemptRow,
  why: "superseded" | "invoice_settled",
): Promise<void> {
  let note: string | null = null;
  if (attempt.checkoutSessionId) {
    try {
      await expireCheckoutSession(config.secretKey, attempt.checkoutSessionId);
    } catch (error) {
      note = error instanceof StripeApiError ? `expire_${error.message}` : "expire_failed";
    }
  }
  await db
    .update(paymentAttempts)
    .set({
      status: why === "superseded" && attempt.expiresAt && attempt.expiresAt.getTime() < Date.now() ? "expired" : "cancelled",
      lastError: note ?? attempt.lastError,
      updatedAt: new Date(),
    })
    .where(and(eq(paymentAttempts.id, attempt.id), inArray(paymentAttempts.status, ["creating", "open"])));
}

/**
 * Closes any hosted page still open for an invoice that has just been settled
 * or withdrawn by other means (a manual payment, a void).
 *
 * Best effort, and never able to fail the act that called it: the manual
 * payment or the void has already happened. If the provider cannot be reached
 * the page may stay payable until it expires, and a payment through it is then
 * recorded and flagged — nobody is charged automatically and nobody is
 * refunded automatically.
 */
export async function cancelOpenAttempts(invoiceId: string): Promise<void> {
  const db = getDb();
  if (!db) return;
  try {
    const config = readyConfig();
    const live = await db
      .select()
      .from(paymentAttempts)
      .where(
        and(
          eq(paymentAttempts.invoiceId, invoiceId),
          inArray(paymentAttempts.status, ["creating", "open"]),
        ),
      );
    for (const attempt of live) {
      if (config) {
        await retireAttempt(db, config, attempt, "invoice_settled");
      } else {
        await db
          .update(paymentAttempts)
          .set({ status: "cancelled", updatedAt: new Date() })
          .where(eq(paymentAttempts.id, attempt.id));
      }
    }
  } catch {
    // See above.
  }
}

/** Attempts the provider can no longer be waiting on, for the sweep. */
export async function expireStaleAttempts(): Promise<number> {
  const db = getDb();
  if (!db) return 0;
  const result = await db
    .update(paymentAttempts)
    .set({ status: "expired", updatedAt: new Date() })
    .where(
      and(
        eq(paymentAttempts.status, "open"),
        lt(paymentAttempts.expiresAt, new Date(Date.now() - 5 * 60_000)),
      ),
    )
    .returning({ id: paymentAttempts.id });
  return result.length;
}
