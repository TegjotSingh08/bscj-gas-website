import "server-only";

import { and, asc, eq, inArray, lt, sql } from "drizzle-orm";

import { recordAudit } from "@/lib/audit/record";
import {
  ATTENTION_CODES,
  invoiceAttentionKey,
  jobAttentionKey,
  openAttention,
  resolveAttention,
} from "@/lib/billing/attention";
import { placeHold, releaseHold } from "@/lib/billing/holds";
import { cancelOpenAttempts } from "./checkout";
import { bookingConfig } from "@/lib/booking/config";
import { isoDateInZone } from "@/lib/booking/time";
import { getDb } from "@/lib/db/client";
import {
  activities,
  customers,
  invoices,
  outboundEmails,
  paymentAttempts,
  payments,
  providerEvents,
} from "@/lib/db/schema";
import { invoiceReceiptRow } from "@/lib/notifications/kinds";
import { paymentsConfig, type PaymentsConfig } from "./config";
import { disputeStateFor, mergeDisputeState, PAYMENT_CURRENCY } from "./model";
import { verifyStripeSignature } from "./stripe-signature";
import {
  retrieveCheckoutSession,
  type CheckoutSessionObject,
} from "./stripe-client";

/**
 * Verified payment handling.
 *
 * **The only way an invoice becomes paid by the provider is through this file,
 * from a signature-verified event** (or from the sweep re-reading a session
 * from the provider's own API with our secret key). A customer arriving back
 * on the success page proves nothing and writes nothing.
 *
 * The order is the whole design:
 *
 * 1. **Verify** the signature against the raw body. A bad one stops here.
 * 2. **Store** the event, deduplicated by its id. If the write fails the
 *    provider is told to retry; once it has succeeded the event is durable.
 * 3. **Acknowledge** — always, after the store. What happens next can fail
 *    without the provider being told to deliver again, because the event is
 *    already ours and the sweep will process it.
 * 4. **Process** under a lock on the invoice row, so a payment, a manual
 *    payment recorded at the same moment, a void and a refund are serialised
 *    and each sees what the other left.
 *
 * Events are not ordered and may repeat. Everything below is therefore
 * idempotent by construction (unique payment intent, monotonic refund total,
 * final dispute outcomes that cannot be un-decided), not by hoping.
 */

type Db = NonNullable<ReturnType<typeof getDb>>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** After this many failed attempts an event is surfaced to an administrator. */
export const EVENT_MAX_ATTEMPTS = 5;

export type StripeEvent = {
  id: string;
  type: string;
  livemode: boolean;
  created: number;
  data: { object: Record<string, unknown> };
};

function asEvent(value: unknown): StripeEvent | null {
  if (typeof value !== "object" || value === null) return null;
  const e = value as Record<string, unknown>;
  const data = e.data as { object?: unknown } | undefined;
  if (
    typeof e.id !== "string" ||
    typeof e.type !== "string" ||
    typeof e.livemode !== "boolean" ||
    typeof e.created !== "number" ||
    typeof data !== "object" ||
    data === null ||
    typeof data.object !== "object" ||
    data.object === null
  ) {
    return null;
  }
  return {
    id: e.id,
    type: e.type,
    livemode: e.livemode,
    created: e.created,
    data: { object: data.object as Record<string, unknown> },
  };
}

// ---------------------------------------------------------------------------
// Receiving
// ---------------------------------------------------------------------------

export type ReceiveResult =
  | { status: 200; body: { received: true; duplicate?: boolean; rejected?: string } }
  | { status: 400; body: { error: "invalid" } }
  | { status: 503; body: { error: "unavailable" } }
  | { status: 500; body: { error: "store_failed" } };

