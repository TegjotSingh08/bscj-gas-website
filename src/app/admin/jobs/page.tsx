import type { Metadata } from "next";
import Link from "next/link";

import { Badge, CouldNotRead, Empty, OpsHeader } from "@/components/ops/ui";
import { StatusBadge } from "@/components/ops/StatusBadge";
import { jobFacts, type JobFacts, type StateLabel } from "@/lib/jobs/list-facts";
import { requireAdmin } from "@/lib/auth/session";
import { listJobs, listEngineers, type JobListRow } from "@/lib/jobs/queries";
import { productFor } from "@/lib/booking/products";
import { bookingConfig } from "@/lib/booking/config";
import { JOB_LIFECYCLE_STATUSES } from "@/lib/jobs/lifecycle";
import {
  ENGINEER_ANY,
  ENGINEER_NONE,
  isFiltered,
  jobListHref,
  JOB_VIEWS,
  pageCount,
  pageRange,
  parseJobFilters,
  type JobFilters,
  type JobView,
} from "@/lib/jobs/filters";
import { AttentionChips, DeadlineNote, STATUS_LABELS } from "@/components/jobs/JobLabels";
import { AdminNav } from "../AdminNav";

export const metadata: Metadata = {
  title: "Jobs",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

/**
 * Every job, findable.
 *
 * The list used to be "the fifty most recent, in the order they arrived",
 * which was right while the question was "did the booking I just took get
 * recorded" and stops being right the moment there are more jobs than fit on
 * a screen. Somebody on the phone has a reference, a surname or a postcode
 * and needs the job now.
 *
 * Three controls, and they are deliberately different kinds of thing:
 *
 * - **The views** are the questions somebody opens this page with — today,
 *   unassigned, needs attention. They are not statuses; "today" is true of
 *   jobs in four different statuses at once.
 * - **The filters** narrow by a fact about the row: who it is for, where it
 *   has got to, whose it is.
 * - **The search** is free text over the four things a person actually has:
 *   a reference, a name, a postcode, a street.
 *
 * It is a plain `GET` form. No JavaScript is needed to search, filter or
 * page, every state of this screen is a URL somebody can send to somebody
 * else, and the back button does what a back button should.
 *
 * **Nothing here decides what may be seen.** The scope comes from the
 * verified session; the query string can only ever narrow it further.
 */
export default async function AdminJobsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // The scope comes from the verified session, not from the request.
  const { user, scope } = await requireAdmin();
  const filters = parseJobFilters(await searchParams);

  const [page, engineers] = await Promise.all([
    listJobs(scope, filters),
    listEngineers(scope),
  ]);
  const facts = page ? await jobFacts(page.rows.map((row) => row.id)) : null;

  return (
    <>
      <AdminNav userName={user.name} current="jobs" />
      <main className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6 lg:pt-8">
        <OpsHeader title="Jobs" intro="The visit, the certificate, the invoice and the payment are shown separately, because one being finished says nothing about the others." />

        {page === null ? (
          <p className="mt-6 rounded-xl bg-white px-4 py-3 text-sm text-navy-700">
            The database is not configured, so no jobs can be listed. The
            public booking flow is unaffected.
          </p>
        ) : (
          <>
            <Views filters={filters} />
            <Controls filters={filters} engineers={engineers} />

            <p className="mt-4 text-sm text-navy-700" role="status">
              {page.total === 0 ? (
                <>Nothing matches.</>
              ) : (
                <>
                  <strong className="font-extrabold text-navy-900">
                    {page.total}
                  </strong>{" "}
                  {page.total === 1 ? "job" : "jobs"}
                  {isFiltered(filters) && " matching"}
                </>
              )}
              {isFiltered(filters) && (
                <>
                  {" · "}
                  <Link href="/admin/jobs" className="font-bold text-flame-700 underline">
                    clear
                  </Link>
                </>
              )}
            </p>

            {page.total === 0 ? (
              <div className="mt-4"><Empty>
                {isFiltered(filters)
                  ? "No job matches those filters. Try clearing them."
                  : "No jobs recorded yet. A booking taken on the website appears here once its calendar event has been written."}
              </Empty></div>
            ) : (
              <>
                {facts === null && <div className="mt-4"><CouldNotRead what="Certificates, invoices, payments and access" /></div>}
                <JobTable rows={page.rows} facts={facts} />
                <Pager filters={filters} page={page.page} total={page.total} />
              </>
            )}
          </>
        )}
      </main>
    </>
  );
}

// ---------------------------------------------------------------------------

const VIEW_LABELS: Readonly<Record<JobView, string>> = {
  all: "All",
  open: "Open",
  today: "Today",
  upcoming: "Upcoming",
  needs_scheduling: "Access arranged",
  unassigned: "Nobody allocated",
  attention: "Needs attention",
  certificate_review: "Certificate to review",
  certificate_awaiting: "Certificate not sent in",
  record_unreleased: "Finished, record not released",
  to_invoice: "Done, not invoiced",
  unpaid: "Unpaid",
  closed: "Closed",
};

