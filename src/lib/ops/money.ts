/**
 * The owner's money figures, as arithmetic. Pure.
 *
 * Five different things are easy to call "income" and only one of them is
 * money. They are kept apart here, by name:
 *
 * - **Booked**: the agreed price of jobs with an appointment that are not finished. Nothing is owed yet.
 * - **Completed**: the agreed price of jobs finished in the month. Work done, not money in.
 * - **Issued**: invoices issued in the month and not since voided. Asked for, not paid.
 * - **Outstanding**: what issued and sent invoices still have to collect.
 * - **Received**: payments somebody recorded, dated by the day the money arrived.
 *
 * Received follows the rules the application already applies to an invoice:
 * refunds and lost disputes come off (`countedPence`), a payment that did not
 * apply to its invoice is left out, and a voided invoice counts nowhere. A
 * test-mode card payment is not money, so it is never received; it is counted
 * separately so the difference can be explained.
 *
 * Months are the business's own calendar months (Europe/London).
 */

import { countedPence, type PaymentRowFacts } from "../payments/model";

/** The owner's stated goal: £10,000 received in a calendar month. A target, never a forecast. */
export const MONTHLY_RECEIVED_TARGET_PENCE = 1_000_000;

export type MoneyInvoice = {
  id: string;
  status: "draft" | "issued" | "sent" | "paid" | "void";
  totalPence: number;
  /** The London day it was issued. Null for a draft. */
  issuedOn: string | null;
  dueDate: string | null;
  /** The day the money arrived, as the administrator stated it. */
  paidOn: string | null;
  paidVia: string | null;
};

export type MoneyPayment = PaymentRowFacts & {
  invoiceId: string;
  mode: string;
  /** The London day the provider says the customer paid. */
  receivedOn: string;
};

export type MoneySummary = {
  month: string;
  issued: { count: number; pence: number };
  outstanding: { count: number; pence: number };
  overdue: { count: number; pence: number };
  received: { count: number; pence: number };
  /** Received in the last six months, oldest first, this month last. */
  receivedByMonth: { month: string; pence: number }[];
  /** Facts the figures above leave out, so the page can say so. */
  leftOut: {
    paidWithoutDate: number;
    testModePayments: number;
    unappliedPayments: number;
  };
};

export const monthOf = (isoDate: string): string => isoDate.slice(0, 7);

/** The six months ending with `month`, as `YYYY-MM`. */
export function lastMonths(month: string, count = 6): string[] {
  const [year, m] = month.split("-").map(Number);
  return Array.from({ length: count }, (_, i) =>
    new Date(Date.UTC(year!, m! - 1 - (count - 1 - i), 1)).toISOString().slice(0, 7),
  );
}

export function summariseMoney(
  invoices: readonly MoneyInvoice[],
  payments: readonly MoneyPayment[],
  today: string,
): MoneySummary {
  const month = monthOf(today);
  const live = payments.filter((p) => p.mode === "live");
  const collectedFor = new Map<string, number>();
  for (const p of live) {
    collectedFor.set(p.invoiceId, (collectedFor.get(p.invoiceId) ?? 0) + countedPence(p));
  }

  const issued = { count: 0, pence: 0 };
  const outstanding = { count: 0, pence: 0 };
  const overdue = { count: 0, pence: 0 };
  let paidWithoutDate = 0;
  const voided = new Set<string>();
  /** Every receipt that counts: the day it arrived and how much. */
  const receipts: { on: string; pence: number }[] = [];

  for (const invoice of invoices) {
    if (invoice.status === "void") {
      voided.add(invoice.id);
      continue;
    }
    if (invoice.status === "draft") continue;

    if (invoice.issuedOn && monthOf(invoice.issuedOn) === month) {
      issued.count += 1;
      issued.pence += invoice.totalPence;
    }

    const byCard = collectedFor.get(invoice.id) ?? 0;
    if (invoice.status === "paid") {
      // Marked paid by hand: whatever a card had not already collected arrived on the stated day.
      if (invoice.paidVia !== "stripe") {
        const byHand = Math.max(0, invoice.totalPence - byCard);
        if (!invoice.paidOn) paidWithoutDate += 1;
        else if (byHand > 0) receipts.push({ on: invoice.paidOn, pence: byHand });
      }
      continue;
    }

    const owed = Math.max(0, invoice.totalPence - byCard);
    if (owed > 0) {
      outstanding.count += 1;
      outstanding.pence += owed;
      // Due today is not late: there are hours left in it.
      if (invoice.dueDate && invoice.dueDate < today) {
        overdue.count += 1;
        overdue.pence += owed;
      }
    }
  }

  for (const p of live) {
    if (voided.has(p.invoiceId)) continue;
    const pence = countedPence(p);
    if (pence > 0) receipts.push({ on: p.receivedOn, pence });
  }

  const inMonth = (m: string) => receipts.filter((r) => monthOf(r.on) === m);
  const total = (list: { pence: number }[]) => list.reduce((sum, r) => sum + r.pence, 0);
  const now = inMonth(month);

  return {
    month,
    issued,
    outstanding,
    overdue,
    received: { count: now.length, pence: total(now) },
    receivedByMonth: lastMonths(month).map((m) => ({ month: m, pence: total(inMonth(m)) })),
    leftOut: {
      paidWithoutDate,
      testModePayments: payments.length - live.length,
      unappliedPayments: live.filter((p) => !p.appliesToInvoice).length,
    },
  };
}
