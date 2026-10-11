import { escapeHtml } from "./escape";
import type { RenderedEmail } from "./booking-confirmation";
import { business } from "@/lib/business";
import { formatLongDate } from "@/lib/booking/time";
import { shell } from "./invoice-issue";

/**
 * The two messages a card payment adds: a receipt, and a reminder.
 *
 * **BSCJ sends the receipt; the payment provider's own receipt emails are off.**
 * One owner, so a customer is never sent two. The receipt states only what a
 * verified event confirmed — an amount, an invoice number, a date — and makes no
 * claim about when the money reaches a bank.
 *
 * A reminder says what is true on the day it is sent (it is re-checked against
 * the invoice at send time) and never threatens, estimates a fee or invents a
 * consequence: nothing of that kind has been decided.
 */

export type ReceiptFacts = {
  number: string;
  totalFormatted: string;
  paidOn: string;
  reference: string;
  timeZone: string;
};

export function renderReceiptEmail(facts: ReceiptFacts): RenderedEmail {
  const subject = `Payment received — invoice ${facts.number}`;
  const paragraphs = [
    `Thank you. We have received your card payment for invoice <strong>${escapeHtml(facts.number)}</strong>.`,
    "This is your receipt. There is nothing more to pay.",
  ];
  const rows: [string, string][] = [
    ["Invoice number", facts.number],
    ["Amount paid", facts.totalFormatted],
    ["Date", formatLongDate(facts.paidOn, facts.timeZone)],
    ["Our reference", facts.reference],
  ];
  const footer = [
    `Questions: ${escapeHtml(business.phone)} · ${escapeHtml(business.emailGeneral)}`,
  ];
  const preheader = `Payment received for invoice ${facts.number}`;
  const { html, text } = shell(preheader, paragraphs, rows, footer);
  return { subject, preheader, html, text };
}

export type ReminderFacts = {
  number: string;
  outstandingFormatted: string;
  dueDate: string;
  /** True when the due date has passed. */
  overdue: boolean;
  payLink: string | null;
  reference: string;
  timeZone: string;
};

export function renderReminderEmail(facts: ReminderFacts): RenderedEmail {
  const when = formatLongDate(facts.dueDate, facts.timeZone);
  const subject = facts.overdue
    ? `Reminder: invoice ${facts.number} is unpaid`
    : `Reminder: invoice ${facts.number} is due soon`;
  const paragraphs = [
    facts.overdue
      ? `Our records show invoice <strong>${escapeHtml(facts.number)}</strong> was due on ${escapeHtml(when)} and has not been paid.`
      : `Invoice <strong>${escapeHtml(facts.number)}</strong> is due on ${escapeHtml(when)}.`,
    "If you have already paid, thank you — please ignore this message.",
  ];
  if (facts.payLink) {
    paragraphs.push(
      `<a href="${escapeHtml(facts.payLink)}" style="display:inline-block;background:#f08a0c;color:#0b1b30;font-weight:800;text-decoration:none;padding:12px 20px;border-radius:10px;">Pay invoice</a>`,
    );
  }
  const rows: [string, string][] = [
    ["Invoice number", facts.number],
    ["Due", when],
    ["Outstanding", facts.outstandingFormatted],
    ["Our reference", facts.reference],
  ];
  const footer = [
    facts.payLink
      ? `Pay by card online: ${escapeHtml(facts.payLink)}. You can also pay as described on the invoice.`
      : "How to pay is printed on the invoice.",
    `Questions: ${escapeHtml(business.phone)} · ${escapeHtml(business.emailGeneral)}`,
  ];
  const preheader = `Invoice ${facts.number}: ${facts.outstandingFormatted} outstanding`;
  const { html, text } = shell(preheader, paragraphs, rows, footer);
  return { subject, preheader, html, text };
}
