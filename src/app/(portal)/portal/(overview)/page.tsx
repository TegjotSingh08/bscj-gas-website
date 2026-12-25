import type { Metadata } from "next";
import Link from "next/link";

import { LinkButton } from "@/components/ui/Button";
import { RenewalRow } from "@/components/portal/RenewalRow";
import { Icon } from "@/components/ui/Icon";
import { Panel, PageHeader, Stat, StatLink, StatStrip } from "@/components/ui/Panel";
import { EmptyState, Unavailable } from "@/components/ui/States";
import { requireAgent } from "@/lib/auth/session";
import { bookingConfig } from "@/lib/booking/config";
import { productFor } from "@/lib/booking/products";
import { isoDateInZone } from "@/lib/booking/time";
import { business } from "@/lib/business";
import { listDueWork, resolveRange } from "@/lib/compliance/due-work";
import { customerStatusLabel } from "@/lib/jobs/customer-status";
import { formatPence } from "@/lib/invoices/model";
import { listAgencyJobs } from "@/lib/jobs/portal-queries";
import { agencyAwaitingAnswer } from "@/lib/jobs/remedial-actions";
import { daysBetween, jobTone, openJobs } from "@/lib/portal/dashboard";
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
  const [summary, due, jobs, awaiting] = await Promise.all([
    portfolioSummary(organisationId),
    listDueWork({ organisationId, range, today, includeLater: false, pageSize: ATTENTION_ROWS }),
    listAgencyJobs(organisationId, 100),
    agencyAwaitingAnswer(organisationId),
  ]);

  const noProperties = summary !== null && summary.properties === 0;
  const horizon = daysBetween(range.from, range.to);
  const inProgress = jobs ? openJobs(jobs, JOB_ROWS) : null;

  const firstName = user.name.split(" ")[0] || user.name;
  const todayLabel = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: bookingConfig.timeZone }).format(new Date());
  const overdue = due?.summary.overdue ?? 0;
  /** Context line: counts only, straight from the same summary the figures below use. */
  const context =
    due === null
      ? todayLabel
      : overdue > 0
        ? `${todayLabel} · ${overdue} ${overdue === 1 ? "renewal is" : "renewals are"} overdue`
        : `${todayLabel} · nothing is overdue`;

  return (
    <>
      <PortalNav organisationName={organisationName} userName={user.name} current="dashboard" />
      <main id="portal-main" tabIndex={-1} className="focus:outline-none mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-8 sm:pt-10">
        <PageHeader
          title={`Welcome back, ${firstName}`}
          intro={context}
          actions={
            noProperties ? undefined : (
              <>
                <LinkButton href="/portal/portfolio/new" variant="primary">
                  <Icon name="plus" className="h-5 w-5" />
                  Add property
                </LinkButton>
                <LinkButton href="/portal/portfolio/import">
                  <Icon name="upload" className="h-5 w-5" />
                  Import properties
                </LinkButton>
              </>
            )
          }
        />

        {noProperties ? (
          <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-3">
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
            {/* Only BSCJ asking a question puts anything here, so most days there is no panel at all. */}
            {(awaiting === null || awaiting.length > 0) && (
              <Panel title="Waiting for your answer" description="Work found on a visit that needs you to approve or decline it." className="mt-8" headingId="answers">
                {awaiting === null ? (
                  <Unavailable>We could not check whether anything needs your answer. Please try again, or call {business.phoneDisplay}.</Unavailable>
                ) : (
                  <ul className="-mt-1 divide-y divide-navy-100">
                    {awaiting.map((item) => (
                      <li key={item.id}>
                        <Link href={`/portal/jobs/${item.jobId}#further-work`} className="block min-h-12 rounded-lg py-3 text-sm text-navy-800 hover:bg-navy-50">
                          <span className="block font-extrabold text-navy-900 [overflow-wrap:anywhere]">{item.description}</span>
                          <span className="mt-0.5 block">
                            {item.houseOrName} {item.street}, {item.postcode} · {item.reference} · {item.estimatedCostPence === null ? "Estimate unavailable" : `Estimate ${formatPence(item.estimatedCostPence)}`}
                          </span>
                          <span className="mt-0.5 block font-bold text-navy-900 underline decoration-flame-500 decoration-2 underline-offset-4">Approve or decline</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            )}

            {/* At a glance: counts over the whole matching set, never just the rows shown below. */}
            <div className="mt-8">
              <StatStrip>
                <StatLink href="/portal/compliance" label="Overdue" value={due?.summary.overdue ?? 0} attention />
                <StatLink href="/portal/compliance" label={`Due within ${horizon} days`} value={due?.summary.inRange ?? 0} />
                <StatLink href="/portal/compliance" label="No date on file" value={due?.summary.unknown ?? 0} />
                <StatLink href="/portal/jobs" label="Jobs in progress" value={inProgress?.total ?? 0} />
              </StatStrip>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-5">
              <Panel
                title="Renewals needing attention"
                description="Upcoming and overdue certificate renewals."
                action={{ href: "/portal/compliance", label: "All renewals" }}
                className="lg:col-span-3"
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
                    <ul className="-mt-1">
                      {due.rows.map((row, index) => (
                        /* Phones show the three most pressing; the rest are one tap away on the renewals page. */
                        <RenewalRow key={row.key} row={row} today={today} className={index >= PHONE_ROWS ? "max-sm:hidden" : ""} />
                      ))}
                    </ul>
                    <div className="mt-2 border-t border-navy-100 pt-4 sm:hidden">
                      <LinkButton href="/portal/compliance" className="w-full">
                        View all renewals ({due.summary.overdue + due.summary.inRange + due.summary.unknown})
                      </LinkButton>
                    </div>
                  </>
                )}
              </Panel>

              {/* Job activity: a timeline, deliberately unlike the renewal rows. */}
              <section aria-labelledby="jobs" className="lg:col-span-2">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1 basis-40">
                    <h2 id="jobs" className="text-lg font-extrabold tracking-tight text-navy-900 sm:text-xl">
                      Job activity
                    </h2>
                    <p className="mt-1 text-sm text-navy-700">Requests and visits not yet completed.</p>
                  </div>
                  <Link href="/portal/jobs" className="inline-flex shrink-0 items-center gap-1 rounded-lg px-1 py-2 text-sm font-bold text-navy-900 hover:text-flame-700">
                    All jobs
                    <Icon name="arrow" className="h-4 w-4" />
                  </Link>
                </div>
                <div className="mt-5">
                  {inProgress === null ? (
                    <Unavailable>Jobs are temporarily unavailable.</Unavailable>
                  ) : inProgress.shown.length === 0 ? (
                    <EmptyState title="No jobs in progress">Request work from any property and it will appear here.</EmptyState>
                  ) : (
                    <>
                      <ol className="ml-1.5 space-y-6 border-l-2 border-sand-200 pl-6">
                        {inProgress.shown.map((job, index) => (
                          <li key={job.id} className={`${index >= PHONE_ROWS ? "hidden sm:block" : ""} relative`}>
                            <span aria-hidden className={`absolute -left-[2.1rem] top-1 h-4 w-4 rounded-full ring-4 ring-paper ${dot[jobTone(job.lifecycleStatus)]}`} />
                            <p className="text-sm font-extrabold text-navy-900">{customerStatusLabel(job.lifecycleStatus)}</p>
                            <p className="mt-0.5 break-words text-sm text-navy-800">
                              {job.houseOrName} {job.street}, {job.postcode}
                            </p>
                            <p className="mt-0.5 text-xs text-navy-700">
                              {productFor(job.productId).subjectName} ·{" "}
                              <Link href={`/portal/jobs/${job.id}`} className="font-bold text-navy-900 underline decoration-flame-500 decoration-2 underline-offset-4">
                                {job.reference}
                              </Link>
                            </p>
                          </li>
                        ))}
                      </ol>
                      <div className="mt-6 sm:hidden">
                        <LinkButton href="/portal/jobs" className="w-full">
                          View all jobs ({inProgress.total})
                        </LinkButton>
                      </div>
                    </>
                  )}
                </div>
              </section>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-8 lg:grid-cols-5">
              <Panel title="Your portfolio" action={{ href: "/portal/portfolio", label: "Open portfolio" }} className="lg:col-span-3" headingId="portfolio">
                {summary === null ? (
                  <Unavailable>Your portfolio is temporarily unavailable.</Unavailable>
                ) : (
                  <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(6.5rem,100%),1fr))] gap-6 sm:grid-cols-4">
                    <Stat label="Properties" value={summary.properties} />
                    <Stat label="Landlords" value={summary.landlords} />
                    <Stat label="With a tenant" value={summary.withTenant} />
                    <Stat label="With a CP12 date" value={summary.withCompliance} />
                  </dl>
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
    <Panel title="Talk to BSCJ" headingId="contact" tone="navy" className="lg:col-span-2">
      <p className="text-sm leading-relaxed text-navy-200">About a job, a property or an invoice. Quote the job reference if you have one.</p>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row lg:flex-col">
        <a href={`tel:${business.phone}`} className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-flame-500 px-5 text-sm font-extrabold text-navy-900 transition-colors hover:bg-flame-400 active:bg-flame-600">
          <Icon name="phone" className="h-5 w-5" />
          Call {business.phoneDisplay}
        </a>
        <a href={business.whatsappHref} className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-white/30 px-5 text-sm font-extrabold text-white transition-colors hover:bg-white/10 active:bg-white/15">
          <Icon name="chat" className="h-5 w-5" />
          WhatsApp
        </a>
      </div>
    </Panel>
  );
}
