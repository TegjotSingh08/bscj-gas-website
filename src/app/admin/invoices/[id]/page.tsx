import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { requireAdmin } from "@/lib/auth/session";
import { invoiceHasPaymentRecord } from "@/lib/invoices/invoices";
import {
  eligiblePayers,
  loadInvoice,
  previewInvoice,
} from "@/lib/invoices/invoices";
import {
  invoiceRecipientAddresses,
  listInvoiceEmails,
} from "@/lib/invoices/delivery";
import {
  compareWithQuote,
  formatInvoiceDate,
  formatPence,
  furtherWorkPenceOf,
  isEditable,
  isIssued,
} from "@/lib/invoices/model";
import { businessDateTime } from "@/lib/invoices/dates";
import { monthLabel, periodLabel } from "@/lib/invoices/monthly-model";
import { MonthlyAddress, RemoveMonthlyJob } from "../MonthlyControls";
import { ServiceAddress } from "../ServiceAddress";
import { HandlingPanel } from "../HandlingPanel";
import { invoiceHandling } from "@/lib/invoices/handling";
import { serviceAddressFacts } from "@/lib/invoices/address-corrections";
import { furtherWorkForInvoice } from "@/lib/invoices/further-work";
import { SEPARATE_INVOICE } from "@/lib/invoices/further-work-model";
import { AdminNav } from "../../AdminNav";
import { FurtherWorkPanel } from "../FurtherWorkPanel";
import { InvoiceEditor } from "../InvoiceEditor";
import {
  DiscardDraft,
  IssueInvoice,
  MarkPaid,
  SendInvoice,
  VoidInvoice,
} from "../InvoiceControls";
import { InvoiceStatusPill } from "../StatusPill";
import { invoicePayments } from "@/lib/payments/queries";
import { paymentLinkIfCollectable } from "@/lib/payments/link";
import { isCollectionSuspended } from "@/lib/billing/holds";
import { ResumeCollection } from "../ResumeCollection";

export const metadata: Metadata = {
  title: "Invoice",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

function issued_or_paid(status: string): boolean {
  return status === "issued" || status === "sent" || status === "paid";
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="border-b border-navy-100 py-2 last:border-0 sm:grid sm:grid-cols-3 sm:gap-4">
      <dt className="text-xs font-bold uppercase tracking-wide text-navy-600">
        {label}
      </dt>
      <dd className="mt-0.5 text-sm text-navy-900 sm:col-span-2 sm:mt-0">
        {value ?? "—"}
      </dd>
    </div>
  );
}

/**
 * One invoice, and everything that can be done to it.
 *
 * The page changes shape with the status rather than showing every control
 * greyed out:
 *
 * - a **draft** gets the editor and the issue gate;
 * - an **issued** invoice gets the document, the email controls and the
 *   payment control, and the editor is gone entirely — there is no code path
 *   on this page that edits an issued invoice, not a disabled one;
 * - a **voided** one gets its reason and nothing else.
 *
 * The preview is rendered from the same `paintInvoice` call as the PDF, so
 * what is approved here is what is issued.
 */
