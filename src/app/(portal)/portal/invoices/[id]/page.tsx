import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { requireAgent } from "@/lib/auth/session";
import { loadInvoice } from "@/lib/invoices/invoices";
import { formatPence } from "@/lib/invoices/model";
import { periodLabel } from "@/lib/invoices/monthly-model";
import { shortDate } from "@/lib/portal/dashboard";
import { PortalNav } from "../../PortalNav";

export const metadata: Metadata = {
  title: "Invoice",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

/**
 * One invoice, as the agency sees it.
 *
 * `loadInvoice` decides from the scope: another organisation's invoice, a
 * draft, and a voided one all come back null and land on the same 404. Three
 * different answers would turn an id into a probe for which invoices exist.
 *
 * There is no action on this page. An agency reads an invoice and downloads
 * it; issuing, correcting and recording payment are BSCJ's, and an agency
 * carries `invoice:read` and never `invoice:write`.
 */
export default async function PortalInvoicePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { user, organisationName, scope } = await requireAgent();
  const { id } = await params;

  const invoice = await loadInvoice(scope, id);
  if (!invoice) notFound();
  // A job with approved further work has more than one line.
  const jobCount = new Set(invoice.lines.map((line) => line.jobId)).size;

  return (
    <>
      <PortalNav
        organisationName={organisationName}
        userName={user.name}
        current="invoices"
      />

      <main id="portal-main" tabIndex={-1} className="focus:outline-none mx-auto max-w-3xl px-4 pb-16 pt-6 sm:px-8 sm:pt-10">
        <Link
          href="/portal/invoices"
          className="inline-flex min-h-11 items-center text-sm font-bold text-navy-900 underline"
        >
          ← All invoices
        </Link>

        <h1 className="mt-2 text-3xl font-black tracking-tight text-navy-900 sm:text-4xl">
          {invoice.number}
        </h1>
        {invoice.periodStart && invoice.periodEnd && (
          <p className="mt-1 text-sm text-navy-700">
            Monthly invoice for {periodLabel(invoice.periodStart, invoice.periodEnd)} · {jobCount}{" "}
            {jobCount === 1 ? "job" : "jobs"}
          </p>
        )}
        {invoice.propertyLine && (
          <p className="mt-1 text-sm text-navy-700">
            {invoice.propertyLineIsFrozen ? <>For work at {invoice.propertyLine}</> : <>Property on file today: {invoice.propertyLine}. The service address for this invoice is on the original PDF.</>}
            {invoice.jobReference && <> · job {invoice.jobReference}</>}
          </p>
        )}

        <section className="mt-6 rounded-3xl bg-white shadow-card ring-1 ring-navy-900/5 p-5">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-navy-200 text-xs font-bold uppercase tracking-wide text-navy-700">
              <tr>
                <th className="py-2">Description</th>
                <th className="py-2 text-right">Qty</th>
                <th className="py-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {invoice.lines.map((line) => (
                <tr key={line.id} className="border-b border-navy-100 align-top">
                  <td className="whitespace-pre-line break-words py-2 pr-3 text-navy-900">{line.description}</td>
                  <td className="py-2 text-right text-navy-700">
                    {line.quantity}
                  </td>
                  <td className="py-2 text-right font-bold text-navy-900">
                    {formatPence(line.totalPence)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2} className="py-3 pr-4 text-right font-bold text-navy-900">
                  Total
                </td>
                <td className="py-3 text-right text-lg font-extrabold tabular-nums text-navy-900">
                  {formatPence(invoice.totalPence)}
                </td>
              </tr>
            </tfoot>
          </table>

          <dl className="mt-4 grid gap-2 border-t border-navy-100 pt-4 text-sm sm:grid-cols-2">
            {invoice.payerName && (
              <div className="sm:col-span-2">
                <dt className="text-xs font-bold uppercase tracking-wide text-navy-700">
                  {invoice.payerIsFrozen ? "Billed to" : "Payer on file today"}
                </dt>
                <dd className="text-navy-900">
                  {invoice.payerName}
                  <span className="block text-xs text-navy-700">
                    {invoice.payerIsFrozen ? "This invoice is addressed to them." : "This is an older invoice: who it was addressed to is on the original PDF."} You can see it because
                    the work was booked through {organisationName}.
                  </span>
                </dd>
              </div>
            )}
            <div>
              <dt className="text-xs font-bold uppercase tracking-wide text-navy-700">
                Issued
              </dt>
              <dd className="text-navy-900">
                {shortDate(invoice.issuedOn)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-bold uppercase tracking-wide text-navy-700">
                Due
              </dt>
              <dd className="text-navy-900">{shortDate(invoice.dueDate)}</dd>
            </div>
            <div>
              <dt className="text-xs font-bold uppercase tracking-wide text-navy-700">
                Payment
              </dt>
              <dd className="text-navy-900">
                {invoice.paidOn ? (
                  `Received ${shortDate(invoice.paidOn)}`
                ) : (
                  <>
                    Not yet recorded
                    <span className="block text-xs text-navy-700">Online payment is not available. Pay using the details printed on the invoice.</span>
                  </>
                )}
              </dd>
            </div>
          </dl>

          {invoice.documentId && (
            <a
              href={`/api/documents/${invoice.documentId}`}
              target="_blank"
              rel="noreferrer"
              className="mt-5 inline-flex min-h-12 items-center rounded-xl bg-flame-500 px-6 py-3 text-sm font-bold text-navy-900 hover:bg-flame-400"
            >
              Download the invoice
            </a>
          )}
        </section>
      </main>
    </>
  );
}
