import type { Metadata } from "next";
import Link from "next/link";

import { Badge, OpsHeader, OpsPanel } from "@/components/ops/ui";
import { toLondonLocalInput } from "@/lib/access/form";
import { requireAdmin } from "@/lib/auth/session";
import { bookingConfig } from "@/lib/booking/config";
import { productFor } from "@/lib/booking/products";
import { listEngineers, usualEngineerId } from "@/lib/jobs/queries";
import { NO_ENGINEER } from "@/lib/ops/website-booking-answers";
import { prepareWebsiteBooking, splitAddress } from "@/lib/ops/website-booking-prepare";
import { readOneWebsiteBooking, websiteCalendarIsSeparate } from "@/lib/ops/website-bookings";
import { AdminNav } from "../../AdminNav";
import { UNAVAILABLE } from "../unavailable";
import { AddBookingForm } from "./AddBookingForm";

export const metadata: Metadata = {
  title: "Review a website booking",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

const when = (value: Date | null) => value?.toLocaleString("en-GB", { timeZone: bookingConfig.timeZone, dateStyle: "full", timeStyle: "short" }) ?? null;
const TYPES = { landlord: "Landlord", letting_agent: "Letting agent", tenant: "Tenant", homeowner: "Homeowner" } as const;

/**
 * One website booking, shown in full, with the questions only a person can
 * answer. Opening it changes nothing. The action behind the form reads the
 * calendar again and makes its own decision, whatever this page showed.
 */
export default async function ReviewWebsiteBookingPage({ params }: { params: Promise<{ reference: string }> }) {
  const { user, scope } = await requireAdmin();
  const { reference } = await params;
  const now = new Date();
  const found = await readOneWebsiteBooking(reference, now);
  const engineers = found.status === "ok" ? await listEngineers(scope) : [];
  const usualEngineerKey = await usualEngineerId(scope, engineers);

  return (
    <>
      <AdminNav userName={user.name} current="website" />
      <main className="mx-auto max-w-4xl px-4 pb-16 pt-6 sm:px-6 lg:pt-8">
        <Link href="/admin/website-bookings" className="ops-link inline-flex min-h-11 items-center text-sm">Back to website bookings</Link>
        <OpsHeader title={found.status === "ok" ? `Review ${found.planned.booking.reference}` : "Review a website booking"} intro="Check one booking from the website calendar, then add it to the jobs here." />
        {found.status === "ok" ? (
          <Review found={found} now={now} engineers={engineers} usualEngineerKey={usualEngineerKey} />
        ) : (
          <p role="status" className="ops-panel mt-6 p-5 text-sm leading-relaxed">
            {found.status === "not_found" ? "No website booking with this reference is in the calendar for the past year or the next six months." : <><Badge tone="warn">Unavailable</Badge><span className="mt-3 block">{UNAVAILABLE[found.status]}</span></>}
          </p>
        )}
      </main>
    </>
  );
}

function Review({ found, now, engineers, usualEngineerKey }: { found: Extract<Awaited<ReturnType<typeof readOneWebsiteBooking>>, { status: "ok" }>; now: Date; engineers: { id: string; name: string }[]; usualEngineerKey: string | null }) {
  const { planned, text, version } = found;
  const { booking } = planned;
  const { draft, blocked, confirm } = prepareWebsiteBooking(planned, now);
  const split = booking.address && booking.postcode ? splitAddress(booking.address, booking.postcode) : null;

  return (
    <>
      <OpsPanel title="What the calendar entry says" id="entry" className="mt-6">
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          <Fact label="Appointment" value={when(booking.start)} />
          <Fact label="Due to end" value={when(booking.end)} />
          <Fact label="Service" value={booking.productId ? productFor(booking.productId).name : booking.serviceText} />
          <Fact label="Agreed price" value={booking.pricePence === null ? null : `£${(booking.pricePence / 100).toFixed(2)}`} />
          <Fact label="Appliances" value={booking.applianceCount === null ? null : String(booking.applianceCount)} />
          <Fact label="Customer" value={booking.customerName} />
          <Fact label="Customer type" value={booking.customerType && TYPES[booking.customerType]} />
          <Fact label="Phone" value={booking.phone} />
          <Fact label="Email" value={booking.email} />
          <Fact label="Property" value={booking.address} />
          <Fact label="Tenant" value={booking.tenant} />
          <Fact label="Access notes" value={booking.accessNotes} />
          <Fact label="Booked" value={when(booking.bookedAt)} />
          <Fact label="Terms version" value={booking.termsVersion} />
        </dl>
        <details className="mt-4 text-sm">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Show the entry as it is written</summary>
          <pre className="ops-inset whitespace-pre-wrap p-4 font-sans text-sm [overflow-wrap:anywhere]">{text}</pre>
        </details>
      </OpsPanel>

      {!draft || !split || !booking.start ? (
        <OpsPanel title="This booking cannot be added" id="blocked" className="mt-4">
          <p className="text-sm leading-relaxed">{blocked.join(" ")}</p>
          {planned.jobId && <Link href={`/admin/jobs/${planned.jobId}`} className="ops-link inline-flex min-h-11 items-center text-sm">{planned.decision === "possible_duplicate" ? "Open the similar job" : "Open the job"}</Link>}
        </OpsPanel>
      ) : (
        <>
          <OpsPanel title="Check before you add it" id="check" className="mt-4">
            <ul className="list-disc pl-5 text-sm leading-relaxed">{confirm.map((item) => <li key={item}>{item}</li>)}</ul>
            <p className="ops-muted mt-3 text-sm leading-relaxed">If the service, price, time or customer is wrong, it cannot be changed on this page. They always come from the calendar entry.</p>
          </OpsPanel>

          <OpsPanel title="Your answers" id="answers" className="mt-4">
            <AddBookingForm
              reference={booking.reference}
              version={version}
              initial={{ houseOrName: split.houseOrName, street: split.street, town: split.town ?? "", postcode: booking.postcode! }}
              past={booking.start < now}
              latest={toLondonLocalInput(now)!}
              // The booked end, or now if the visit has started and that has not come yet.
              finished={booking.end && booking.end > booking.start && booking.end < now ? toLondonLocalInput(booking.end)! : toLondonLocalInput(now)!}
              usualEngineerKey={usualEngineerKey}
              engineers={engineers.map(({ id, name }) => ({ id, name }))}
              notRecorded={NO_ENGINEER}
            />
          </OpsPanel>

          <OpsPanel title="What adding it does" id="effects" className="mt-4">
            <ul className="list-disc pl-5 text-sm leading-relaxed">
              <li>It adds this one booking to the jobs here, and the job’s history says who added it.</li>
              <li>It sends nothing to anybody and changes nothing in the calendar.</li>
              <li>It creates no invoice, payment, certificate or renewal.</li>
              <li>A visit that went ahead is added with a billing hold, so it is not invoiced automatically. Release the hold on the job page once you know whether it has been paid for.</li>
              {websiteCalendarIsSeparate() && <li>The website uses a separate calendar. Adding a visit that is still to come does not block its time in this office’s calendar, and it cannot be moved or cancelled here. That is done in the website’s calendar, then checked from the job page.</li>}
            </ul>
          </OpsPanel>
        </>
      )}
    </>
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