export default async function AdminInvoicePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireAdmin();
  const { user, scope } = session;
  const { id } = await params;

  const invoice = await loadInvoice(scope, id);
  if (!invoice) notFound();

  const [preview, payers, recipients, history] = await Promise.all([
    previewInvoice({ session, invoiceId: id }),
    invoice.primaryJobId ? eligiblePayers(invoice.primaryJobId) : [],
    invoiceRecipientAddresses(id),
    listInvoiceEmails(id),
  ]);

  const cardPayments = issued_or_paid(invoice.status)
    ? await invoicePayments(invoice.id, invoice.totalPence)
    : null;
  const suspended = await isCollectionSuspended(invoice.id);
  const paymentRecorded = await invoiceHasPaymentRecord(invoice.id);
  const handling = invoice.status === "draft" ? null : await invoiceHandling(invoice.id, invoice.documentId);
  // Only a draft can still follow a correction, so only a draft is compared.
  const addresses =
    invoice.status === "draft"
      ? await serviceAddressFacts(
          invoice.periodStart ? invoice.lines.flatMap((l) => (l.jobId ? [l.jobId] : [])) : invoice.primaryJobId ? [invoice.primaryJobId] : [],
        )
      : new Map();
  const payLink = await paymentLinkIfCollectable({ id: invoice.id, status: invoice.status });
  const editable = isEditable(invoice.status);
  const issued = isIssued(invoice.status);
  const monthly = invoice.periodStart !== null;
  // A monthly invoice has no single quote to differ from.
  const serviceLines = invoice.lines.filter((line) => line.remedialId === null);
  const furtherWorkPence = furtherWorkPenceOf(invoice.lines);
  const comparison = monthly ? null : compareWithQuote(invoice.quotedTotalPence, invoice.totalPence, furtherWorkPence);
  const jobIds = [...new Set(invoice.lines.flatMap((line) => (line.jobId ? [line.jobId] : [])))];
  const jobCount = jobIds.length;
  // What was charged is read from the invoice's own lines; the items only say on whose approval.
  const furtherWork = invoice.status === "void" ? [] : await furtherWorkForInvoice(session, jobIds);
  const onInvoice = new Map(invoice.lines.flatMap((line) => (line.remedialId ? [[line.remedialId, line.totalPence] as const] : [])));
  const row = (item: NonNullable<typeof furtherWork>[number]) => ({ id: item.id, jobId: item.jobId, description: item.description });
  const elsewhere = (furtherWork ?? []).filter((item) => !onInvoice.has(item.id));

  return (
    <>
      <AdminNav userName={user.name} current="invoices" />

      <main className="mx-auto max-w-6xl px-4 py-8">
        <Link
          href="/admin/invoices"
          className="text-sm font-bold text-navy-600 hover:text-navy-900"
        >
          ← All invoices
        </Link>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-extrabold text-navy-900">
            {invoice.number ?? "Draft invoice"}
          </h1>
          <InvoiceStatusPill status={invoice.status} />
        </div>

        {invoice.periodStart && (
          <p className="mt-1 text-sm text-navy-700">
            Monthly invoice for <strong>{monthLabel(invoice.periodStart)}</strong> ·{" "}
            {jobCount} {jobCount === 1 ? "job" : "jobs"} · {invoice.organisationName} ·{" "}
            <Link href="/admin/invoices/monthly" className="font-bold hover:underline">
              Monthly billing
            </Link>
          </p>
        )}

        {invoice.jobReference && invoice.primaryJobId && (
          <p className="mt-1 text-sm text-navy-700">
            For job{" "}
            <Link
              href={`/admin/jobs/${invoice.primaryJobId}`}
              className="font-bold hover:underline"
            >
              {invoice.jobReference}
            </Link>
            {invoice.propertyLine && <> — {invoice.issuedAt && !invoice.propertyLineIsFrozen ? <>property on file today: {invoice.propertyLine}</> : invoice.propertyLine}</>}
          </p>
        )}

        {invoice.status === "void" && (
          <p
            role="alert"
            className="mt-4 rounded-2xl border-2 border-navy-300 bg-navy-50 px-4 py-3 text-sm font-semibold text-navy-900"
          >
            Voided {invoice.voidedAt && businessDateTime(invoice.voidedAt)}. Reason:{" "}
            {invoice.voidReason}. The number stays with it and is never reused.
          </p>
        )}

        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-2">
          {/* -- Left: the work ------------------------------------------ */}
          <div>
            {editable && monthly ? (
              <section className="rounded-2xl border-2 border-navy-200 bg-white p-5">
                <h2 className="text-sm font-extrabold text-navy-900">Check this draft</h2>
                <p className="mt-1 text-sm text-navy-700">
                  Each item is one completed job at the price agreed when it was booked, or further work the agency
                  approved. Items are not edited: take a job off, or discard the draft and prepare it again.
                </p>
                <ul data-testid="monthly-items" className="mt-3 divide-y divide-navy-100">
                  {invoice.lines.map((line) => (
                    <li key={line.id} className="py-3">
                      <div className="flex items-start justify-between gap-3">
                        <p className="min-w-0 whitespace-pre-line break-words text-sm text-navy-900">{line.description}</p>
                        <p className="shrink-0 text-sm font-bold tabular-nums text-navy-900">{formatPence(line.totalPence)}</p>
                      </div>
                      {line.jobId && !line.remedialId && addresses.get(line.jobId) && (
                        <ServiceAddress billing="monthly" {...addresses.get(line.jobId)!} />
                      )}
                      {line.jobId && !line.remedialId && (
                        <div className="flex flex-wrap items-center gap-x-4">
                          <Link href={`/admin/jobs/${line.jobId}`} className="inline-flex min-h-11 items-center text-sm font-bold text-navy-900 underline">
                            Open job
                          </Link>
                          {jobCount > 1 && (
                            <RemoveMonthlyJob
                              invoiceId={invoice.id}
                              jobId={line.jobId}
                              reference={line.description.split(" · Job ").pop() ?? "job"}
                            />
                          )}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
                <p className="flex justify-between border-t-2 border-navy-200 pt-3 text-lg font-extrabold text-navy-900">
                  <span>Total</span>
                  <span data-testid="monthly-total" className="tabular-nums">{formatPence(invoice.totalPence)}</span>
                </p>
                <MonthlyAddress
                  invoiceId={invoice.id}
                  address={invoice.billingAddress.lines.join("\n")}
                  postcode={invoice.billingAddress.postcode ?? ""}
                />
              </section>
            ) : editable ? (
              <section className="rounded-2xl border-2 border-navy-200 bg-white p-5">
                <h2 className="text-sm font-extrabold text-navy-900">
                  Edit this draft
                </h2>
                <p className="mt-1 text-sm text-navy-700">
                  Prefilled from what the job was booked and priced at. Nothing
                  has been re-priced against today&rsquo;s figures.
                </p>
                <InvoiceEditor
                  invoiceId={invoice.id}
                  lines={serviceLines}
                  payers={payers}
                  payerId={invoice.payerId}
                  billingAddress={invoice.billingAddress.lines.join("\n")}
                  billingPostcode={invoice.billingAddress.postcode ?? ""}
                  quotedTotalPence={invoice.quotedTotalPence}
                  furtherWorkPence={furtherWorkPence}
                  furtherWorkLines={invoice.lines.length - serviceLines.length}
                />
                {invoice.primaryJobId && addresses.get(invoice.primaryJobId) && (
                  <div className="mt-4 border-t border-navy-100 pt-3">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-navy-600">Service address</h3>
                    <ServiceAddress billing="single" {...addresses.get(invoice.primaryJobId)!} />
                  </div>
                )}
              </section>
            ) : (
              <section className="rounded-2xl border-2 border-navy-200 bg-white p-5">
                <h2 className="text-sm font-extrabold text-navy-900">
                  What was charged
                </h2>
                <table className="mt-3 w-full text-left text-sm">
                  <thead className="border-b-2 border-navy-200 text-xs font-bold uppercase tracking-wide text-navy-600">
                    <tr>
                      <th className="w-full py-2">Description</th>
                      <th className="py-2 whitespace-nowrap pl-2 text-right">Qty</th>
                      <th className="py-2 whitespace-nowrap pl-2 text-right">Unit</th>
                      <th className="py-2 whitespace-nowrap pl-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoice.lines.map((line) => (
                      <tr key={line.id} className="border-b border-navy-100">
                        <td className="whitespace-pre-line py-2 text-navy-900">{line.description}</td>
                        <td className="py-2 whitespace-nowrap pl-2 text-right text-navy-700">
                          {line.quantity}
                        </td>
                        <td className="py-2 whitespace-nowrap pl-2 text-right text-navy-700">
                          {formatPence(line.unitPricePence)}
                        </td>
                        <td className="py-2 whitespace-nowrap pl-2 text-right font-bold text-navy-900">
                          {formatPence(line.totalPence)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={3} className="py-2 pr-3 text-right font-bold">
                        Total
                      </td>
                      <td
                        className="py-2 whitespace-nowrap pl-2 text-right text-lg font-extrabold text-navy-900"
                        data-testid="issued-total"
                      >
                        {formatPence(invoice.totalPence)}
                      </td>
                    </tr>
                  </tfoot>
                </table>

                <p className="mt-3 text-xs text-navy-600">
                  An issued invoice is never edited. Correcting one means
                  voiding it and raising another.
                </p>
              </section>
            )}

            {furtherWork === null ? (
              <p role="alert" className="mt-4 rounded-2xl border-2 border-flame-500 bg-white p-5 text-sm font-semibold text-navy-900">
                Further work on this invoice&rsquo;s jobs could not be read. Reload the page before you rely on it.
              </p>
            ) : (
              furtherWork.length > 0 && (
                <FurtherWorkPanel
                  invoiceId={invoice.id}
                  draft={editable}
                  on={furtherWork
                    .filter((item) => onInvoice.has(item.id))
                    .map((item) => ({ ...row(item), pence: onInvoice.get(item.id)!, detail: item.verdict.billable ? item.verdict.evidence : item.verdict.reason }))}
                  leftOff={elsewhere.flatMap((item) =>
                    item.verdict.billable
                      ? [{ ...row(item), pence: item.verdict.pence, detail: editable ? `Left off this draft. ${item.verdict.evidence}` : `${SEPARATE_INVOICE} ${item.verdict.evidence}` }]
                      : [],
                  )}
                  notCharged={elsewhere.flatMap((item) => (item.verdict.billable ? [] : [{ ...row(item), pence: null, detail: item.verdict.reason }]))}
                  servicePence={invoice.subtotalPence - furtherWorkPence}
                  furtherWorkPence={furtherWorkPence}
                  totalPence={invoice.totalPence}
                />
              )
            )}

            <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
              <h2 className="text-sm font-extrabold text-navy-900">Record</h2>
              <dl className="mt-2">
                <Row label={invoice.issuedAt && !invoice.payerIsFrozen ? "Payer on file today" : "Payer"} value={invoice.payerCompany ?? invoice.payerName} />
                <Row label={invoice.issuedAt ? "Payer email today" : "Payer email"} value={invoice.payerEmail} />
                <Row
                  label={invoice.issuedAt && !invoice.payerIsFrozen ? "Billing address on file today" : "Billing address"}
                  value={
                    invoice.billingAddress.lines.length > 0 ? (
                      <>
                        {invoice.billingAddress.lines.join(", ")}
                        {invoice.billingAddress.postcode && (
                          <>, {invoice.billingAddress.postcode}</>
                        )}
                      </>
                    ) : (
                      <span className="font-bold text-flame-700">
                        Not on file — it has to be entered, not taken from the
                        property.
                      </span>
                    )
                  }
                />
                {invoice.periodStart && invoice.periodEnd ? (
                  <Row label="Billing period" value={periodLabel(invoice.periodStart, invoice.periodEnd)} />
                ) : (
                  <Row
                    label={invoice.issuedAt && !invoice.propertyLineIsFrozen ? "Property on file today" : "Service address"}
                    value={
                      invoice.issuedAt && !invoice.propertyLineIsFrozen
                        ? invoice.propertyLine ? `${invoice.propertyLine} — the address this invoice was issued for is on the original PDF` : null
                        : invoice.propertyLine
                    }
                  />
                )}
                <Row label="Agency" value={invoice.organisationName} />
                {!monthly && (
                  <Row
                    label="Job was quoted"
                    value={
                      invoice.quotedTotalPence === null
                        ? null
                        : formatPence(invoice.quotedTotalPence)
                    }
                  />
                )}
                {!monthly && furtherWorkPence > 0 && (
                  <Row label="Approved further work" value={`+${formatPence(furtherWorkPence)}, agreed separately from the quote`} />
                )}
                {comparison?.adjusted && (
                  <Row
                    label="Adjustment"
                    value={
                      <span className="font-bold text-flame-700">
                        {comparison.differencePence > 0 ? "+" : ""}
                        {formatPence(comparison.differencePence)} against the
                        quote. The job&rsquo;s own price is unchanged.
                      </span>
                    }
                  />
                )}
                <Row
                  label="Issued"
                  value={
                    invoice.issuedAt && invoice.issuedOn
                      ? `Dated ${formatInvoiceDate(invoice.issuedOn)} (recorded ${businessDateTime(invoice.issuedAt)})${
                          invoice.issuedByName ? ` by ${invoice.issuedByName}` : ""
                        }`
                      : null
                  }
                />
                <Row label="Due" value={invoice.dueDate ? formatInvoiceDate(invoice.dueDate) : null} />
                <Row
                  label="Payment recorded"
                  value={
                    invoice.paidOn
                      ? `${invoice.paidOn}${invoice.paidNote ? ` — ${invoice.paidNote}` : ""}`
                      : null
                  }
                />
                <Row
                  label="VAT"
                  value={
                    invoice.vatRegistered
                      ? `${formatPence(invoice.vatPence)} (${invoice.vatNumber})`
                      : "Not registered — no VAT is charged or mentioned"
                  }
                />
              </dl>
            </section>

            {cardPayments && (cardPayments.payments.length > 0 || cardPayments.attempts.length > 0 || payLink) && (
              <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
                <h2 className="text-sm font-extrabold text-navy-900">Card payments</h2>
                <p className="mt-1 text-xs text-navy-600">
                  Test mode. Recorded only from the payment provider&rsquo;s verified events. These are customer
                  payments, not bank payouts. Refunds are made in the provider&rsquo;s dashboard and appear here.
                </p>
                {suspended && (
                  <p role="alert" className="mt-2 rounded-xl border-2 border-flame-500 bg-flame-400/10 px-3 py-2 text-sm font-semibold text-navy-900">
                    Collection is suspended for review (a refund or a lost dispute). No payment link is shown or
                    sent, Checkout cannot start, and reminders are stopped. The balance below is arithmetic from
                    the payment record — <strong>not a demand</strong>. Resume collection, or leave it suspended; a paid invoice cannot be voided here.
                  </p>
                )}
                <dl className="mt-2">
                  <Row label="Paid by card (gross)" value={formatPence(cardPayments.grossPence)} />
                  <Row label="Refunded or taken back" value={formatPence(cardPayments.returnedPence)} />
                  <Row label="Net collected" value={formatPence(cardPayments.collectedPence)} />
                  <Row
                    label={suspended ? "Balance (not being demanded)" : "Still outstanding"}
                    value={formatPence(cardPayments.outstandingPence)}
                  />
                  <Row
                    label="Review"
                    value={suspended ? "Suspended — needs your decision" : cardPayments.returnedPence > 0 ? "Resumed" : "None"}
                  />
                  <Row label="Settled by" value={invoice.status === "paid" ? (invoice.paidNote?.startsWith("Card payment") ? "Card (provider-confirmed)" : "Recorded by hand") : "Not yet paid"} />
                </dl>
                {suspended && <ResumeCollection invoiceId={invoice.id} />}
                {cardPayments.payments.length > 0 && (
                  <ul className="mt-3 grid gap-2">
                    {cardPayments.payments.map((p) => (
                      <li key={p.id} className="rounded-xl bg-navy-50 px-3 py-2 text-sm">
                        <strong>{formatPence(p.amountPence)}</strong> received {businessDateTime(p.receivedAt)}
                        {p.refundedPence > 0 && <> · refunded {formatPence(p.refundedPence)}</>}
                        {p.disputeState && <> · dispute {p.disputeState}</>}
                        {!p.appliesToInvoice && (
                          <span className="block font-bold text-flame-700">
                            Did not settle this invoice ({(p.duplicateReason ?? "see billing").replace(/_/g, " ")}). Nothing
                            was refunded automatically.
                          </span>
                        )}
                        <span className="block break-all text-xs text-navy-600">{p.paymentIntentId}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {cardPayments.attempts.length > 0 && (
                  <>
                    <p className="mt-3 text-xs font-bold uppercase tracking-wide text-navy-600">Payment attempts</p>
                    <ul className="mt-1 grid gap-1 text-xs text-navy-700">
                      {cardPayments.attempts.map((a) => (
                        <li key={a.id}>
                          {businessDateTime(a.createdAt)} · {formatPence(a.amountPence)} · {a.status}
                          {a.lastError && <> · {a.lastError}</>}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {payLink && (
                  <p className="mt-3 text-xs text-navy-700">
                    The customer&rsquo;s payment link (to send by hand, for example on WhatsApp):
                    <span className="mt-1 block break-all rounded-lg bg-navy-50 px-2 py-1 font-mono">{payLink}</span>
                  </p>
                )}
              </section>
            )}
          </div>

          {/* -- Right: the document and the controls -------------------- */}
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
            <section className="rounded-2xl border-2 border-navy-200 bg-white p-4">
              <h2 className="text-sm font-extrabold text-navy-900">
                {editable ? "Preview" : "The issued document"}
              </h2>
              {preview?.legacyIssuer ? (
                <p role="note" className="mt-2 rounded-xl border-2 border-edge bg-navy-50 px-3 py-2 text-sm text-navy-900">
                  <strong>Older invoice: the stored PDF is the record.</strong> It was issued before the issuer&rsquo;s details
                  were saved with the invoice, so it is not redrawn here and nothing is filled in from today&rsquo;s settings.
                </p>
              ) : (
                <p className="mt-1 text-xs text-navy-600">
                  {editable
                    ? "Drawn from the same instructions as the PDF, so this is the page that would be issued."
                    : invoice.status === "void"
                      ? "Drawn from what was frozen at issue and stamped VOID. The stored PDF is the document as it was issued."
                      : "Drawn from what was frozen at issue. The stored PDF is the document that was issued."}
                </p>
              )}

              {preview && !preview.legacyIssuer && (
                <>
                  {preview.warnings.length > 0 && (
                    <p
                      role="alert"
                      className="mt-2 rounded-xl border-2 border-flame-500 bg-flame-400/10 px-3 py-2 text-xs font-semibold text-navy-900"
                    >
                      {preview.warnings.join(" ")}
                    </p>
                  )}
                  {/* A4 does not fit a phone at a readable size: it scrolls sideways rather than being clipped, and the PDF opens in full. */}
                  <div
                    data-testid="invoice-preview"
                    role="region"
                    aria-label="Invoice document. Scroll sideways to read all of it."
                    tabIndex={0}
                    className="mt-3 overflow-x-auto rounded-xl border-2 border-navy-200 focus:outline-none focus-visible:ring-4 focus-visible:ring-flame-500/50"
                  >
                    <div className="min-w-[29rem] [&_svg]:block [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: preview.svg }} />
                  </div>
                  <p className="mt-2 text-xs text-navy-600 md:hidden">Scroll sideways to read the whole page{invoice.documentId ? ", or open the PDF." : "."}</p>
                </>
              )}

              {invoice.documentId && (
                <a
                  href={`/api/documents/${invoice.documentId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-xl border-2 border-navy-200 px-4 py-2 text-sm font-bold text-navy-900 hover:border-flame-500 sm:w-auto"
                >
                  Open the stored PDF
                </a>
              )}
            </section>

            {editable && preview && (
              <IssueInvoice
                invoiceId={invoice.id}
                blockers={preview.blockers}
                warnings={preview.warnings}
                reviewToken={preview.reviewToken}
                recipients={monthly ? null : recipients}
              />
            )}

            {handling && invoice.issuedAt && (
              <HandlingPanel issuedOn={invoice.issuedOn} handling={handling} monthly={monthly} />
            )}

            {issued && monthly && (
              <div className="rounded-2xl border-2 border-navy-200 p-4">
                <h3 className="text-sm font-extrabold text-navy-900">Sending and payment</h3>
                <p className="mt-1 text-sm text-navy-700">
                  Open the stored PDF and send it yourself; the agency can also download it in its portal. It cannot be
                  paid by card: record the payment here when it arrives. No receipt is sent.
                </p>
              </div>
            )}

            {issued && !monthly && (
              <SendInvoice
                invoiceId={invoice.id}
                recipients={recipients}
                history={history}
              />
            )}

            {(invoice.status === "issued" || invoice.status === "sent") && (
              <MarkPaid invoiceId={invoice.id} />
            )}

            {invoice.status !== "void" && paymentRecorded && (
              <p role="note" className="rounded-2xl border-2 border-navy-200 bg-white p-4 text-sm font-semibold text-navy-900">
                This invoice has payment history, so it cannot be voided. Voiding would release its jobs to be invoiced
                again. A correction to a paid, refunded or disputed invoice needs a separate, supported process that has
                not been built yet.
              </p>
            )}

            {invoice.status !== "void" && !paymentRecorded && (
              <div className="rounded-2xl border-2 border-navy-200 bg-white p-4">
                {editable && !invoice.number ? (
                  <DiscardDraft invoiceId={invoice.id} />
                ) : (
                  <VoidInvoice invoiceId={invoice.id} />
                )}
              </div>
            )}
          </div>
        </div>
      </main>
    </>
  );
}