export async function receiveStripeEvent(input: {
  rawBody: string;
  signature: string | null;
  nowSeconds?: number;
}): Promise<ReceiveResult> {
  const config = paymentsConfig();
  if (!config.ready) return { status: 503, body: { error: "unavailable" } };

  const check = verifyStripeSignature({
    payload: input.rawBody,
    header: input.signature,
    secret: config.webhookSecret,
    nowSeconds: input.nowSeconds,
  });
  if (!check.ok) return { status: 400, body: { error: "invalid" } };

  let parsed: unknown;
  try {
    parsed = JSON.parse(input.rawBody);
  } catch {
    return { status: 400, body: { error: "invalid" } };
  }
  const event = asEvent(parsed);
  if (!event) return { status: 400, body: { error: "invalid" } };

  const db = getDb();
  if (!db) return { status: 503, body: { error: "unavailable" } };

  /*
    Mode is checked **after** the signature and before anything acts on the
    event. A live-mode event reaching a test-mode deployment (or the reverse)
    is recorded for the audit trail and refused; retrying it cannot help.
  */
  const wrongMode = event.livemode !== (config.mode !== "test");
  const objectId =
    typeof event.data.object.id === "string" ? event.data.object.id : null;

  let rowId: string | null = null;
  let duplicate = false;
  try {
    const inserted = await db
      .insert(providerEvents)
      .values({
        provider: "stripe",
        eventId: event.id,
        type: event.type,
        livemode: event.livemode,
        objectId,
        payload: event as unknown as Record<string, unknown>,
        state: wrongMode ? "rejected" : "received",
        lastError: wrongMode ? "wrong_mode" : null,
      })
      .onConflictDoNothing()
      .returning({ id: providerEvents.id });
    if (inserted.length > 0) {
      rowId = inserted[0].id;
    } else {
      duplicate = true;
      const [existing] = await db
        .select({ id: providerEvents.id, state: providerEvents.state })
        .from(providerEvents)
        .where(
          and(eq(providerEvents.provider, "stripe"), eq(providerEvents.eventId, event.id)),
        )
        .limit(1);
      // A repeat of an event whose first processing did not finish is another
      // chance to finish it; a repeat of a finished one is only acknowledged.
      if (existing && (existing.state === "received" || existing.state === "failed")) {
        rowId = existing.id;
      }
    }
  } catch {
    return { status: 500, body: { error: "store_failed" } };
  }

  if (wrongMode) {
    return { status: 200, body: { received: true, rejected: "wrong_mode" } };
  }

  if (rowId) {
    try {
      await processStoredEvent(rowId);
    } catch {
      // Stored; the sweep will retry. The provider is not asked to.
    }
  }

  return { status: 200, body: { received: true, ...(duplicate ? { duplicate: true } : {}) } };
}

// ---------------------------------------------------------------------------
// Processing
// ---------------------------------------------------------------------------

export type ProcessOutcome =
  | "processed"
  | "ignored"
  | "already_processed"
  | "failed";

/** Processes one stored event. Safe to call any number of times. */
export async function processStoredEvent(rowId: string): Promise<ProcessOutcome> {
  const db = getDb();
  if (!db) return "failed";

  const [row] = await db
    .select()
    .from(providerEvents)
    .where(eq(providerEvents.id, rowId))
    .limit(1);
  if (!row) return "failed";
  if (row.state === "processed" || row.state === "ignored" || row.state === "rejected") {
    return "already_processed";
  }

  const event = asEvent(row.payload);
  if (!event) {
    await db
      .update(providerEvents)
      .set({ state: "failed", attempts: row.attempts + 1, lastError: "unreadable_payload" })
      .where(eq(providerEvents.id, rowId));
    return "failed";
  }

  const config = paymentsConfig();
  try {
    const handled = await handleEvent(db, config, event);
    await db
      .update(providerEvents)
      .set({
        state: handled === "ignored" ? "ignored" : "processed",
        attempts: row.attempts + 1,
        lastError: null,
        processedAt: new Date(),
      })
      .where(eq(providerEvents.id, rowId));
    return handled === "ignored" ? "ignored" : "processed";
  } catch (error) {
    const category = error instanceof Error ? error.message.slice(0, 80) : "error";
    await db
      .update(providerEvents)
      .set({ state: "failed", attempts: row.attempts + 1, lastError: category })
      .where(eq(providerEvents.id, rowId))
      .catch(() => undefined);
    if (row.attempts + 1 >= EVENT_MAX_ATTEMPTS) {
      await openAttention({
        code: ATTENTION_CODES.eventFailed,
        detail: `A payment event (${event.type}) would not process after ${EVENT_MAX_ATTEMPTS} attempts. Nothing has been marked paid from it.`,
        dedupeKey: `event:${event.id}`,
        error: category,
      });
    }
    return "failed";
  }
}

