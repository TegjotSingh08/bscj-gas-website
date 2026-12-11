import "server-only";

import { and, eq, gte, inArray, isNotNull, isNull } from "drizzle-orm";

import { bookingConfig } from "@/lib/booking/config";
import { isoDateInZone } from "@/lib/booking/time";
import { getDb } from "@/lib/db/client";
import { customers, invoices, outboundEmails } from "@/lib/db/schema";
import { dueDateFrom } from "@/lib/invoices/model";
import { invoiceReminderRow } from "@/lib/notifications/kinds";
import { loadPaymentsFor } from "@/lib/payments/checkout";
import { outstandingPence } from "@/lib/payments/model";
import { getBillingAutomation } from "@/lib/settings/store";
import { activeHoldsFor } from "./holds";
import { categoryOf } from "./settings";

/**
 * Scheduling overdue reminders through the existing outbox.
 *
 * **Nothing is scheduled by default.** A category with no configured offsets
 * queues nothing, and "reminders since" stops enabling the feature from
 * chasing invoices issued before it was switched on. The offsets are days
 * relative to each invoice's own due date (so they follow the terms it was
 * issued with); BSCJ chooses them, the code supplies none.
 *
 * This only *queues*. The worker re-checks everything at send time (see
 * `deliverInvoiceReminder`), so a payment, a void, a hold or a dispute in the
 * gap stands the reminder down.
 *
 * If the scheduler was down and several offsets have passed, **one** reminder
 * is queued — the latest — rather than a burst of the missed ones.
 */
export type ReminderReport = { considered: number; queued: number };

export async function scheduleInvoiceReminders(
  limit = 100,
  now: Date = new Date(),
): Promise<ReminderReport> {
  const report: ReminderReport = { considered: 0, queued: 0 };
  const db = getDb();
  if (!db) return report;

  const automation = await getBillingAutomation();
  const today = isoDateInZone(now, bookingConfig.timeZone);

  for (const category of ["direct", "agency"] as const) {
    const settings = automation[category];
    if (settings.reminderOffsetsDays.length === 0 || !settings.remindersSince) continue;

    const rows = await db
      .select({
        id: invoices.id,
        dueDate: invoices.dueDate,
        totalPence: invoices.totalPence,
        jobId: invoices.primaryJobId,
        agentOrganisationId: invoices.agentOrganisationId,
        billingCustomerId: invoices.billingCustomerId,
        email: customers.email,
      })
      .from(invoices)
      .innerJoin(customers, eq(customers.id, invoices.billingCustomerId))
      .where(
        and(
          inArray(invoices.status, ["issued", "sent"]),
          isNotNull(invoices.dueDate),
          isNotNull(invoices.primaryJobId),
          // Monthly invoices are never chased by the app.
          isNull(invoices.periodStart),
          gte(invoices.issuedAt, new Date(settings.remindersSince)),
        ),
      )
      .limit(limit);

    for (const invoice of rows) {
      if (categoryOf(invoice) !== category || !invoice.dueDate || !invoice.jobId) continue;
      report.considered += 1;
      if (!invoice.email) continue;

      // The latest configured reminder whose day has arrived.
      let sequence = 0;
      settings.reminderOffsetsDays.forEach((offset, index) => {
        const day = dueDateFrom(invoice.dueDate as string, offset);
        if (day && today >= day) sequence = index + 1;
      });
      if (sequence === 0) continue;

      const holds = await activeHoldsFor({
        invoiceId: invoice.id,
        jobId: invoice.jobId,
        organisationId: invoice.agentOrganisationId,
        customerId: invoice.billingCustomerId,
      });
      if (holds.length > 0) continue;

      const payments = await loadPaymentsFor(db, invoice.id);
      if (outstandingPence(invoice.totalPence, payments) <= 0) continue;
      if (payments.some((p) => p.disputeState === "open")) continue;

      const inserted = await db
        .insert(outboundEmails)
        .values(
          invoiceReminderRow({
            jobId: invoice.jobId,
            invoiceId: invoice.id,
            sequence,
            address: invoice.email,
          }),
        )
        .onConflictDoNothing()
        .returning({ id: outboundEmails.id });
      report.queued += inserted.length;
    }
  }
  return report;
}
