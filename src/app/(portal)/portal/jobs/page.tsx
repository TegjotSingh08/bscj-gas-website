import type { Metadata } from "next";
import Link from "next/link";

import { requireAgent } from "@/lib/auth/session";
import { listAgencyJobs } from "@/lib/jobs/portal-queries";
import { productFor } from "@/lib/booking/products";
import { LinkButton } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/Panel";
import { EmptyState, Unavailable } from "@/components/ui/States";
import { jobTone, shortDate } from "@/lib/portal/dashboard";
import { PortalNav } from "../PortalNav";
import { customerStatusLabel } from "@/lib/jobs/customer-status";

export const metadata: Metadata = {
  title: "Jobs",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

/**
 * The agency's jobs.
 *
 * Read-only, and deliberately plain. The buckets an agent actually works from
 * — needs attention, awaiting tenant, overdue — arrive with the dashboard in a
 * later phase; showing them now would mean inventing statuses nothing yet
 * drives.
 */
export default async function AgencyJobsPage() {
  const { user, organisationId, organisationName } = await requireAgent();
  const jobs = await listAgencyJobs(organisationId);

  return (
    <>
      <PortalNav
        organisationName={organisationName}
        userName={user.name}
        current="jobs"
      />

      <main id="portal-main" tabIndex={-1} className="focus:outline-none mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-8 sm:pt-10">
        <PageHeader title="Jobs" intro="Work you have requested, from first request to completion." />

        <div className="mt-6">
          {jobs === null ? (
            <Unavailable>Jobs are temporarily unavailable. Please try again, or call us.</Unavailable>
          ) : jobs.length === 0 ? (
            <EmptyState
                title="No work booked yet"
                action={
                  <LinkButton href="/portal/portfolio" variant="primary">
                    Open portfolio
                  </LinkButton>
                }
              >
                Open a property in your portfolio and request work against it.
              </EmptyState>
          ) : (
            <>
              <ul className="grid gap-3 md:hidden">
                {jobs.map((job) => (
                  <li key={job.id} className="rounded-3xl bg-white shadow-card ring-1 ring-navy-900/5 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <Link href={`/portal/jobs/${job.id}`} className="text-base font-extrabold text-navy-900 underline">
                        {job.reference}
                      </Link>
                      <p className="text-base font-extrabold tabular-nums text-navy-900">£{(job.priceTotalPence / 100).toFixed(2)}</p>
                    </div>
                    <p className="mt-1 break-words text-sm text-navy-800">
                      {job.houseOrName} {job.street}, {job.postcode}
                    </p>
                    <p className="text-sm text-navy-700">
                      {productFor(job.productId).subjectName} · {job.requestedAsap ? "As soon as possible" : (job.completeByDate ? shortDate(job.completeByDate) : "No date asked for")}
                    </p>
                    <p className="mt-2 flex items-start gap-2 text-sm font-semibold text-navy-900">
                      <span aria-hidden className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${DOT[jobTone(job.lifecycleStatus)]}`} />
                      {customerStatusLabel(job.lifecycleStatus)}
                    </p>
                  </li>
                ))}
              </ul>

              <div className="hidden overflow-x-auto rounded-3xl bg-white shadow-card ring-1 ring-navy-900/5 md:block">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-navy-200 bg-navy-50 text-xs font-bold uppercase tracking-wide text-navy-700">
                    <tr>
                      <th className="px-4 py-3">Reference</th>
                      <th className="px-4 py-3">Property</th>
                      <th className="px-4 py-3">Service</th>
                      <th className="px-4 py-3">Needed</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Price</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-navy-100">
                    {jobs.map((job) => (
                      <tr key={job.id} className="hover:bg-navy-50">
                        <td className="px-4 py-3">
                          <Link href={`/portal/jobs/${job.id}`} className="font-bold text-navy-900 underline">
                            {job.reference}
                          </Link>
                        </td>
                        <td className="px-4 py-3 text-navy-800">
                          {job.houseOrName} {job.street}
                          <span className="block text-xs text-navy-700">{job.postcode}</span>
                        </td>
                        <td className="px-4 py-3 text-navy-800">{productFor(job.productId).subjectName}</td>
                        <td className="px-4 py-3 text-navy-800">{job.requestedAsap ? "As soon as possible" : (job.completeByDate ? shortDate(job.completeByDate) : "—")}</td>
                        <td className="px-4 py-3 text-navy-900">
                          <span className="flex items-start gap-2 font-semibold">
                            <span aria-hidden className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${DOT[jobTone(job.lifecycleStatus)]}`} />
                            {customerStatusLabel(job.lifecycleStatus)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-bold tabular-nums text-navy-900">£{(job.priceTotalPence / 100).toFixed(2)}</td>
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

const DOT = { attention: "bg-flame-600", active: "bg-trust-600", waiting: "bg-navy-600", neutral: "bg-navy-200" } as const;