/** The questions somebody opens this page with. Links, so each is a URL. */
function Views({ filters }: { filters: JobFilters }) {
  return (
    <nav className="mt-5" aria-label="Views">
      <ul className="flex flex-wrap gap-2">
        {JOB_VIEWS.map((view) => (
          <li key={view}>
            <Link href={jobListHref(filters, { view })} aria-current={filters.view === view ? "page" : undefined} className="ops-chip">
              {VIEW_LABELS[view]}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * Search and the narrowing filters.
 *
 * A `GET` form, so submitting it produces a URL. The current view is carried
 * in a hidden field rather than re-selected, because it is a different kind
 * of control and losing it on every search would be maddening.
 */
function Controls({
  filters,
  engineers,
}: {
  filters: JobFilters;
  engineers: { id: string; name: string }[];
}) {
  const field =
    "min-h-11 w-full rounded-xl border px-3 py-2 text-sm";

  return (
    <form
      method="get"
      action="/admin/jobs"
      className="ops-panel ops-tiles mt-4 p-4"
    >
      {filters.view !== "all" && (
        <input type="hidden" name="view" value={filters.view} />
      )}

      <div className="sm:col-span-2">
        <label
          htmlFor="q"
          className="ops-muted block text-sm font-semibold"
        >
          Search
        </label>
        <input
          id="q"
          name="q"
          type="search"
          defaultValue={filters.query}
          placeholder="Reference, name, postcode or street"
          className={`mt-1 ${field}`}
        />
      </div>

      <div>
        <label
          htmlFor="client"
          className="ops-muted block text-sm font-semibold"
        >
          Who it is for
        </label>
        <select
          id="client"
          name="client"
          defaultValue={filters.client}
          className={`mt-1 ${field}`}
        >
          <option value="all">Everyone</option>
          <option value="private">Private only</option>
          <option value="agency">Agency only</option>
        </select>
      </div>

      <div>
        <label
          htmlFor="status"
          className="ops-muted block text-sm font-semibold"
        >
          Stage
        </label>
        <select
          id="status"
          name="status"
          defaultValue={filters.status ?? ""}
          className={`mt-1 ${field}`}
        >
          <option value="">Any stage</option>
          {JOB_LIFECYCLE_STATUSES.map((status) => (
            <option key={status} value={status}>
              {STATUS_LABELS[status]}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label
          htmlFor="engineer"
          className="ops-muted block text-sm font-semibold"
        >
          Engineer
        </label>
        <select
          id="engineer"
          name="engineer"
          defaultValue={filters.engineer}
          className={`mt-1 ${field}`}
        >
          <option value={ENGINEER_ANY}>Anybody</option>
          <option value={ENGINEER_NONE}>Nobody yet</option>
          {engineers.map((engineer) => (
            <option key={engineer.id} value={engineer.id}>
              {engineer.name}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-wrap items-end gap-2 sm:col-span-2 lg:col-span-5">
        <button
          type="submit"
          className="ops-button" data-variant="primary"
        >
          Apply
        </button>
        <Link
          href={jobListHref(filters, {
            query: "",
            client: "all",
            status: null,
            engineer: ENGINEER_ANY,
          })}
          className="ops-button"
        >
          Reset filters
        </Link>
      </div>
    </form>
  );
}

const appointment = (value: Date | null) =>
  value
    ? value.toLocaleString("en-GB", { timeZone: bookingConfig.timeZone, weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : "No time agreed";

const price = (pence: number) => `£${(pence / 100).toFixed(2)}`;

function State({ state }: { state: StateLabel | undefined }) {
  return state ? <Badge tone={state.tone}>{state.label}</Badge> : <span className="ops-muted">Unavailable</span>;
}

function Who({ job }: { job: JobListRow }) {
  return (
    <>
      <span className="block font-semibold">{job.customerName ?? "No name recorded"}</span>
      <span className="ops-muted block">{job.organisationName ?? "Private"}</span>
    </>
  );
}

function Where({ job, facts }: { job: JobListRow; facts: JobFacts | undefined }) {
  return (
    <>
      <span className="block">{facts?.address}</span>
      <span className="ops-muted block">{[job.town, job.postcode].filter(Boolean).join(", ") || "No address recorded"}</span>
    </>
  );
}

/**
 * A table where there is room for one, and a card per job where there is not.
 * The same facts either way, so nothing is only reachable by scrolling sideways.
 */
function JobTable({ rows, facts }: { rows: JobListRow[]; facts: Map<string, JobFacts> | null }) {
  return (
    <div className="ops-fit">
      <div className="ops-panel ops-if-wide mt-4">
        <table className="ops-table">
          <caption className="sr-only">Jobs, with the state of each visit, certificate, invoice, payment and access</caption>
          <thead>
            <tr>
              <th scope="col">Job</th>
              <th scope="col">Customer</th>
              <th scope="col">Property</th>
              <th scope="col">Service</th>
              <th scope="col">Visit</th>
              <th scope="col">Certificate</th>
              <th scope="col">Invoice and payment</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((job) => {
              const f = facts?.get(job.id);
              return (
                <tr key={job.id}>
                  <td>
                    <Link href={`/admin/jobs/${job.id}`} className="ops-link whitespace-nowrap">{job.reference}</Link>
                    {job.attention.length > 0 && <span className="mt-2 block max-w-44"><AttentionChips reasons={job.attention} /></span>}
                  </td>
                  <td><Who job={job} /></td>
                  <td>
                    <Where job={job} facts={f} />
                    <span className="ops-muted mt-1 block text-xs">Access: {f ? f.access.label : "unavailable"}</span>
                  </td>
                  <td>
                    <span className="block">{productFor(job.productId).subjectName}</span>
                    <span className="block font-bold">{price(job.priceTotalPence)}</span>
                  </td>
                  <td>
                    <StatusBadge status={job.lifecycleStatus} />
                    <span className="mt-1.5 block">{appointment(job.appointmentStart)}</span>
                    <span className="ops-muted block">{job.engineerName ?? "No engineer yet"}</span>
                    <DeadlineNote risk={job.risk} completeByDate={job.completeByDate} />
                  </td>
                  <td><State state={f?.certificate} /></td>
                  <td>
                    <span className="flex flex-col items-start gap-1.5">
                      <State state={f?.invoice} />
                      {f && (f.invoice.id !== null || job.lifecycleStatus === "completed") && <State state={f.payment} />}
                      {f?.invoice.id && <Link href={`/admin/invoices/${f.invoice.id}`} className="ops-link text-xs">{f.invoice.number ?? "Open the draft"}</Link>}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ul className="ops-if-narrow mt-4 grid gap-3 md:grid-cols-2">
        {rows.map((job) => {
          const f = facts?.get(job.id);
          return (
            <li key={job.id} className="ops-panel min-w-0 p-4 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <Link href={`/admin/jobs/${job.id}`} className="ops-link text-base">{job.reference}</Link>
                <StatusBadge status={job.lifecycleStatus} />
              </div>
              {job.attention.length > 0 && <div className="mt-2"><AttentionChips reasons={job.attention} /></div>}
              <p className="mt-2 font-bold">{appointment(job.appointmentStart)}</p>
              <DeadlineNote risk={job.risk} completeByDate={job.completeByDate} />
              <p className="ops-muted">{job.engineerName ?? "No engineer yet"}</p>
              <div className="mt-2"><Who job={job} /></div>
              <div className="mt-2"><Where job={job} facts={f} /></div>
              <p className="mt-2">{productFor(job.productId).subjectName}, <strong>{price(job.priceTotalPence)}</strong></p>
              <dl className="mt-3 grid gap-2 border-t border-navy-200 pt-3">
                <Fact label="Certificate"><State state={f?.certificate} /></Fact>
                <Fact label="Invoice"><State state={f?.invoice} /></Fact>
                <Fact label="Payment"><State state={f?.payment} /></Fact>
                <Fact label="Access"><State state={f?.access} /></Fact>
              </dl>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <dt className="ops-muted">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * Paging.
 *
 * Previous and next only, plus where you are. A numbered pager over an
 * unbounded list is a row of buttons nobody presses; "showing 26–50 of 214"
 * is the part people actually read.
 */
function Pager({
  filters,
  page,
  total,
}: {
  filters: JobFilters;
  page: number;
  total: number;
}) {
  const pages = pageCount(total, filters.pageSize);
  const { from, to } = pageRange(page, filters.pageSize, total);

  return (
    <nav
      className="mt-4 flex flex-wrap items-center justify-between gap-3"
      aria-label="Pagination"
    >
      <p className="text-sm text-navy-700">
        Showing {from}–{to} of {total}
        {pages > 1 && ` · page ${page} of ${pages}`}
      </p>
      {pages > 1 && (
        <div className="flex gap-2">
          {page > 1 ? (
            <Link
              href={jobListHref(filters, { page: page - 1 })}
              rel="prev"
              className="ops-button"
            >
              ← Previous
            </Link>
          ) : (
            <span className="rounded-xl border-2 border-navy-100 px-4 py-2 text-sm font-bold text-navy-600">
              ← Previous
            </span>
          )}
          {page < pages ? (
            <Link
              href={jobListHref(filters, { page: page + 1 })}
              rel="next"
              className="ops-button"
            >
              Next →
            </Link>
          ) : (
            <span className="rounded-xl border-2 border-navy-100 px-4 py-2 text-sm font-bold text-navy-600">
              Next →
            </span>
          )}
        </div>
      )}
    </nav>
  );
}
