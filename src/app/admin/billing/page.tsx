import type { Metadata } from "next";
import Link from "next/link";

import { requireAdmin } from "@/lib/auth/session";
import { listOpenAttention } from "@/lib/billing/attention";
import { listOlderJobs } from "@/lib/billing/automation";
import { listActiveHolds } from "@/lib/billing/holds";
import { formatPence } from "@/lib/invoices/model";
import { getDb } from "@/lib/db/client";
import { agentOrganisations } from "@/lib/db/schema";
import { paymentsConfig } from "@/lib/payments/config";
import { getBillingAutomation } from "@/lib/settings/store";
import { AdminNav } from "../AdminNav";
import {
  AutomationForm,
  OlderJobsForm,
  PlaceHoldForm,
  ReleaseHoldButton,
  ResolveButton,
  RetryButton,
} from "./BillingForms";

export const metadata: Metadata = {
  title: "Billing",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

const CODE_LABELS: Record<string, string> = {
  not_ready: "Not ready to invoice",
  price_changed: "Price differs from the agreement",
  draft_exists: "A draft already exists",
  automation_failed: "Automatic step failed",
  duplicate_payment: "Payment that did not settle its invoice",
  unmatched_payment: "Payment not matched to an invoice",
  refund: "Refund recorded",
  dispute: "Dispute",
  event_failed: "Payment event would not process",
};

/**
 * What needs a person, and the switches. Deliberately not a dashboard: invoices
 * and their payments are read on the invoice list and the invoice itself. This
 * page holds only what has no other home — the automation settings, the things
 * billing could not finish, the earlier jobs somebody may choose to invoice, and
 * the holds.
 */
export default async function AdminBillingPage() {
  const { user } = await requireAdmin();
  const db = getDb();

  const [automation, attention, older, holds, organisations] = await Promise.all([
    getBillingAutomation(),
    listOpenAttention(),
    listOlderJobs(),
    listActiveHolds(),
    db ? db.select({ id: agentOrganisations.id, name: agentOrganisations.name }).from(agentOrganisations) : [],
  ]);
  const payments = paymentsConfig();

  return (
    <>
      <AdminNav userName={user.name} current="billing" />
      <main className="mx-auto max-w-4xl px-4 py-8">
        <h1 className="text-2xl font-extrabold text-navy-900">Billing</h1>

        <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
          <h2 className="text-sm font-extrabold text-navy-900">Online payment</h2>
          {payments.ready ? (
            <p className="mt-1 text-sm text-navy-800">
              <strong>Test mode.</strong> Customers can pay an invoice by card through the payment provider&rsquo;s
              hosted page. Live collection is disabled in this build.
            </p>
          ) : (
            <p role="status" className="mt-1 text-sm text-navy-800">
              Not connected. {payments.reason} Invoices are still paid by the details printed on them.
            </p>
          )}
        </section>

        <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
          <h2 className="text-sm font-extrabold text-navy-900">Needs attention ({attention.length})</h2>
          {attention.length === 0 ? (
            <p className="mt-2 text-sm text-navy-700">Nothing is waiting.</p>
          ) : (
            <ul className="mt-3 grid gap-3">
              {attention.map((row) => (
                <li key={row.id} className="rounded-xl border-2 border-flame-500/60 bg-flame-400/10 px-4 py-3 text-sm">
                  <p className="font-extrabold text-navy-900">{CODE_LABELS[row.code] ?? row.code}</p>
                  <p className="mt-1 text-navy-800">{row.detail}</p>
                  {row.lastError && <p className="mt-1 text-xs text-navy-600">Last error: {row.lastError}</p>}
                  <p className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                    {row.jobId && (
                      <Link href={`/admin/jobs/${row.jobId}`} className="font-bold text-flame-700 underline">Open the job</Link>
                    )}
                    {row.invoiceId && (
                      <Link href={`/admin/invoices/${row.invoiceId}`} className="font-bold text-flame-700 underline">Open the invoice</Link>
                    )}
                    {row.jobId && ["not_ready", "automation_failed"].includes(row.code) && <RetryButton jobId={row.jobId} />}
                    <ResolveButton id={row.id} />
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
          <h2 className="text-sm font-extrabold text-navy-900">Automatic invoicing</h2>
          <p className="mt-1 text-sm text-navy-700">
            Off until you switch it on. When on, an invoice is issued and emailed (with a pay link if online
            payment is connected) when a job is marked complete — never because an appointment time passed, and
            never for jobs completed before you switched it on. Jobs an agency is billed for monthly are never
            invoiced or reminded here: see Monthly billing under Invoices.
          </p>
          <AutomationForm automation={automation} />
        </section>

        <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
          <h2 className="text-sm font-extrabold text-navy-900">Earlier jobs you may choose to invoice ({older.length})</h2>
          <p className="mt-1 text-sm text-navy-700">
            Completed before automation was switched on, with no invoice. Nothing here is invoiced unless you
            select it. Up to 20 at a time; pressing it again never makes a second invoice.
          </p>
          <OlderJobsForm
            jobs={older.map((j) => ({
              id: j.id,
              reference: j.reference,
              completedOn: j.completedAt.toLocaleDateString("en-GB", { timeZone: "Europe/London" }),
              category: j.category === "direct" ? "direct" : "agency",
              price: formatPence(j.pricePence),
              payer: j.payerName ?? "no payer",
            }))}
          />
        </section>

        <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
          <h2 className="text-sm font-extrabold text-navy-900">Holds ({holds.length})</h2>
          <p className="mt-1 text-sm text-navy-700">
            A hold stops automatic invoicing and reminders for what it covers. A hold on a single job is placed
            from that job&rsquo;s page.
          </p>
          {holds.length > 0 && (
            <ul className="mt-3 grid gap-2">
              {holds.map((hold) => (
                <li key={hold.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-navy-50 px-3 py-2 text-sm">
                  <span>
                    <strong>{hold.subjectType}</strong> · {hold.source === "dispute" ? "dispute" : "administrator"} · {hold.reason}
                  </span>
                  <ReleaseHoldButton subjectType={hold.subjectType} subjectId={hold.subjectId} source={hold.source} />
                </li>
              ))}
            </ul>
          )}
          <PlaceHoldForm organisations={organisations} />
        </section>
      </main>
    </>
  );
}
