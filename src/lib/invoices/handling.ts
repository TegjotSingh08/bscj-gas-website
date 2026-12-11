import "server-only";

import { and, desc, eq } from "drizzle-orm";

import { isAppRole, isAgentRole } from "@/lib/auth/roles";
import { getDb } from "@/lib/db/client";
import { auditEvents } from "@/lib/db/schema";
import { listInvoiceEmails, type QueuedInvoiceEmail } from "./delivery";

/**
 * What has happened to an issued invoice, with three things kept apart:
 *
 * - **sent**: the app handed an email to the email service, and it was accepted. Not proof it arrived;
 * - **opened**: somebody signed in downloaded the PDF from the app. Not sending, and not proof anybody read it;
 * - **sent by hand**: outside the app. It is not recorded, so nothing here claims it either way.
 *
 * Opens are read from the security log written on every document download. A write to that log is never fatal, so a
 * missing entry means "not recorded", not "did not happen".
 */

export type Opens = { count: number; last: Date | null };

export type InvoiceHandling = {
  emails: QueuedInvoiceEmail[];
  openedByAgency: Opens;
  openedByOffice: Opens;
};

export async function invoiceHandling(invoiceId: string, documentId: string | null): Promise<InvoiceHandling> {
  const none = (): Opens => ({ count: 0, last: null });
  const result: InvoiceHandling = { emails: await listInvoiceEmails(invoiceId), openedByAgency: none(), openedByOffice: none() };
  const db = getDb();
  if (!db || !documentId) return result;

  const rows = await db
    .select({ at: auditEvents.createdAt, detail: auditEvents.detail })
    .from(auditEvents)
    .where(and(eq(auditEvents.kind, "document.read"), eq(auditEvents.subjectType, "document"), eq(auditEvents.subjectId, documentId)))
    .orderBy(desc(auditEvents.createdAt));

  for (const row of rows) {
    const role = (row.detail as { role?: unknown } | null)?.role;
    if (!isAppRole(role)) continue;
    const opens = isAgentRole(role) ? result.openedByAgency : role === "admin" ? result.openedByOffice : null;
    if (!opens) continue;
    opens.count += 1;
    opens.last ??= row.at;
  }
  return result;
}
