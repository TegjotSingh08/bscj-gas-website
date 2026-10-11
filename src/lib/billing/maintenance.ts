import "server-only";

import { recoverPayments, type PaymentRecoveryReport } from "@/lib/payments/events";
import { expireStaleAttempts } from "@/lib/payments/checkout";
import { runBillingSweep, type BillingSweepReport } from "./automation";
import { scheduleInvoiceReminders, type ReminderReport } from "./reminders";

/**
 * The scheduled billing work, in the order that makes it safe.
 *
 * 1. **Payments first**: process stored events, ask the provider about attempts
 *    that should have resolved, expire the ones that did not. Money that has
 *    arrived must be applied before anyone is chased for it.
 * 2. **Automatic invoicing**: retry jobs completed since automation was turned
 *    on that did not get through.
 * 3. **Reminders**: queue the next configured one for invoices still unpaid.
 *
 * Each step is bounded, idempotent and independent — one failing does not stop
 * the rest — and the result is counts only.
 */
export type BillingMaintenanceReport = {
  payments: PaymentRecoveryReport | null;
  attemptsExpired: number;
  invoicing: BillingSweepReport | null;
  reminders: ReminderReport | null;
};

export async function runBillingMaintenance(): Promise<BillingMaintenanceReport> {
  const report: BillingMaintenanceReport = {
    payments: null,
    attemptsExpired: 0,
    invoicing: null,
    reminders: null,
  };
  try {
    report.payments = await recoverPayments();
    report.attemptsExpired = await expireStaleAttempts();
  } catch {
    // Next pass.
  }
  try {
    report.invoicing = await runBillingSweep();
  } catch {
    // Next pass.
  }
  try {
    report.reminders = await scheduleInvoiceReminders();
  } catch {
    // Next pass.
  }
  return report;
}
