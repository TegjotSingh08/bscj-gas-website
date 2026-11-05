import type { Metadata } from "next";
import Link from "next/link";

import { LinkButton } from "@/components/ui/Button";
import { Panel, PageHeader, Stat, StatLink } from "@/components/ui/Panel";
import { Pill } from "@/components/ui/Pill";
import { EmptyState, Unavailable } from "@/components/ui/States";
import { requireAgent } from "@/lib/auth/session";
import { bookingConfig } from "@/lib/booking/config";
import { productFor } from "@/lib/booking/products";
import { isoDateInZone } from "@/lib/booking/time";
import { business } from "@/lib/business";
import { listDueWork, resolveRange } from "@/lib/compliance/due-work";
import { customerStatusLabel } from "@/lib/jobs/customer-status";
import { listAgencyJobs } from "@/lib/jobs/portal-queries";
import { bucketPill, daysBetween, dueWording, jobTone, openJobs, renewalWorkLabel } from "@/lib/portal/dashboard";
import { portfolioSummary } from "@/lib/portfolio/queries";
import { PortalNav } from "../PortalNav";

export const metadata: Metadata = {
  title: "Dashboard",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

/**
 * The agency dashboard: what needs attention, what is under way, and what to do next.
 *
 * It assembles existing, agency-scoped reads — the portfolio summary, the same
 * renewals query the Renewals page uses, and the agency's own jobs — and adds no
 * figure of its own. A due date is what is on file, a job's wording is the
 * lifecycle's, and nothing here contacts anybody or books anything.
 *
 * `requireAgent()` is what makes this page an agency's: it verifies the session,
 * re-reads the role and organisation, and refuses a suspended user or agency.
 */

const ATTENTION_ROWS = 5;
const JOB_ROWS = 5;
/** How many rows a phone shows before "View all". Counts above are unaffected. */
const PHONE_ROWS = 3;

const dot = {
  attention: "bg-flame-600",
  active: "bg-trust-600",
  waiting: "bg-navy-600",
  neutral: "bg-navy-200",
} as const;

export default async function PortalDashboardPage() {
  const { user, organisationId, organisationName } = await requireAgent();
  const today = isoDateInZone(new Date(), bookingConfig.timeZone);
  const range = resolveRange(undefined, undefined, today);
  const [summary, due, jobs] = await Promise.all([
    portfolioSummary(organisationId),
    listDueWork({ organisationId, range, today, includeLater: false, pageSize: ATTENTION_ROWS }),
    listAgencyJobs(organisationId, 100),
  ]);

  const noProperties = summary !== null && summary.properties === 0;
  const horizon = daysBetween(range.from, range.to);
  const inProgress = jobs ? openJobs(jobs, JOB_ROWS) : null;

  return (
    <>
      <PortalNav organisationName={organisationName} userName={user.name} current="dashboard" />
      <main className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6 sm:pt-10">
        <PageHeader title="Dashboard" intro="Where your portfolio stands, and what needs doing next." />

        {noProperties ? (
          <div className="mt-8 grid gap-6 lg:grid-cols-3">
            <Panel title="Start with your properties" className="lg:col-span-2" headingId="start">
              <EmptyState
                title="No properties yet"
                action={
                  <div className="flex flex-col gap-3 sm:flex-row">
                    <LinkButton href="/portal/portfolio/new" variant="primary">
                      Add a property
                    </LinkButton>
                    <LinkButton href="/portal/portfolio/import">Import a portfolio</LinkButton>
                  </div>
                }
              >
                Add the properties you look after, or import them from a spreadsheet. We track their certificate dates and you can request work on any of them.
              </EmptyState>
            </Panel>
            <ContactPanel />
          </div>
        ) : (
          <>
            {/* At a glance: the counts (always over the whole matching set, never the rows shown below) and the two ways to grow the portfolio. */}
            <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatLink href="/portal/compliance" label="Overdue" value={due?.summary.overdue ?? 0} attention />
              <StatLink href="/portal/compliance" label={`Due within ${horizon} days`} value={due?.summary.inRange ?? 0} />
              <StatLink href="/portal/compliance" label="No date on file" value={due?.summary.unknown ?? 0} />
              <StatLink href="/portal/jobs" label="Jobs in progress" value={inProgress?.total ?? 0} />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:flex">
              <LinkButton href="/portal/portfolio/new" variant="primary">
                Add property
              </LinkButton>
              <LinkButton href="/portal/portfolio/import">Import properties</LinkButton>
            </div>

            <div className="mt-8 grid gap-6 lg:grid-cols-3">
              <Panel
                title="Renewals needing attention"
                description="Upcoming and overdue certificate renewals."
                className="lg:col-span-2"
                headingId="renewals"
              >
                {due === null ? (
                  <Unavailable>We could not load your renewals just now. Please try again, or call {business.phoneDisplay}.</Unavailable>
                ) : due.rows.length === 0 ? (
                  <EmptyState title="Nothing needs attention">
                    No property is overdue, due within {horizon} days, or missing a date.
                  </EmptyState>
                ) : (
                  <>
                    <ul>
                      {due.rows.map((row, index) => {
                        const pill = bucketPill(row.bucket);
                        const service = row.productId ? (productFor(row.productId as never)?.name ?? row.productId) : "Gas safety certificate (CP12)";
                        return (
                          <li
                            key={row.key}
                            /* Phones show the three most pressing; the rest are one tap away on the renewals page. */
                            className={`${index >= PHONE_ROWS ? "hidden sm:flex" : "flex"} flex-col gap-3 border-t border-navy-100 py-4 first:border-t-0 first:pt-0 sm:flex-row sm:items-start sm:justify-between`}
                          >
                            <div className="min-w-0">
                              <Link href={`/portal/portfolio/${row.propertyId}`} className="break-words text-base font-extrabold text-navy-900 underline decoration-navy-200 decoration-2 underline-offset-4 hover:decoration-flame-500">
                                {row.houseOrName} {row.street}, {row.postcode}
                              </Link>
                              <p className="mt-0.5 text-sm text-navy-700">
                                {service} · {row.landlordName}
                              </p>
                              <p className="mt-1 text-sm font-semibold text-navy-900">{dueWording(row.dueDate, today)}</p>
                            </div>
                            <div className="flex shrink-0 flex-row items-center justify-between gap-3 sm:w-60 sm:flex-col sm:items-end">
                              <Pill tone={pill.tone}>{pill.label}</Pill>
                              {row.jobs.length > 0 ? (
                                <p className="text-sm text-navy-800 sm:text-right">
                                  {renewalWorkLabel(row.jobs[0].status)} ·{" "}
                                  <Link href={`/portal/jobs/${row.jobs[0].id}`} className="whitespace-nowrap font-bold text-navy-900 underline">
                                    {row.jobs[0].reference}
                                  </Link>
                                </p>
                              ) : (
                                <LinkButton href={`/portal/portfolio/${row.propertyId}/book`} className="min-h-11 px-4 py-2">
                                  Book work
                                </LinkButton>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                    <div className="mt-3 border-t border-navy-100 pt-4">
                      <LinkButton href="/portal/compliance" className="w-full sm:w-auto">
                        View all renewals ({due.summary.overdue + due.summary.inRange + due.summary.unknown})
                      </LinkButton>
                    </div>
                  </>
                )}
              </Panel>

              <Panel title="Jobs in progress" description="Requests and visits not yet completed." headingId="jobs">
                {inProgress === null ? (
                  <Unavailable>Jobs are temporarily unavailable.</Unavailable>
                ) : inProgress.shown.length === 0 ? (
                  <EmptyState title="No jobs in progress">Request work from any property and it will appear here.</EmptyState>
                ) : (
                  <>
                    <ul>
                      {inProgress.shown.map((job, index) => (
                        <li key={job.id} className={`${index >= PHONE_ROWS ? "hidden sm:block" : ""} border-t border-navy-100 py-3 first:border-t-0 first:pt-0`}>
                          <div className="flex items-baseline justify-between gap-3">
                            <Link href={`/portal/jobs/${job.id}`} className="text-sm font-extrabold text-navy-900 underline">
                              {job.reference}
                            </Link>
                            <span className="text-xs text-navy-700">{productFor(job.productId).subjectName}</span>
                          </div>
                          <p className="mt-0.5 break-words text-sm text-navy-700">
                            {job.houseOrName} {job.street}, {job.postcode}
                          </p>
                          <p className="mt-1.5 flex items-start gap-2 text-sm font-semibold text-navy-900">
                            <span aria-hidden className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dot[jobTone(job.lifecycleStatus)]}`} />
                            {customerStatusLabel(job.lifecycleStatus)}
                          </p>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-3 border-t border-navy-100 pt-4">
                      <LinkButton href="/portal/jobs" className="w-full sm:w-auto">
                        View all jobs ({inProgress.total})
                      </LinkButton>
                    </div>
                  </>
                )}
              </Panel>
            </div>

            <div className="mt-6 grid gap-6 lg:grid-cols-3">
              <Panel title="Your portfolio" action={{ href: "/portal/portfolio", label: "Open portfolio" }} className="lg:col-span-2" headingId="portfolio">
                {summary === null ? (
                  <Unavailable>Your portfolio is temporarily unavailable.</Unavailable>
                ) : (
                  <>
                    <dl className="grid grid-cols-2 gap-5 sm:grid-cols-4">
                      <Stat label="Properties" value={summary.properties} />
                      <Stat label="Landlords" value={summary.landlords} />
                      <Stat label="With a tenant" value={summary.withTenant} />
                      <Stat label="With a CP12 date" value={summary.withCompliance} />
                    </dl>
                    <div className="mt-5">
                      <LinkButton href="/portal/invoices">Invoices</LinkButton>
                    </div>
                  </>
                )}
              </Panel>
              <ContactPanel />
            </div>
          </>
        )}
      </main>
    </>
  );
}

function ContactPanel() {
  return (
    <Panel title="Talk to BSCJ" headingId="contact">
      <p className="text-sm leading-relaxed text-navy-700">About a job, a property or an invoice. Quote the job reference if you have one.</p>
      <div className="mt-4 flex flex-col gap-3">
        <a href={`tel:${business.phone}`} className="inline-flex min-h-12 items-center justify-center rounded-xl border border-edge px-5 text-sm font-extrabold text-navy-900 hover:border-navy-600 hover:bg-navy-50">
          Call {business.phoneDisplay}
        </a>
        <a href={business.whatsappHref} className="inline-flex min-h-12 items-center justify-center rounded-xl border border-edge px-5 text-sm font-extrabold text-navy-900 hover:border-navy-600 hover:bg-navy-50">
          WhatsApp
        </a>
      </div>
    </Panel>
  );
}
