import type { Metadata } from "next";
import Link from "next/link";

import { requireAdmin } from "@/lib/auth/session";
import { shortDate } from "@/lib/portal/dashboard";
import { formatPence } from "@/lib/invoices/model";
import { monthlyBillingOverview } from "@/lib/invoices/monthly";
import { MAX_MONTHLY_JOBS, monthLabel } from "@/lib/invoices/monthly-model";
import { AdminNav } from "../../AdminNav";
import { PrepareMonthly } from "../MonthlyControls";

export const metadata: Metadata = {
  title: "Monthly billing",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

/**
 * What is waiting to be invoiced monthly, by agency and month.
 *
 * Opening this page creates nothing. A draft is prepared by pressing its button, issued from the invoice page after
 * review, and never issued or sent from here or by any scheduled job.
 */
export default async function MonthlyBillingPage() {
  const { user } = await requireAdmin();
  const { agencies, periods } = await monthlyBillingOverview();

  return (
    <>
      <AdminNav userName={user.name} current="invoices" />

      <main className="mx-auto max-w-4xl px-4 py-8">
        <Link href="/admin/invoices" className="text-sm font-bold text-navy-600 hover:text-navy-900">
          ← All invoices
        </Link>
        <h1 className="mt-2 text-2xl font-extrabold text-navy-900">Monthly billing</h1>
        <p className="mt-2 max-w-2xl text-sm text-navy-700">
          Completed work that an agency on monthly billing pays for, by the month it was completed. Prepare a draft once
          the month has ended, check it, then issue it. Payment is due 14 days after the day it is issued. Nothing is
          issued or emailed automatically.
        </p>
        <p className="mt-2 text-sm text-navy-700">
          {agencies.length === 0 ? (
            <>
              No agency is on monthly billing. Set it on the agency&rsquo;s page under{" "}
              <Link href="/admin/organisations" className="font-bold underline">Agencies</Link>.
            </>
          ) : (
            <>On monthly billing: <strong>{agencies.map((a) => a.name).join(", ")}</strong>.</>
          )}
        </p>

        {periods.length === 0 ? (
          <p data-testid="monthly-empty" className="mt-6 rounded-2xl border-2 border-dashed border-navy-300 bg-white p-6 text-sm text-navy-700">
            Nothing is waiting to be invoiced monthly.
          </p>
        ) : (
          <ul className="mt-6 grid gap-4">
            {periods.map((period) => {
              const label = monthLabel(period.month);
              return (
                <li
                  key={`${period.organisationId}:${period.payerId}:${period.month}`}
                  data-testid="monthly-period"
                  className="rounded-2xl border-2 border-navy-200 bg-white p-5"
                >
                  <h2 className="text-base font-extrabold text-navy-900">
                    {period.organisationName} · {label}
                  </h2>

                  {period.draft && (
                    <p className="mt-2 text-sm text-navy-800">
                      <Link href={`/admin/invoices/${period.draft.id}`} className="font-bold underline">
                        Open the draft
                      </Link>
                      : {period.draft.jobCount} {period.draft.jobCount === 1 ? "job" : "jobs"}, {formatPence(period.draft.totalPence)}. Not issued.
                    </p>
                  )}

                  {period.eligible.length > 0 && (
                    <>
                      <p className="mt-2 text-sm text-navy-800">
                        <strong>
                          {period.eligible.length} {period.eligible.length === 1 ? "job" : "jobs"}, {formatPence(period.totalPence)}
                        </strong>{" "}
                        {period.draft ? "not on the draft" : "ready"}
                      </p>
                      {period.eligible.length > period.fits && (
                        <p className="mt-1 text-sm font-semibold text-navy-900">
                          One invoice holds {MAX_MONTHLY_JOBS} lines. The oldest {period.fits} jobs go first; the rest follow on a
                          further invoice.
                        </p>
                      )}
                      <ul className="mt-2 divide-y divide-navy-100 text-sm">
                        {period.eligible.map((job) => (
                          <li key={job.jobId} className="flex items-start justify-between gap-3 py-2">
                            <span className="min-w-0 break-words text-navy-800">
                              <Link href={`/admin/jobs/${job.jobId}`} className="font-bold hover:underline">{job.reference}</Link>
                              {" · "}completed {shortDate(job.completedAt)}
                              <span className="block text-navy-700">{job.address}</span>
                              {job.addressDiffers && (
                                <span className="block font-bold text-flame-700">
                                  Differs from the property record. Check it on the job page or the draft.
                                </span>
                              )}
                              {job.furtherWork.length > 0 && (
                                <span className="block text-navy-700">
                                  Plus {formatPence(job.furtherWork.reduce((sum, item) => sum + item.pricePence, 0))} of approved further work
                                </span>
                              )}
                              {job.furtherWorkToCheck.map((reason, index) => (
                                <span key={index} className="block font-bold text-flame-700">Further work not included. {reason}</span>
                              ))}
                            </span>
                            <span className="shrink-0 font-bold tabular-nums text-navy-900">{formatPence(job.pricePence)}</span>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}

                  {period.heldBack.length > 0 && (
                    <div className="mt-3 rounded-xl bg-flame-400/10 p-3">
                      <p className="text-sm font-bold text-navy-900">Held back, not billed</p>
                      <ul className="mt-1 grid gap-1 text-sm text-navy-800">
                        {period.heldBack.map((job) => (
                          <li key={job.jobId} className="break-words">
                            <Link href={`/admin/jobs/${job.jobId}`} className="font-bold hover:underline">{job.reference}</Link>: {job.reason}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {!period.closed ? (
                    <p className="mt-3 text-sm font-semibold text-navy-700">
                      {label} has not ended. A draft can be prepared once the month is over.
                    </p>
                  ) : (
                    !period.draft &&
                    period.eligible.length > 0 && (
                      <PrepareMonthly
                        organisationId={period.organisationId}
                        payerId={period.payerId}
                        month={period.month}
                        label={label}
                      />
                    )
                  )}
                  {period.draft && period.eligible.length > 0 && (
                    <p className="mt-3 text-xs text-navy-700">
                      To include them, discard the draft and prepare it again, or issue the draft and then prepare another for the rest.
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </>
  );
}