async function handleEvent(
  db: Db,
  config: PaymentsConfig,
  event: StripeEvent,
): Promise<"handled" | "ignored"> {
  const object = event.data.object;

  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      await applyCheckoutPaid(db, {
        session: object as unknown as CheckoutSessionObject,
        occurredAt: new Date(event.created * 1000),
        sourceEventId: event.id,
      });
      return "handled";

    case "checkout.session.expired": {
      const id = typeof object.id === "string" ? object.id : null;
      if (id) {
        await db
          .update(paymentAttempts)
          .set({ status: "expired", updatedAt: new Date() })
          .where(and(eq(paymentAttempts.checkoutSessionId, id), eq(paymentAttempts.status, "open")));
      }
      return "handled";
    }

    case "checkout.session.async_payment_failed": {
      const id = typeof object.id === "string" ? object.id : null;
      if (id) {
        await db
          .update(paymentAttempts)
          .set({ lastError: "async_payment_failed", updatedAt: new Date() })
          .where(eq(paymentAttempts.checkoutSessionId, id));
      }
      return "handled";
    }

    case "payment_intent.payment_failed": {
      const id = typeof object.id === "string" ? object.id : null;
      const lastError = object.last_payment_error as { code?: unknown } | null | undefined;
      const code =
        typeof lastError?.code === "string" ? lastError.code.slice(0, 40) : "payment_failed";
      const attemptId = readMetadata(object, "attempt_id");
      if (id || attemptId) {
        await db
          .update(paymentAttempts)
          .set({ lastError: `payment_failed:${code}`, updatedAt: new Date() })
          .where(
            attemptId && UUID.test(attemptId)
              ? eq(paymentAttempts.id, attemptId)
              : eq(paymentAttempts.paymentIntentId, id as string),
          );
      }
      return "handled";
    }

    case "charge.refunded":
      return (await applyRefund(db, object)) ? "handled" : "ignored";

    case "charge.dispute.created":
    case "charge.dispute.updated":
    case "charge.dispute.closed":
      return (await applyDispute(db, object)) ? "handled" : "ignored";

    default:
      // Everything else the endpoint may have been subscribed to is stored and
      // left alone. Unknown is not an error.
      void config;
      return "ignored";
  }
}

function readMetadata(object: Record<string, unknown>, key: string): string | null {
  const metadata = object.metadata as Record<string, unknown> | null | undefined;
  const value = metadata?.[key];
  return typeof value === "string" ? value : null;
}

// ---------------------------------------------------------------------------
// A confirmed payment
// ---------------------------------------------------------------------------

/**
 * The collected amount for an invoice, as SQL, for use inside a statement that
 * must decide on it atomically. Mirrors `collectedPence` in `model.ts`.
 */
const COLLECTED_FOR = (invoiceIdParam: unknown) => sql`coalesce((
  select sum(greatest(0, "payment"."amount_pence" - "payment"."refunded_pence"
    - case when "payment"."dispute_state" = 'lost' then "payment"."disputed_pence" else 0 end))
  from "payment"
  where "payment"."invoice_id" = ${invoiceIdParam} and "payment"."applies_to_invoice"
), 0)`;

