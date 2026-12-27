import type { Metadata } from "next";
import Link from "next/link";

import { Badge, Empty, OpsHeader, OpsPanel, type Tone } from "@/components/ops/ui";
import { requireAdmin } from "@/lib/auth/session";
import { bookingConfig } from "@/lib/booking/config";
import { productFor } from "@/lib/booking/products";
import { FIELD_SOURCES, UNKNOWN_FROM_CALENDAR, type Decision, type PlannedBooking } from "@/lib/ops/website-booking-plan";
import { readWebsiteBookings } from "@/lib/ops/website-bookings";
import { AdminNav } from "../AdminNav";
import { MarkAsTest, RestoreBooking } from "./TestMarks";
import { UNAVAILABLE } from "./unavailable";

export const metadata: Metadata = {
  title: "Website bookings",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

const LABELS: Readonly<Record<Decision, { label: string; tone: Tone }>> = {
  recorded: { label: "Recorded here", tone: "good" },
  recorded_differs: { label: "Recorded, but differs", tone: "warn" },
  possible_duplicate: { label: "May already be here", tone: "warn" },
  needs_review: { label: "Not recorded here", tone: "info" },
  incomplete: { label: "Not recorded, details missing", tone: "warn" },
  cancelled: { label: "Cancelled in the calendar", tone: "neutral" },
  marked_test: { label: "Marked as a test", tone: "neutral" },
};

const when = (value: Date | null, withTime = true) =>
  value
    ? value.toLocaleString("en-GB", { timeZone: bookingConfig.timeZone, weekday: "short", day: "numeric", month: "short", year: "numeric", ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}) })
    : "No time given";

/**
 * Bookings the public website took, as the calendar holds them.
 *
 * This list only reads. The live website keeps no database, so these entries
 * are the only full record of a booking it took. Turning one into a job needs
 * answers the calendar does not have, so each has its own review page, and
 * there is no way to add several at once.
 */
export default async function WebsiteBookingsPage() {
  const { user } = await requireAdmin();
  const found = await readWebsiteBookings();
  const rows = found.status === "ok" ? found.rows.filter((r) => r.decision !== "marked_test" && r.decision !== "cancelled") : [];
  const cancelled = found.status === "ok" ? found.rows.filter((r) => r.decision === "cancelled") : [];
  const tests = found.status === "ok" ? found.rows.filter((r) => r.decision === "marked_test") : [];
  const count = (wanted: Decision[]) => rows.filter((r) => wanted.includes(r.decision)).length;
  const outside = count(["needs_review", "incomplete", "possible_duplicate"]);

  return (
    <>
      <AdminNav userName={user.name} current="website" />
      <main className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6 lg:pt-8">
        <OpsHeader title="Website bookings" intro="What the booking calendar holds from the public website, compared with the jobs recorded here. You can review a booking that is not recorded and add it, one at a time. Nobody is contacted." />

        {found.status !== "ok" ? (
          <div className="mt-6">
            <p role="status" className="ops-panel p-5 text-sm leading-relaxed">
              <Badge tone="warn">Unavailable</Badge>
              <span className="mt-3 block">{UNAVAILABLE[found.status]}</span>
            </p>
          </div>
        ) : (
          <>
            <p className="mt-6 text-sm" role="status">
              <strong>{rows.length}</strong> website {rows.length === 1 ? "booking" : "bookings"} with an appointment between {when(found.from, false)} and {when(found.to, false)}.{" "}
              <strong>{outside}</strong> not recorded here.{tests.length > 0 && ` ${tests.length} marked as ${tests.length === 1 ? "a test is" : "tests are"} not counted.`}{cancelled.length > 0 && ` ${cancelled.length} cancelled in the calendar, listed at the end.`}
            </p>
            {rows.length === 0 ? (
              <div className="mt-4"><Empty>{tests.length + cancelled.length > 0 ? "Every website booking in that period is cancelled or marked as a test." : "The calendar was read and holds no website bookings in that period."}</Empty></div>
            ) : (
              <ul className="mt-4 grid gap-3">
                {rows.map((row) => <Row key={row.booking.eventId} row={row} now={new Date()} />)}
              </ul>
            )}

            <Tucked title="Marked as tests" rows={tests} />
            <Tucked title="Cancelled in the calendar" rows={cancelled} />

            {outside > 0 && (
              <OpsPanel title="Before you add one of these" id="questions" className="mt-6">
                <div className="grid gap-5 text-sm leading-relaxed md:grid-cols-2">
                  <div>
                    <h3 className="font-bold">What only you can say</h3>
                    <ul className="ops-muted mt-2 list-disc pl-5">{UNKNOWN_FROM_CALENDAR.map((q) => <li key={q}>{q}</li>)}</ul>
                  </div>
                  <div>
                    <h3 className="font-bold">Where the rest comes from</h3>
                    <ul className="ops-muted mt-2 list-disc pl-5">{FIELD_SOURCES.map((f) => <li key={f.field}>{f.field}: {f.source}.</li>)}</ul>
                  </div>
                </div>
                <p className="ops-muted mt-4 text-sm leading-relaxed">Adding a booking asks whether the visit happened, when it finished and who attended. It sends nothing, and creates no invoice, payment or certificate.</p>
              </OpsPanel>
            )}
          </>
        )}
      </main>
    </>
  );
}

