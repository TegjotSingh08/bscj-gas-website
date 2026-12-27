import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { loadTenantJob } from "@/lib/scheduling/access";
import { readSchedulingSession, SCHEDULING_COOKIE } from "@/lib/scheduling/session";
import { includesGasSafetyRecord, productFor } from "@/lib/booking/products";
import { loadAvailability } from "@/lib/booking/availability";
import { fetchJobDeadline } from "@/lib/scheduling/deadline-lookup";
import { isDeadlinePast, toNotice } from "@/lib/scheduling/deadline";
import { business } from "@/lib/business";
import { bookingConfig } from "@/lib/booking/config";
import { tenantsMayChooseTimes } from "@/lib/config/tenant-requests";
import { TenantScheduler } from "./TenantScheduler";

export const dynamic = "force-dynamic";

/**
 * Choosing a time.
 *
 * The job comes from the **signed session**, never from the URL — there is no
 * job id in this route at all, which is the simplest way to guarantee one
 * cannot be substituted. A session that is missing, expired or tampered with
 * sends the tenant back to the entry page.
 *
 * The first set of times is read here rather than fetched by the browser after
 * it paints. It is the same `loadAvailability` the public API route calls, so
 * there is no second version of the rules, and the tenant sees their options
 * in the first response instead of a spinner and a round trip. The picker
 * still refreshes itself from `/api/availability` whenever something changes.
 */
export default async function AppointmentPage() {
  const store = await cookies();
  const session = readSchedulingSession(store.get(SCHEDULING_COOKIE)?.value);
  if (!session) redirect("/schedule");

  const job = await loadTenantJob(session.jobId);
  if (!job) redirect("/schedule?problem=1");

  const product = productFor(job.productId);
  const open = tenantsMayChooseTimes();

  /*
    The job's own appointment is excluded, so a tenant who is changing their
    mind is not blocked by the reservation they already hold.
  */
  const availability = open
    ? await loadAvailability({ productId: job.productId, ownJobId: job.jobId })
    : null;

  /*
    The cutoff the picker filters on. Resolved here so the tenant's first view
    already excludes times that miss it — but this is a courtesy, not the
    enforcement: `confirmTenantAppointment` re-reads both dates and decides for
    itself. See `lib/scheduling/deadline.ts`.
  */
  const { deadline } = await fetchJobDeadline(job.jobId, bookingConfig.timeZone);

  const booked = job.appointmentStart?.toLocaleString("en-GB", { timeZone: bookingConfig.timeZone, dateStyle: "full", timeStyle: "short" }) ?? null;

  return (
    <main className="mx-auto max-w-2xl px-4 py-8">
      <h1 className="text-2xl font-extrabold text-navy-900">
        {includesGasSafetyRecord(job.productId)
          ? "Book your gas safety appointment"
          : "Book your appointment"}
      </h1>
      {booked && (
        <div role="status" className="mt-4 rounded-2xl border-2 border-trust-600 bg-trust-50 p-5">
          <p className="text-sm font-bold text-navy-900">You are already booked</p>
          <p className="mt-1 text-lg font-extrabold text-navy-900">{booked}</p>
          <p className="mt-1 text-sm text-navy-800">You do not need to do anything. To change it, {open ? "choose a new time below" : "call or WhatsApp us"}.</p>
        </div>
      )}
      <p className="mt-2 text-sm leading-relaxed text-navy-700">
        {job.requestedBy
          ? `${job.requestedBy} has asked us to visit your home.`
          : "We have been asked to visit your home."}{" "}
        {booked ? "" : `No appointment is booked yet. ${open ? "Choose a time that suits you and confirm it." : ""}`}
      </p>

      <div className="mt-5 rounded-2xl border-2 border-navy-200 bg-white p-5">
        <dl className="grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-xs font-bold uppercase tracking-wide text-navy-600">
              Property
            </dt>
            <dd className="mt-0.5 text-sm font-bold text-navy-900">
              {job.address}
            </dd>
            <dd className="text-xs text-navy-600">{job.postcode}</dd>
          </div>
          <div>
            <dt className="text-xs font-bold uppercase tracking-wide text-navy-600">
              Appointment
            </dt>
            <dd className="mt-0.5 text-sm text-navy-900">{product.name}</dd>
            <dd className="text-xs text-navy-600">
              About {product.durationMinutes} minutes
            </dd>
          </div>
        </dl>
        {/*
          No price, ever. The tenant is not paying, and showing them what their
          landlord's agent is charged would be nobody's business but the
          agency's.
        */}
        <p className="mt-4 border-t-2 border-navy-100 pt-3 text-xs text-navy-600">
          Reference {job.reference}. There is nothing for you to pay.
        </p>
      </div>

      {!availability ? (
        <div className="mt-5 rounded-2xl border-2 border-flame-500 bg-white p-5">
          <h2 className="text-lg font-extrabold text-navy-900">Call or WhatsApp us to agree a time</h2>
          <p className="mt-1 text-sm text-navy-800">Times cannot be chosen online at the moment. Quote {job.reference}.</p>
          <a href={business.phoneHref} className="mt-4 flex min-h-12 items-center justify-center rounded-xl bg-flame-500 px-5 text-base font-bold text-navy-900">Call {business.phoneDisplay}</a>
        </div>
      ) : (
      <TenantScheduler
        /* The two facts the picker needs. The whole product would put its price in the page. */
        product={{ id: product.id, durationMinutes: product.durationMinutes }}
        phone={business.phoneDisplay}
        existingStart={job.appointmentStart?.toISOString() ?? null}
        initialDays={availability.status === "ok" ? availability.days : null}
        deadline={toNotice(deadline)}
        deadlineOverdue={isDeadlinePast(deadline, new Date())}
      />
      )}
    </main>
  );
}