async function applyCheckoutPaid(
  db: Db,
  input: {
    session: CheckoutSessionObject;
    occurredAt: Date;
    sourceEventId: string;
  },
): Promise<void> {
  const { session } = input;

  // Not money yet: a delayed method completes the session before it pays. The
  // `async_payment_succeeded` event (or the sweep) is what confirms it.
  if (session.payment_status !== "paid") return;

  if (session.livemode !== false) {
    await openAttention({
      code: ATTENTION_CODES.unmatchedPayment,
      detail: "A live-mode payment event reached a test-mode configuration and was not applied.",
      dedupeKey: `payment:${session.id}:livemode`,
    });
    return;
  }

  const attemptId = session.metadata?.attempt_id;
  let [attempt] = await db
    .select()
    .from(paymentAttempts)
    .where(eq(paymentAttempts.checkoutSessionId, session.id))
    .limit(1);
  if (!attempt && attemptId && UUID.test(attemptId)) {
    [attempt] = await db
      .select()
      .from(paymentAttempts)
      .where(eq(paymentAttempts.id, attemptId))
      .limit(1);
    if (attempt && !attempt.checkoutSessionId) {
      // The provider call succeeded and the write that recorded it did not.
      await db
        .update(paymentAttempts)
        .set({ checkoutSessionId: session.id, updatedAt: new Date() })
        .where(and(eq(paymentAttempts.id, attempt.id), sql`${paymentAttempts.checkoutSessionId} is null`))
        .catch(() => undefined);
    }
  }

  const referenced = session.client_reference_id;
  const invoiceId = attempt?.invoiceId ?? null;

  /*
    The association is checked three ways and all must agree: the attempt we
    created, the reference we put on the session, and the metadata we put on it.
    A session that names an invoice we cannot tie to an attempt of ours is not
    applied to anything.
  */
  if (
    !attempt ||
    !invoiceId ||
    referenced !== invoiceId ||
    session.metadata?.invoice_id !== invoiceId ||
    attempt.mode !== "test"
  ) {
    const knownInvoice =
      referenced && UUID.test(referenced)
        ? (await db.select({ id: invoices.id, jobId: invoices.primaryJobId }).from(invoices).where(eq(invoices.id, referenced)).limit(1))[0]
        : undefined;
    await openAttention({
      jobId: knownInvoice?.jobId ?? null,
      invoiceId: knownInvoice?.id ?? null,
      code: ATTENTION_CODES.unmatchedPayment,
      detail:
        "A confirmed payment could not be tied to one of our payment attempts and was not applied to any invoice. Check the payment in the provider's dashboard.",
      dedupeKey: `payment:${session.id}:unmatched`,
    });
    return;
  }

  const paymentIntent =
    typeof session.payment_intent === "string" && session.payment_intent !== ""
      ? session.payment_intent
      : `session:${session.id}`;

  const amountMatches =
    session.amount_total === attempt.amountPence &&
    (session.currency ?? "").toLowerCase() === PAYMENT_CURRENCY;
  const paidOn = isoDateInZone(input.occurredAt, bookingConfig.timeZone);
  const note = `Card payment via Stripe (test mode). Reference ${paymentIntent}.`;

  const applies = amountMatches
    ? sql`(
        select ("invoice"."status" in ('issued', 'sent')
                and ${session.amount_total ?? 0} <= "invoice"."total_pence" - ${COLLECTED_FOR(invoiceId)})
        from "invoice" where "invoice"."id" = ${invoiceId}
      )`
    : sql`false`;

  await db.batch([
    // Serialise with a manual payment, a void and a refund of this invoice.
    db.select({ id: invoices.id }).from(invoices).where(eq(invoices.id, invoiceId)).for("update"),
    db
      .insert(payments)
      .values({
        invoiceId,
        attemptId: attempt.id,
        provider: "stripe",
        mode: "test",
        paymentIntentId: paymentIntent,
        amountPence: session.amount_total ?? 0,
        currency: (session.currency ?? PAYMENT_CURRENCY).toLowerCase(),
        appliesToInvoice: applies as unknown as boolean,
        duplicateReason: amountMatches ? null : "amount_mismatch",
        receivedAt: input.occurredAt,
        sourceEventId: input.sourceEventId,
      })
      .onConflictDoNothing(),
    // Settles the invoice only if this payment (now counted) covers it, and
    // only from issued/sent: never over a manual payment, never over a void.
    db
      .update(invoices)
      .set({
        status: "paid",
        paidVia: "stripe",
        paidOn,
        paidAt: new Date(),
        paidNote: note,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(invoices.id, invoiceId),
          inArray(invoices.status, ["issued", "sent"]),
          sql`${invoices.totalPence} > 0 and ${invoices.totalPence} <= ${COLLECTED_FOR(invoiceId)}`,
        ),
      ),
    db
      .update(paymentAttempts)
      .set({ status: "completed", paymentIntentId: paymentIntent, updatedAt: new Date() })
      .where(and(eq(paymentAttempts.id, attempt.id), sql`${paymentAttempts.status} <> 'completed'`)),
  ] as unknown as Parameters<typeof db.batch>[0]);

  await afterPaymentRecorded(db, paymentIntent);
}