/** Kept, but out of the way until somebody opens it. */
function Tucked({ title, rows }: { title: string; rows: PlannedBooking[] }) {
  if (rows.length === 0) return null;
  return (
    <details className="mt-6">
      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-bold">{title} ({rows.length})</summary>
      <ul className="mt-2 grid gap-3">
        {rows.map((row) => <Row key={row.booking.eventId} row={row} now={new Date()} />)}
      </ul>
    </details>
  );
}

function Row({ row, now }: { row: PlannedBooking; now: Date }) {
  const { booking, decision, jobId, reasons, mark } = row;
  const past = booking.start !== null && booking.start < now;
  const unrecorded = ["needs_review", "incomplete", "possible_duplicate"].includes(decision);
  return (
    <li className="ops-panel p-4 sm:p-5" data-decision={decision}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-extrabold">{when(booking.start)}</h2>
          <p className="mt-1 text-sm">
            {booking.productId ? productFor(booking.productId).name : (booking.serviceText ?? "Service not given")}
            {booking.pricePence !== null && <>, agreed price £{(booking.pricePence / 100).toFixed(2)}</>}
          </p>
        </div>
        <Badge tone={LABELS[decision].tone}>{LABELS[decision].label}</Badge>
      </div>
      <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <Fact label="Reference" value={booking.reference} />
        <Fact label="Customer" value={booking.customerName} />
        <Fact label="Property" value={booking.address} />
        <Fact label="Booked" value={when(booking.bookedAt)} />
      </dl>
      {reasons.length > 0 && <p className="mt-3 text-sm">{reasons.join(" ")}</p>}
      {unrecorded && past && <p className="ops-muted mt-3 text-sm">The appointment has passed. Whether the visit happened, and whether it was paid for, is not known here.</p>}
      {decision === "needs_review" && <p className="mt-3"><Link href={`/admin/website-bookings/${encodeURIComponent(booking.reference)}`} className="ops-button">Review and add<span className="sr-only"> {booking.reference}</span></Link></p>}
      {mark && (
        <>
          <p className="mt-3 text-sm [overflow-wrap:anywhere]">Marked {when(mark.markedAt)}{mark.markedByName && ` by ${mark.markedByName}`}: {mark.reason}</p>
          <RestoreBooking eventId={booking.eventId} reference={booking.reference} />
        </>
      )}
      {unrecorded && <MarkAsTest eventId={booking.eventId} reference={booking.reference} />}
      {jobId && <p className="mt-3 text-sm"><Link href={`/admin/jobs/${jobId}`} className="ops-link">{decision === "possible_duplicate" ? "Open the similar job" : "Open the job"}</Link></p>}
    </li>
  );
}

function Fact({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="min-w-0">
      <dt className="ops-muted text-xs font-semibold">{label}</dt>
      <dd className="[overflow-wrap:anywhere]">{value ?? "Not given"}</dd>
    </div>
  );
}
