import type { Metadata } from "next";
import Link from "next/link";

import { Badge, Empty, OpsHeader, OpsPanel, type Tone } from "@/components/ops/ui";
import { requireAdmin } from "@/lib/auth/session";
import { bookingConfig } from "@/lib/booking/config";
import { productFor } from "@/lib/booking/products";
import { FIELD_SOURCES, UNKNOWN_FROM_CALENDAR, type Decision, type PlannedBooking } from "@/lib/ops/website-booking-plan";
import { readWebsiteBookings } from "@/lib/ops/website-bookings";
import { AdminNav } from "../AdminNav";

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
};

const UNAVAILABLE = {
  calendar_not_connected: "This office is not connected to the booking calendar, so website bookings cannot be listed. That does not mean there are none.",
  calendar_unavailable: "The booking calendar could not be read just now. That does not mean there are no bookings. Reload the page to try again.",
  database_unavailable: "The recorded jobs could not be read, so nothing here can be called recorded or not. Reload the page to try again.",
} as const;

const when = (value: Date | null, withTime = true) =>
  value
    ? value.toLocaleString("en-GB", { timeZone: bookingConfig.timeZone, weekday: "short", day: "numeric", month: "short", year: "numeric", ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}) })
    : "No time given";

/**
 * Bookings the public website took, as the calendar holds them.
 *
 * Read-only: there is no button here because there is nothing safe to press.
 * The live website keeps no database, so these entries are the only full
 * record of a booking it took. Turning one into a job needs answers the
 * calendar does not have, from a person, one booking at a time.
 */
export default async function WebsiteBookingsPage() {
  const { user } = await requireAdmin();
  const found = await readWebsiteBookings();
  const count = (wanted: Decision[]) => (found.status === "ok" ? found.rows.filter((r) => wanted.includes(r.decision)).length : 0);
  const outside = count(["needs_review", "incomplete", "possible_duplicate"]);

  return (
    <>
      <AdminNav userName={user.name} current="website" />
      <main className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6 lg:pt-8">
        <OpsHeader title="Website bookings" intro="What the booking calendar holds from the public website, compared with the jobs recorded here. This page only reads. It changes nothing and contacts nobody." />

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
              <strong>{found.rows.length}</strong> website {found.rows.length === 1 ? "booking" : "bookings"} with an appointment between {when(found.from, false)} and {when(found.to, false)}.{" "}
              <strong>{outside}</strong> not recorded here.
            </p>
            {found.rows.length === 0 ? (
              <div className="mt-4"><Empty>The calendar was read and holds no website bookings in that period.</Empty></div>
            ) : (
              <ul className="mt-4 grid gap-3">
                {found.rows.map((row) => <Row key={row.booking.eventId} row={row} now={new Date()} />)}
              </ul>
            )}

            {outside > 0 && (
              <OpsPanel title="Before one of these can become a job here" id="questions" className="mt-6">
                <div className="grid gap-5 text-sm leading-relaxed md:grid-cols-2">
                  <div>
                    <h3 className="font-bold">What only you can say</h3>
                    <ul className="ops-muted mt-2 list-disc pl-5">{UNKNOWN_FROM_CALENDAR.map((q) => <li key={q}>{q}</li>)}</ul>
                  </div>
                  <div>
                    <h3 className="font-bold">Where the rest would come from</h3>
                    <ul className="ops-muted mt-2 list-disc pl-5">{FIELD_SOURCES.map((f) => <li key={f.field}>{f.field}: {f.source}.</li>)}</ul>
                  </div>
                </div>
                <p className="ops-muted mt-4 text-sm leading-relaxed">Adding them is a separate, approved step. It would go one booking at a time, send nothing, and create no invoice, payment or certificate.</p>
              </OpsPanel>
            )}
          </>
        )}
      </main>
    </>
  );
}

function Row({ row, now }: { row: PlannedBooking; now: Date }) {
  const { booking, decision, jobId, reasons } = row;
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