/**
 * The follow-through that is not part of the money transaction: the receipt,
 * the timeline entry and the flag for money that did not apply. Idempotent, and
 * also run by the sweep, so a crash between the write above and this leaves
 * nothing undone for long.
 */
export async function afterPaymentRecorded(db: Db, paymentIntent: string): Promise<void> {
  const [row] = await db
    .select({
      id: payments.id,
      invoiceId: payments.invoiceId,
      applies: payments.appliesToInvoice,
      reason: payments.duplicateReason,
      amount: payments.amountPence,
      status: invoices.status,
      paidVia: invoices.paidVia,
      number: invoices.number,
      jobId: invoices.primaryJobId,
      periodStart: invoices.periodStart,
      payerId: invoices.billingCustomerId,
      agentOrganisationId: invoices.agentOrganisationId,
      payerEmail: customers.email,
    })
    .from(payments)
    .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
    .leftJoin(customers, eq(customers.id, invoices.billingCustomerId))
    .where(and(eq(payments.provider, "stripe"), eq(payments.paymentIntentId, paymentIntent)))
    .limit(1);
  if (!row) return;

  if (!row.applies) {
    const reason =
      row.reason ??
      (row.status === "void"
        ? "invoice_void"
        : row.status === "paid"
          ? "invoice_already_paid"
          : "exceeds_outstanding");
    if (!row.reason) {
      await db.update(payments).set({ duplicateReason: reason }).where(eq(payments.id, row.id)).catch(() => undefined);
    }
    await openAttention({
      jobId: row.jobId,
      invoiceId: row.invoiceId,
      code: ATTENTION_CODES.duplicatePayment,
      detail: `A card payment of £${(row.amount / 100).toFixed(2)} arrived that did not settle invoice ${row.number ?? ""} (${reason.replace(/_/g, " ")}). Nothing was refunded or charged automatically — review it in the provider's dashboard and refund there if it is owed back.`,
      dedupeKey: invoiceAttentionKey(row.invoiceId, ATTENTION_CODES.duplicatePayment, paymentIntent),
    });
    return;
  }

  if (row.periodStart) {
    // No payment can be started for a monthly invoice. If money arrives for one anyway, a person is told.
    await openAttention({
      jobId: null,
      invoiceId: row.invoiceId,
      code: ATTENTION_CODES.notReady,
      detail: `A card payment of £${(row.amount / 100).toFixed(2)} was recorded against monthly invoice ${row.number ?? ""}, which has no card payment path. No receipt was sent. Check it in the provider's dashboard.`,
      dedupeKey: invoiceAttentionKey(row.invoiceId, "monthly_card_payment", paymentIntent),
    });
    return;
  }

  if (row.status === "paid" && row.paidVia === "stripe" && row.jobId) {
    let first = false;
    if (row.payerEmail) {
      try {
        const inserted = await db
          .insert(outboundEmails)
          .values(invoiceReceiptRow({ jobId: row.jobId, paymentId: row.id, address: row.payerEmail }))
          .onConflictDoNothing()
          .returning({ id: outboundEmails.id });
        first = inserted.length > 0;
      } catch {
        first = false;
      }
    } else {
      await openAttention({
        jobId: row.jobId,
        invoiceId: row.invoiceId,
        code: ATTENTION_CODES.notReady,
        detail: `Invoice ${row.number ?? ""} was paid by card but the payer has no email address, so no receipt was sent.`,
        dedupeKey: invoiceAttentionKey(row.invoiceId, "receipt_no_address"),
      });
    }

    const [seen] = await db
      .select({ id: activities.id })
      .from(activities)
      .where(
        and(
          eq(activities.jobId, row.jobId),
          eq(activities.kind, "invoice.paid_by_card"),
          sql`${activities.detail}->>'paymentId' = ${row.id}`,
        ),
      )
      .limit(1);
    if (!seen) {
      await db
        .insert(activities)
        .values({
          jobId: row.jobId,
          agentOrganisationId: row.agentOrganisationId,
          kind: "invoice.paid_by_card",
          actor: "system",
          detail: { number: row.number, paymentId: row.id, mode: "test" },
        })
        .catch(() => undefined);
    }
    if (first) {
      await recordAudit({
        actorDescription: "payment provider (verified event)",
        kind: "invoice.paid_by_card",
        subjectType: "invoice",
        subjectId: row.invoiceId,
        detail: { number: row.number, paymentId: row.id, mode: "test" },
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Refunds and disputes
// ---------------------------------------------------------------------------

async function paymentForCharge(db: Db, object: Record<string, unknown>) {
  const paymentIntent =
    typeof object.payment_intent === "string" ? object.payment_intent : null;
  if (!paymentIntent) return null;
  const [row] = await db
    .select()
    .from(payments)
    .where(and(eq(payments.provider, "stripe"), eq(payments.paymentIntentId, paymentIntent)))
    .limit(1);
  return row ?? null;
}

/**
 * Brings an invoice's status in line with what the payment rows now say, under
 * the lock. **Only ever for an invoice the provider settled** — one an
 * administrator marked paid from a bank statement is never reopened by a card
 * refund.
 */
export async function resettleInvoice(db: Db, invoiceId: string): Promise<void> {
  await db.batch([
    db.select({ id: invoices.id }).from(invoices).where(eq(invoices.id, invoiceId)).for("update"),
    // Underpaid again (refund, lost dispute): back to the state before payment.
    db
      .update(invoices)
      .set({
        status: sql`case when ${invoices.sentAt} is not null then 'sent'::invoice_status else 'issued'::invoice_status end`,
        paidVia: null,
        paidOn: null,
        paidAt: null,
        paidNote: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(invoices.id, invoiceId),
          eq(invoices.status, "paid"),
          eq(invoices.paidVia, "stripe"),
          sql`${invoices.totalPence} > ${COLLECTED_FOR(invoiceId)}`,
        ),
      ),
    // Covered again (a dispute won after one was counted lost).
    db
      .update(invoices)
      .set({
        status: "paid",
        paidVia: "stripe",
        paidOn: isoDateInZone(new Date(), bookingConfig.timeZone),
        paidAt: new Date(),
        paidNote: "Card payment via Stripe (test mode).",
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(invoices.id, invoiceId),
          inArray(invoices.status, ["issued", "sent"]),
          sql`${invoices.totalPence} > 0 and ${invoices.totalPence} <= ${COLLECTED_FOR(invoiceId)}`,
          sql`exists (select 1 from "payment" where "payment"."invoice_id" = ${invoiceId} and "payment"."applies_to_invoice")`,
        ),
      ),
  ] as unknown as Parameters<typeof db.batch>[0]);
}

/**
 * Suspends collection of an invoice pending a person's decision.
 *
 * **Money collected and money still owed are different facts.** A refund may be
 * an agreed reduction or a cancellation; a lost dispute may be a customer who
 * will not be pursued. Neither is, by itself, a decision that the refunded
 * amount is *payable again*. So the invoice's settlement is recomputed honestly
 * (it is no longer shown as paid) but collection stops: no pay link in any
 * message, no new Checkout, no reminder (queued or future), and any open hosted
 * page is closed. An administrator then resumes collection, or voids and
 * re-raises the invoice — the existing, immutable-document way to change what is
 * owed. Nothing here issues a credit note, edits a total, or refunds anyone.
 */
async function suspendCollection(
  db: Db,
  input: { invoiceId: string; jobId: string | null; number: string | null; source: "refund" | "dispute"; reason: string },
): Promise<void> {
  await placeHold({
    subjectType: "invoice",
    subjectId: input.invoiceId,
    source: input.source,
    reason: input.reason,
    by: null,
  });
  await cancelOpenAttempts(input.invoiceId);
  void db;
  void input.jobId;
}

async function applyRefund(db: Db, charge: Record<string, unknown>): Promise<boolean> {
  const payment = await paymentForCharge(db, charge);
  if (!payment) return false;

  const refunded = typeof charge.amount_refunded === "number" ? charge.amount_refunded : 0;
  const chargeId = typeof charge.id === "string" ? charge.id : null;
  const incoming = Math.min(Math.max(0, refunded), payment.amountPence);

  // Cumulative from the provider, and monotonic: an older event delivered late
  // can never lower what a newer one raised.
  const updated = await db
    .update(payments)
    .set({
      refundedPence: sql`greatest(${payments.refundedPence}, ${incoming})`,
      chargeId: payment.chargeId ?? chargeId,
      updatedAt: new Date(),
    })
    .where(eq(payments.id, payment.id))
    .returning({ refundedPence: payments.refundedPence });
  const after = updated[0]?.refundedPence ?? payment.refundedPence;
  /*
    Only a refund that *increased* what was refunded opens a review. A repeated
    or out-of-order event changes nothing — in particular it cannot reopen a
    review an administrator has already resolved.
  */
  const increased = after > payment.refundedPence;

  await resettleInvoice(db, payment.invoiceId);

  const [invoice] = await db
    .select({ number: invoices.number, jobId: invoices.primaryJobId, status: invoices.status })
    .from(invoices)
    .where(eq(invoices.id, payment.invoiceId))
    .limit(1);

  /*
    A payment that never applied to the invoice (a duplicate, surplus money) is
    being returned, which is the right outcome and owes nothing: it neither
    suspends collection nor raises a review.
  */
  if (increased && payment.appliesToInvoice) {
    await suspendCollection(db, {
      invoiceId: payment.invoiceId,
      jobId: invoice?.jobId ?? null,
      number: invoice?.number ?? null,
      source: "refund",
      reason: "A card payment for this invoice was refunded. Collection is suspended until you decide what, if anything, is still owed.",
    });
    await openAttention({
      jobId: invoice?.jobId ?? null,
      invoiceId: payment.invoiceId,
      code: ATTENTION_CODES.refund,
      detail: `£${(after / 100).toFixed(2)} of the card payment for invoice ${invoice?.number ?? ""} has been refunded in the provider's dashboard. Collection is suspended — no pay link, no reminders — until you resume it. An invoice with payment history cannot be voided, so any other correction is handled outside this system. The issued invoice is unchanged and nothing has been demanded.`,
      dedupeKey: invoiceAttentionKey(payment.invoiceId, ATTENTION_CODES.refund),
    });
    if (invoice?.jobId) {
      await db
        .insert(activities)
        .values({
          jobId: invoice.jobId,
          kind: "invoice.refund_recorded",
          actor: "system",
          detail: { number: invoice.number, refundedPence: after },
        })
        .catch(() => undefined);
    }
  }
  return true;
}

async function applyDispute(db: Db, dispute: Record<string, unknown>): Promise<boolean> {
  const incoming = disputeStateFor(dispute.status);
  if (!incoming) return false;

  const payment = await paymentForCharge(db, dispute);
  if (!payment) return false;

  const previous = payment.disputeState;
  const next = mergeDisputeState(previous, incoming);
  const amount = typeof dispute.amount === "number" ? dispute.amount : payment.amountPence;

  await db
    .update(payments)
    .set({
      disputeState: next,
      disputedPence: Math.min(Math.max(0, amount), payment.amountPence),
      updatedAt: new Date(),
    })
    .where(eq(payments.id, payment.id));

  await resettleInvoice(db, payment.invoiceId);

  const [invoice] = await db
    .select({ number: invoices.number, jobId: invoices.primaryJobId })
    .from(invoices)
    .where(eq(invoices.id, payment.invoiceId))
    .limit(1);

  // Surplus money that never applied to the invoice cannot make it uncollectable.
  if (!payment.appliesToInvoice) return true;

  const key = invoiceAttentionKey(payment.invoiceId, ATTENTION_CODES.dispute);
  if (next === "open") {
    if (previous !== "open") {
      await suspendCollection(db, {
        invoiceId: payment.invoiceId,
        jobId: invoice?.jobId ?? null,
        number: invoice?.number ?? null,
        source: "dispute",
        reason: "A card payment for this invoice is being disputed.",
      });
    }
    await openAttention({
      jobId: invoice?.jobId ?? null,
      invoiceId: payment.invoiceId,
      code: ATTENTION_CODES.dispute,
      detail: `The customer has disputed the card payment for invoice ${invoice?.number ?? ""}. Collection and reminders are suspended. Respond in the provider's dashboard.`,
      dedupeKey: key,
    });
  } else if (next === "won") {
    await releaseHold({
      subjectType: "invoice",
      subjectId: payment.invoiceId,
      source: "dispute",
      by: null,
    });
    await resolveAttention(key);
  } else if (previous !== "lost") {
    /*
      Lost: the money has been taken back. Whether the customer is pursued is a
      decision for a person, so collection stays suspended — **even if the "open"
      event never arrived** (events can come in any order), which is why the hold
      is placed on the transition to lost rather than assumed from an earlier one.
    */
    await suspendCollection(db, {
      invoiceId: payment.invoiceId,
      jobId: invoice?.jobId ?? null,
      number: invoice?.number ?? null,
      source: "dispute",
      reason: "A dispute over a card payment for this invoice was lost; the payment has been taken back.",
    });
    await openAttention({
      jobId: invoice?.jobId ?? null,
      invoiceId: payment.invoiceId,
      code: ATTENTION_CODES.dispute,
      detail: `The dispute over invoice ${invoice?.number ?? ""} was lost and the payment has been taken back. Collection stays suspended — no pay link, no reminders — until you decide: resume collection or leave it suspended. An invoice with payment history cannot be voided, so any other correction is handled outside this system.`,
      dedupeKey: key,
    });
  }
  void jobAttentionKey;
  return true;
}

// ---------------------------------------------------------------------------
// Recovery
// ---------------------------------------------------------------------------

export type PaymentRecoveryReport = {
  eventsRetried: number;
  attemptsPolled: number;
  paymentsRecovered: number;
  attemptsExpired: number;
};

/**
 * What the sweep does for payments. Bounded, idempotent, and the only thing
 * standing between "the provider succeeded" and "our write failed".
 *
 * 1. **Stored events that never finished** are processed again.
 * 2. **Attempts that should have heard from the provider by now** are checked
 *    against the provider's own API. A paid session whose webhook never
 *    arrived (or arrived and was lost) is applied exactly as the event would
 *    have been; its deduplication key is the payment intent, so the real event
 *    arriving later is a no-op.
 * 3. **Payments' follow-through** (receipt, flag) is re-run.
 */
export async function recoverPayments(limit = 25): Promise<PaymentRecoveryReport> {
  const report: PaymentRecoveryReport = {
    eventsRetried: 0,
    attemptsPolled: 0,
    paymentsRecovered: 0,
    attemptsExpired: 0,
  };
  const db = getDb();
  if (!db) return report;
  const config = paymentsConfig();

  const pending = await db
    .select({ id: providerEvents.id })
    .from(providerEvents)
    .where(
      and(
        inArray(providerEvents.state, ["received", "failed"]),
        lt(providerEvents.attempts, EVENT_MAX_ATTEMPTS),
        lt(providerEvents.receivedAt, new Date(Date.now() - 60_000)),
      ),
    )
    .orderBy(asc(providerEvents.receivedAt))
    .limit(limit);
  for (const row of pending) {
    report.eventsRetried += 1;
    await processStoredEvent(row.id);
  }

  if (config.ready) {
    const stale = await db
      .select()
      .from(paymentAttempts)
      .where(
        and(
          eq(paymentAttempts.status, "open"),
          lt(paymentAttempts.createdAt, new Date(Date.now() - 10 * 60_000)),
        ),
      )
      .orderBy(asc(paymentAttempts.createdAt))
      .limit(limit);

    for (const attempt of stale) {
      if (!attempt.checkoutSessionId) continue;
      report.attemptsPolled += 1;
      try {
        const session = await retrieveCheckoutSession(config.secretKey, attempt.checkoutSessionId);
        if (session.status === "complete" && session.payment_status === "paid") {
          await applyCheckoutPaid(db, {
            session,
            occurredAt: new Date(),
            sourceEventId: `poll:${session.id}`,
          });
          report.paymentsRecovered += 1;
        } else if (session.status === "expired") {
          await db
            .update(paymentAttempts)
            .set({ status: "expired", updatedAt: new Date() })
            .where(and(eq(paymentAttempts.id, attempt.id), eq(paymentAttempts.status, "open")));
          report.attemptsExpired += 1;
        }
      } catch {
        // Next pass.
      }
    }
  }

  // Follow-through for anything recorded recently.
  const recent = await db
    .select({ pi: payments.paymentIntentId })
    .from(payments)
    .where(sql`${payments.createdAt} > now() - interval '3 days'`)
    .limit(limit);
  for (const row of recent) await afterPaymentRecorded(db, row.pi);

  return report;
}
