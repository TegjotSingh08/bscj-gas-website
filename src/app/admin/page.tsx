import type { Metadata } from "next";
import Link from "next/link";
import { cache, Suspense } from "react";

import { Badge, CouldNotRead, Empty, Metric, OpsHeader, OpsPanel } from "@/components/ops/ui";
import { StatusBadge } from "@/components/ops/StatusBadge";
import { ATTENTION_LABELS } from "@/lib/jobs/attention";
import { requireAdmin } from "@/lib/auth/session";
import { bookingConfig } from "@/lib/booking/config";
import { productFor } from "@/lib/booking/products";
import { dayBoundsInZone, isoDateInZone, timeLabelInZone } from "@/lib/booking/time";
import { MONTHLY_RECEIVED_TARGET_PENCE } from "@/lib/ops/money";
import { readOverview, SCHEDULE_DAYS, STUCK_AFTER_MINUTES, type Overview } from "@/lib/ops/overview";
import { upcomingUnrecorded } from "@/lib/ops/website-booking-plan";
import { readWebsiteBookings } from "@/lib/ops/website-bookings";
import { KIND_LABELS } from "@/components/jobs/JobTimeline";
import { AdminNav } from "./AdminNav";

export const metadata: Metadata = {
  title: "Overview",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

const TZ = bookingConfig.timeZone;
/** Read once however many parts of the page ask. */
const websiteBookings = cache(() => readWebsiteBookings());
const pounds = (pence: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", minimumFractionDigits: pence % 100 ? 2 : 0 }).format(pence / 100);
const dayLabel = (iso: string, style: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) =>
  new Intl.DateTimeFormat("en-GB", { ...style, timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));
const monthName = (month: string, style: "long" | "short" = "long") => dayLabel(`${month}-01`, { month: style });
const jobsWord = (n: number) => `${n} ${n === 1 ? "job" : "jobs"}`;
const invoicesWord = (n: number) => `${n} ${n === 1 ? "invoice" : "invoices"}`;

/**
 * The owner's overview.
 *
 * Three rules shape it.
 *
 * - **Every count opens the rows it counted**, through the job list's own
 *   query, so a figure and its list cannot disagree.
 * - **Work and money are different things.** Booked, completed, issued,
 *   outstanding and received each have their own name and definition on the
 *   page. Nothing adds them together.
 * - **What could not be read says so.** A block that failed shows
 *   "Unavailable". A zero is only ever a counted zero.
 */
export default async function AdminOverviewPage() {
  const { user, scope } = await requireAdmin();
  const o = await readOverview(scope);

  return (
    <>
      <AdminNav userName={user.name} current="dashboard" />
      <main className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6 lg:pt-8">
        <OpsHeader
          title="Overview"
          intro={o ? dayLabel(o.today, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : undefined}
          actions={
            <>
              <Link href="/admin/arrange" className="ops-button">To arrange</Link>
              <Link href="/admin/jobs" className="ops-button" data-variant="primary">All jobs</Link>
            </>
          }
        />
        {o === null ? <div className="mt-6"><CouldNotRead what="The overview" /></div> : <Body o={o} />}
      </main>
    </>
  );
}

function Body({ o }: { o: Overview }) {
  const waiting = o.arrange?.filter((row) => row.step.owner === "office").length ?? null;
  const todays = o.schedule?.filter((job) => isoDateInZone(job.start, TZ) === o.today) ?? null;
  return (
    <>
      {Boolean(o.stuckMessages) && (
        <p role="alert" className="ops-panel mt-6 border-2 border-flame-500 p-4 text-sm font-semibold">
          {o.stuckMessages === 1 ? "One email has" : `${o.stuckMessages} emails have`} been waiting to go for more than {STUCK_AFTER_MINUTES} minutes, so somebody has not been told something.{" "}
          <Link href="/admin/reconcile" className="ops-link">See why and send now</Link>
        </p>
      )}
      <section aria-label="Today at a glance" className="ops-tiles mt-6">
        <Metric label="Today’s visits" value={todays?.length ?? null} note="Appointments on today’s date, not cancelled" href="/admin/jobs?view=today" />
        <Metric label="Needs attention" value={o.attention?.total ?? null} note="A message failed, a date is at risk or the diary is out of step" href="/admin/jobs?view=attention" tone={o.attention?.total ? "warn" : undefined} />
        <Metric label="To arrange" value={waiting} note="Visits where the next move is the office’s" href="/admin/arrange" tone={waiting ? "warn" : undefined} />
        <Metric label="Certificates to review" value={o.certificatesToReview} note={[
          o.certificatesAwaited === null ? "Jobs with a record waiting to be opened" : `${o.certificatesAwaited} more not sent in by the engineer yet`,
          o.recordsUnreleased ? `${o.recordsUnreleased} finished ${o.recordsUnreleased === 1 ? "visit has" : "visits have"} no released record` : null,
        ].filter(Boolean).join(". ")} href="/admin/jobs?view=certificate_review" tone={o.certificatesToReview ? "warn" : undefined} />
      </section>

      <div className="ops-fit mt-4"><div className="ops-columns">
        <div className="grid min-w-0 content-start gap-4">
          <Schedule o={o} />
          <Money o={o} />
        </div>
        <div className="grid min-w-0 content-start gap-4">
          <Attention o={o} />
          <Renewals o={o} />
          <Activity o={o} />
        </div>
      </div></div>

      <Work o={o} />
    </>
  );
}

function Schedule({ o }: { o: Overview }) {
  const days = new Map<string, NonNullable<Overview["schedule"]>>();
  for (const job of o.schedule ?? []) {
    const key = isoDateInZone(job.start, TZ);
    days.set(key, [...(days.get(key) ?? []), job]);
  }
  return (
    <OpsPanel title={`Next ${SCHEDULE_DAYS} days`} id="schedule" action={{ href: "/admin/jobs?view=upcoming", label: "All upcoming" }}>
      {o.schedule === null ? (
        <CouldNotRead what="The schedule" />
      ) : o.schedule.length === 0 ? (
        <Empty>No job here has an appointment in the next {SCHEDULE_DAYS} days.</Empty>
      ) : (
        <div className="grid gap-4">
          {[...days].map(([date, list]) => (
            <div key={date}>
              <h3 className="text-sm font-bold">
                {date === o.today ? "Today" : dayLabel(date)} <span className="ops-muted font-semibold">{jobsWord(list.length)}</span>
              </h3>
              <ul className="mt-2 grid gap-2">
                {list.map((job) => (
                  <li key={job.id}>
                    <Link href={`/admin/jobs/${job.id}`} className="ops-inset ops-row grid gap-x-4 gap-y-1 border border-transparent px-4 py-3 text-sm sm:grid-cols-[3.5rem_minmax(0,1fr)_auto]">
                      <span className="text-base font-extrabold">{timeLabelInZone(job.start, TZ)}</span>
                      <span className="min-w-0">
                        <span className="block font-bold [overflow-wrap:anywhere]">{job.address || "No address recorded"}</span>
                        <span className="ops-muted block">
                          {productFor(job.productId).subjectName} for {job.organisationName ?? job.customerName ?? "an unnamed customer"}, {pounds(job.pricePence)}
                        </span>
                        {job.engineerName && <span className="ops-muted block">Allocated to {job.engineerName}</span>}
                      </span>
                      <span className="flex flex-wrap items-start gap-2 sm:justify-end">
                        {!job.engineerName && job.status !== "completed" && <Badge tone="warn">No engineer yet</Badge>}
                        <StatusBadge status={job.status} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      <Suspense fallback={<p className="ops-muted mt-4 text-sm">Checking website bookings…</p>}>
        <WebsiteVisits today={o.today} />
      </Suspense>
    </OpsPanel>
  );
}

/** Visits only the website's calendar knows about. Kept apart from the jobs above and never counted with them. */
async function WebsiteVisits({ today }: { today: string }) {
  const found = await websiteBookings();
  const from = dayBoundsInZone(today, TZ)?.start ?? new Date();
  const visits = found.status === "ok" ? upcomingUnrecorded(found.rows, from, SCHEDULE_DAYS) : null;
  return (
    <section className="mt-5" aria-labelledby="website-visits">
      <h3 id="website-visits" className="text-sm font-bold">From the website calendar <span className="ops-muted font-semibold">not jobs here</span></h3>
      {visits === null ? (
        <p className="mt-2 text-sm" role="status">Website bookings could not be read. <Link href="/admin/website-bookings" className="ops-link">See why</Link></p>
      ) : visits.length === 0 ? (
        <p className="ops-muted mt-2 text-sm">No website booking in the next {SCHEDULE_DAYS} days is missing from the jobs here.</p>
      ) : (
        <ul className="mt-2 grid gap-2">
          {visits.map(({ booking }) => (
            <li key={booking.eventId}>
              <Link href="/admin/website-bookings" className="ops-inset ops-row grid gap-x-4 gap-y-1 border border-transparent px-4 py-3 text-sm sm:grid-cols-[3.5rem_minmax(0,1fr)_auto]">
                <span className="text-base font-extrabold">{timeLabelInZone(booking.start!, TZ)}</span>
                <span className="min-w-0">
                  <span className="block font-bold [overflow-wrap:anywhere]">{booking.address ?? "Address not given"}</span>
                  <span className="ops-muted block">{dayLabel(isoDateInZone(booking.start!, TZ))}, {booking.productId ? productFor(booking.productId).subjectName : "service not given"}</span>
                </span>
                <span className="flex flex-wrap items-start gap-2 sm:justify-end"><Badge tone="info">Website booking</Badge></span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Figure({ label, value, detail, href, tone }: { label: string; value: string; detail: string; href?: string; tone?: "bad" }) {
  return (
    <div className="ops-inset min-w-0 p-4">
      <dt className="ops-muted text-sm font-semibold">{label}</dt>
      <dd className="mt-1">
        <span className="flex flex-wrap items-center gap-2 text-2xl font-extrabold tracking-tight">
          {href ? <Link href={href} className="ops-link">{value}</Link> : value}
          {tone && <Badge tone="bad">Overdue</Badge>}
        </span>
        <span className="ops-muted mt-1 block text-xs leading-relaxed">{detail}</span>
      </dd>
    </div>
  );
}

function Money({ o }: { o: Overview }) {
  const { money, values } = o;
  const received = money?.received.pence ?? 0;
  const share = Math.min(100, (received / MONTHLY_RECEIVED_TARGET_PENCE) * 100);
  const peak = Math.max(1, ...(money?.receivedByMonth.map((m) => m.pence) ?? []));
  return (
    <OpsPanel title={`Money in ${monthName(o.month)}`} id="money" action={{ href: "/admin/invoices", label: "Invoices" }}>
      {money === null ? (
        <CouldNotRead what="Invoices and payments" />
      ) : (
        <>
          <p className="ops-muted text-sm font-semibold">Recorded payments received</p>
          <p className="mt-1 text-4xl font-extrabold tracking-tight" data-testid="received">{pounds(received)}</p>
          <div className="ops-meter mt-3" role="img" aria-label={`${pounds(received)} of the ${pounds(MONTHLY_RECEIVED_TARGET_PENCE)} monthly target`}>
            <span style={{ width: `${share}%` }} />
          </div>
          <p className="ops-muted mt-2 text-xs leading-relaxed">
            {received >= MONTHLY_RECEIVED_TARGET_PENCE
              ? `The ${pounds(MONTHLY_RECEIVED_TARGET_PENCE)} target is met.`
              : `${pounds(MONTHLY_RECEIVED_TARGET_PENCE - received)} short of the ${pounds(MONTHLY_RECEIVED_TARGET_PENCE)} target.`}{" "}
            Counts only payments recorded against an invoice here, by the day they arrived, less refunds. Booked and completed work is not counted.
          </p>

          <h3 className="mt-5 text-sm font-bold">Received by month</h3>
          <ol className="ops-bars mt-2" data-testid="received-by-month">
            {money.receivedByMonth.map((m, i) => (
              <li key={m.month} data-now={i === money.receivedByMonth.length - 1} className="min-w-0 text-center text-xs" title={`${monthName(m.month)}: ${pounds(m.pence)}`}>
                <span className="ops-bar" aria-hidden>
                  <span style={{ height: m.pence === 0 ? 0 : `${Math.max(4, (m.pence / peak) * 100)}%` }} />
                </span>
                <span className="mt-1 block font-bold">{pounds(m.pence)}</span>
                <span className="ops-muted block">{monthName(m.month, "short")}</span>
              </li>
            ))}
          </ol>
        </>
      )}

      <dl className="ops-tiles mt-5" data-wide>
        {values && <Figure label="Booked, not finished" value={pounds(values.booked.pence)} detail={`Agreed price of ${jobsWord(values.booked.count)} with an appointment. Nothing is owed yet.`} />}
        {values && <Figure label="Completed this month" value={pounds(values.completed.pence)} detail={`Agreed price of ${jobsWord(values.completed.count)} finished this month. Work done, not money in.`} />}
        {values && <Figure label="Done, not invoiced" value={pounds(values.toInvoice.pence)} detail={`${jobsWord(values.toInvoice.count)}, from any month, on no invoice.`} href="/admin/jobs?view=to_invoice" />}
        {money && <Figure label="Invoices issued this month" value={pounds(money.issued.pence)} detail={`${invoicesWord(money.issued.count)}, not counting voided ones. Asked for, not paid.`} />}
        {money && <Figure label="Still to be paid" value={pounds(money.outstanding.pence)} detail={`${invoicesWord(money.outstanding.count)} issued, from any month.`} href="/admin/jobs?view=unpaid" />}
        {money && <Figure label="Past the due date" value={pounds(money.overdue.pence)} detail={`${invoicesWord(money.overdue.count)}. Part of “still to be paid”.`} tone={money.overdue.count ? "bad" : undefined} />}
      </dl>
      {values === null && <div className="mt-3"><CouldNotRead what="Job values" /></div>}

      <div className="ops-muted mt-4 grid gap-1 text-xs leading-relaxed">
        <p className="font-bold">What these figures leave out</p>
        <p>Work done or paid for outside this system, including website bookings that were never recorded here. Costs, wages and tax.</p>
        {money && money.leftOut.paidWithoutDate > 0 && <p>{invoicesWord(money.leftOut.paidWithoutDate)} marked paid with no payment date.</p>}
        {money && money.leftOut.testModePayments > 0 && <p>{money.leftOut.testModePayments} test card payments, which are not real money.</p>}
        {money && money.leftOut.unappliedPayments > 0 && <p>{money.leftOut.unappliedPayments} card payments that did not match what was owed. See Billing.</p>}
        {values && values.completedWithoutDate > 0 && <p>{jobsWord(values.completedWithoutDate)} marked done with no finish time.</p>}
        <Suspense fallback={<p>Checking website bookings…</p>}>
          <WebsiteGap />
        </Suspense>
      </div>
    </OpsPanel>
  );
}

/** Read apart from the rest: the calendar is slower than the database and must not hold the page up. */
async function WebsiteGap() {
  const found = await websiteBookings();
  const link = <Link href="/admin/website-bookings" className="ops-link">Website bookings</Link>;
  if (found.status !== "ok") return <p>Website bookings could not be compared with this system. {link}</p>;
  const missing = found.rows.filter((row) => ["needs_review", "incomplete", "possible_duplicate"].includes(row.decision)).length;
  return <p>{missing === 0 ? "Every website booking in the calendar is recorded here." : `${missing} website ${missing === 1 ? "booking is" : "bookings are"} in the calendar but not recorded here.`} {link}</p>;
}

function Attention({ o }: { o: Overview }) {
  const { attention, failedMessages } = o;
  return (
    <OpsPanel title="Needs attention" id="attention" action={{ href: "/admin/jobs?view=attention", label: "See all" }}>
      {attention === null ? (
        <CouldNotRead what="The attention list" />
      ) : attention.total === 0 ? (
        <Empty>No job needs somebody right now.</Empty>
      ) : (
        <ul className="ops-rule">
          {attention.rows.map((job) => (
            <li key={job.id} className="py-3 first:pt-0 last:pb-0">
              <Link href={`/admin/jobs/${job.id}`} className="ops-link text-sm">{job.reference}</Link>
              <span className="ops-muted ml-2 text-sm">{job.organisationName ?? job.customerName}</span>
              <span className="mt-2 flex flex-wrap gap-1.5">
                {job.attention.map((reason) => <Badge key={reason} tone={reason === "deadline_overdue" ? "bad" : "warn"}>{ATTENTION_LABELS[reason]}</Badge>)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="ops-muted mt-3 text-xs leading-relaxed">
        {failedMessages === null ? "Undelivered messages could not be counted." : failedMessages === 0 ? "No message has been given up on." : `${failedMessages} ${failedMessages === 1 ? "message has" : "messages have"} been given up on.`}{" "}
        <Link href="/admin/reconcile" className="ops-link">Reconciliation</Link>
      </p>
    </OpsPanel>
  );
}

function Renewals({ o }: { o: Overview }) {
  const r = o.renewals;
  return (
    <OpsPanel title="Renewals, next 60 days" id="renewals" action={{ href: "/admin/due", label: "See all" }}>
      {r === null ? (
        <CouldNotRead what="Renewal dates" />
      ) : (
        <>
          <p className="flex flex-wrap gap-2">
            <Badge tone={r.summary.overdue ? "bad" : "neutral"}>{r.summary.overdue} overdue</Badge>
            <Badge tone={r.summary.inRange ? "info" : "neutral"}>{r.summary.inRange} due</Badge>
            <Badge>{r.summary.unknown} with no date</Badge>
          </p>
          {r.rows.length > 0 && (
            <ul className="ops-rule mt-3 text-sm">
              {r.rows.map((row) => (
                <li key={row.key} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2.5 last:pb-0">
                  <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{[row.houseOrName, row.street].filter(Boolean).join(" ")}, {row.postcode}</span>
                  <span className="ops-muted">{row.dueDate ? `${row.dueDate < o.today ? "Was due" : "Due"} ${dayLabel(row.dueDate, { day: "numeric", month: "short" })}` : "No date on file"}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </OpsPanel>
  );
}

function Activity({ o }: { o: Overview }) {
  return (
    <OpsPanel title="Recent activity" id="activity">
      {o.activity === null ? (
        <CouldNotRead what="Recent activity" />
      ) : o.activity.length === 0 ? (
        <Empty>Nothing has been recorded yet.</Empty>
      ) : (
        <ol className="ops-rule text-sm">
          {o.activity.map((entry) => (
            <li key={entry.id} className="py-2.5 first:pt-0 last:pb-0">
              <span className="font-semibold">{KIND_LABELS[entry.kind] ?? entry.kind}</span>{" "}
              {entry.jobId && <Link href={`/admin/jobs/${entry.jobId}`} className="ops-link">{entry.reference}</Link>}
              <span className="ops-muted block text-xs">
                {entry.createdAt.toLocaleString("en-GB", { timeZone: TZ, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                {entry.actorName ? `, ${entry.actorName}` : entry.actor === "tenant" ? ", the tenant" : ""}
              </span>
            </li>
          ))}
        </ol>
      )}
    </OpsPanel>
  );
}

/**
 * The whole book of work and the two kinds it is made of. A job belongs to an
 * agency or it does not, so private and agency add up to the total, and all
 * three come from one pass over the same rows in `jobTotals`.
 */
function Work({ o }: { o: Overview }) {
  const { totals } = o;
  return (
    <OpsPanel title="All recorded work" id="work" className="mt-4" note="Private work is booked on the website. Agency work is requested by a letting agent.">
      {totals === null ? (
        <CouldNotRead what="Job totals" />
      ) : (
        <div className="ops-tiles">
          <Metric label="All jobs" value={totals.all} note="Private and agency together" href="/admin/jobs" />
          <Metric label="Open" value={totals.open} note="Not done and not cancelled" href="/admin/jobs?view=open" />
          <Metric label="Closed" value={totals.completed + totals.cancelled} note={`${totals.completed} done, ${totals.cancelled} cancelled`} href="/admin/jobs?view=closed" />
          <Metric label="Private" value={totals.private} note={`${totals.privateOpen} still open`} href="/admin/jobs?client=private" />
          <Metric label="Agency" value={totals.agency} note={`${totals.agencyOpen} still open`} href="/admin/jobs?client=agency" />
          <Metric label="Visits with no engineer" value={totals.unassigned} note="Has a time, has nobody on it" href="/admin/jobs?view=unassigned" tone={totals.unassigned ? "warn" : undefined} />
        </div>
      )}
    </OpsPanel>
  );
}
