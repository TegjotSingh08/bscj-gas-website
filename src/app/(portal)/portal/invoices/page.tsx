import type { Metadata } from "next";
import Link from "next/link";

import { requireAgent } from "@/lib/auth/session";
import { listInvoices } from "@/lib/invoices/invoices";
import { formatPence } from "@/lib/invoices/model";
import { monthLabel } from "@/lib/invoices/monthly-model";
import { PageHeader } from "@/components/ui/Panel";
import { Pill } from "@/components/ui/Pill";
import { EmptyState } from "@/components/ui/States";
import { shortDate } from "@/lib/portal/dashboard";
import { PortalNav } from "../PortalNav";

export const metadata: Metadata = {
  title: "Invoices",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

/**
 * The agency's own invoices.
 *
 * Read-only, and only what has been issued. A draft is BSCJ's working document
 * and a voided one was withdrawn; neither appears here, and the filter is in
 * the query rather than in this page — `listInvoices` narrows by the scope it
 * is given, so a mistake in this file cannot widen it.
 *
 * The PDF is reached through the one authenticated document route, which
 * re-derives the permission from the row for every request. There is no signed
 * link and no public URL.
 */
export default async function PortalInvoicesPage() {
  const { user, organisationName, scope } = await requireAgent();
  const invoices = await listInvoices(scope);

  return (
    <>
      <PortalNav
        organisationName={organisationName}
        userName={user.name}
        current="invoices"
      />

      <main id="portal-main" tabIndex={-1} className="focus:outline-none mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-8 sm:pt-10">
        <PageHeader
          title="Invoices"
          intro="Invoices for work booked through your account. “Billed to” identifies who is responsible for payment."
        />

        <div className="mt-6">
          {invoices.length === 0 ? (
            <EmptyState title="Nothing invoiced yet">An invoice appears here once the work is done and it has been issued.</EmptyState>
          ) : (
            <>
              {/* Phones: one card per invoice, nothing to scroll sideways. */}
              <ul className="grid gap-3 md:hidden">
                {invoices.map((invoice) => (
                  <li key={invoice.id} className="rounded-3xl bg-white shadow-card ring-1 ring-navy-900/5 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <Link href={`/portal/invoices/${invoice.id}`} className="text-base font-extrabold text-navy-900 underline">
                        {invoice.number}
                      </Link>
                      <p className="text-base font-extrabold tabular-nums text-navy-900">{formatPence(invoice.totalPence)}</p>
                    </div>
                    <p className="mt-1 break-words text-sm text-navy-700">Billed to {invoice.payerName ?? "—"}</p>
                    <p className="text-sm text-navy-700">
                      {invoice.periodStart ? `Monthly, ${monthLabel(invoice.periodStart)}` : `Job ${invoice.jobReference ?? "—"}`} · Issued {shortDate(invoice.issuedOn)} · Due {shortDate(invoice.dueDate)}
                    </p>
                    <div className="mt-3 flex items-center justify-between gap-3">
                      <Pill tone={invoice.paidOn ? "active" : "waiting"}>{invoice.paidOn ? `Paid ${shortDate(invoice.paidOn)}` : "Outstanding"}</Pill>
                      {invoice.documentId && (
                        <a href={`/api/documents/${invoice.documentId}`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-sm font-bold text-navy-900 underline">
                          Open PDF
                        </a>
                      )}
                    </div>
                  </li>
                ))}
              </ul>

              <div className="hidden overflow-x-auto rounded-3xl bg-white shadow-card ring-1 ring-navy-900/5 md:block">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-navy-200 bg-navy-50 text-xs font-bold uppercase tracking-wide text-navy-700">
                    <tr>
                      <th className="px-4 py-3">Number</th>
                      <th className="px-4 py-3">Billed to</th>
                      <th className="px-4 py-3">Job</th>
                      <th className="px-4 py-3">Issued</th>
                      <th className="px-4 py-3">Due</th>
                      <th className="px-4 py-3 text-right">Total</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3" />
                    </tr>
                  </thead>
                  <tbody>
                    {invoices.map((invoice) => (
                      <tr key={invoice.id} className="border-b border-navy-100 last:border-0">
                        <td className="px-4 py-3 font-bold text-navy-900">
                          <Link href={`/portal/invoices/${invoice.id}`} className="underline">
                            {invoice.number}
                          </Link>
                        </td>
                        <td className="px-4 py-3 text-navy-700">{invoice.payerName ?? "—"}</td>
                        <td className="px-4 py-3 text-navy-700">{invoice.periodStart ? `Monthly, ${monthLabel(invoice.periodStart)}` : (invoice.jobReference ?? "—")}</td>
                        <td className="px-4 py-3 text-navy-700">{shortDate(invoice.issuedOn)}</td>
                        <td className="px-4 py-3 text-navy-700">{shortDate(invoice.dueDate)}</td>
                        <td className="px-4 py-3 text-right font-bold tabular-nums text-navy-900">{formatPence(invoice.totalPence)}</td>
                        <td className="px-4 py-3">
                          <Pill tone={invoice.paidOn ? "active" : "waiting"}>{invoice.paidOn ? `Paid ${shortDate(invoice.paidOn)}` : "Outstanding"}</Pill>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {invoice.documentId && (
                            <a href={`/api/documents/${invoice.documentId}`} target="_blank" rel="noreferrer" className="font-bold text-navy-900 underline">
                              PDF
                            </a>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </main>
    </>
  );
}
