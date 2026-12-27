"use client";

import { business, cancellationPolicy, cp12 } from "@/lib/business";
import { emailNotice } from "@/lib/booking/confirmation-notice";

export type ConfirmedBooking = {
  reference: string;
  /** The service booked, named by the server. */
  productName: string;
  dateLabel: string;
  startLabel: string;
  endLabel: string;
  propertyAddress: string;
  postcode: string;
  priceTotal: number;
  priceDisplay: string;
  contactPhone: string;
  customerEmail: string;
  emailSent: boolean;
};

export function Confirmation({ booking }: { booking: ConfirmedBooking }) {
  const notice = emailNotice(booking);

  return (
    <section aria-labelledby="booking-confirmed" role="status">
      <div className="rounded-2xl border-2 border-trust-600 bg-trust-50 p-[min(1.5rem,7.5vw)] text-center max-[17rem]:px-0 sm:p-8">
        <p
          aria-hidden="true"
          className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-trust-600 text-3xl text-white"
        >
          ✓
        </p>
        <h2
          id="booking-confirmed"
          className="mt-4 text-3xl font-extrabold text-navy-900"
        >
          You&rsquo;re booked
        </h2>
        <p className="mt-2 text-base text-navy-800">
          Your appointment is confirmed and in the engineer&rsquo;s diary.
        </p>
      </div>

      {/*
        Informational, not a warning. Real testing showed the first email can
        land in Junk, and the email carries the appointment time and booking
        reference — so this needs to be noticed, without competing with the
        green success state above it.
      */}
      {notice.kind === "sent" && (
        <section
          aria-labelledby="confirmation-email-sent"
          className="mt-4 rounded-2xl border-2 border-navy-200 bg-navy-50 p-[min(1.25rem,6.25vw)] sm:p-6"
        >
          <div className="flex items-start gap-3 max-[17rem]:flex-col">
            <span
              aria-hidden="true"
              className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy-800 text-base text-white"
            >
              ✉
            </span>
            <div className="min-w-0 max-[17rem]:w-full">
              <h3
                id="confirmation-email-sent"
                className="text-sm font-bold uppercase tracking-wide text-navy-700"
              >
                {notice.heading}
              </h3>
              <p className="mt-2 text-sm text-navy-800">{notice.intro}</p>
              <p className="mt-1 break-words text-base font-extrabold text-navy-900">
                {notice.email}
              </p>
              <p className="mt-3 text-base font-bold text-navy-900">
                {notice.spamAdvice}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-navy-700">
                {notice.keepAdvice}
              </p>
            </div>
          </div>
        </section>
      )}

      {/*
        The appointment exists either way. An email problem is shown as an
        amber note, never as a red failure state, so nobody thinks the booking
        did not go through.
      */}
      {notice.kind === "failed" && (
        <div className="mt-4 rounded-2xl border-2 border-flame-500 bg-flame-400/15 p-[min(1.25rem,6.25vw)]">
          <p className="text-sm font-bold text-navy-900">{notice.heading}</p>
          <p className="mt-1 text-sm leading-relaxed text-navy-800">
            {notice.body}
          </p>
        </div>
      )}

      <div className="mt-5 rounded-2xl border border-navy-100 bg-white p-[min(1.5rem,7.5vw)]">
        <dl className="space-y-4">
          <div>
            <dt className="text-sm font-semibold text-navy-600">When</dt>
            <dd className="text-lg font-extrabold text-navy-900">
              {booking.dateLabel}
            </dd>
            <dd className="text-base font-bold text-navy-800">
              {booking.startLabel} – {booking.endLabel}
            </dd>
          </div>
          <div>
            <dt className="text-sm font-semibold text-navy-600">Where</dt>
            {/*
              `propertyAddress` is the canonical formatted address and already
              ends with the postcode. Appending `postcode` printed it twice —
              "24 Example Road, Wolverhampton, WV1 1AA, WV1 1AA" — which only
              showed up on a real confirmation.
            */}
            <dd className="text-base font-bold text-navy-900">
              {booking.propertyAddress}
            </dd>
          </div>
          <div>
            <dt className="text-sm font-semibold text-navy-600">Service</dt>
            <dd className="text-base font-bold text-navy-900">
              {booking.productName}
            </dd>
          </div>
          <div>
            <dt className="text-sm font-semibold text-navy-600">Price</dt>
            <dd className="text-base font-bold text-navy-900">
              £{booking.priceTotal} total — {cp12.payment.toLowerCase()}
            </dd>
          </div>
          <div>
            <dt className="text-sm font-semibold text-navy-600">
              Booking reference
            </dt>
            <dd className="text-base font-extrabold tracking-wider text-navy-900">
              {booking.reference}
            </dd>
          </div>
        </dl>

        <div className="mt-6 border-t border-navy-100 pt-5 text-sm leading-relaxed text-navy-800">
          <p className="font-bold text-navy-900">What happens next</p>
          <ul className="mt-2 space-y-2">
            <li>
              Someone aged 18 or over needs to be at the property to let the
              engineer in and give access to the boiler, meter and appliances.
            </li>
            <li>
              {cp12.certificateDelivery}.
            </li>
            <li>
              {booking.emailSent
                ? "Keep the confirmation email for your records, or note the details above."
                : "Please note these details down, as we could not email them to you."}
            </li>
          </ul>
        </div>

        <div className="mt-6 rounded-xl bg-navy-50 p-[min(1.25rem,6.25vw)]">
          <p className="text-sm font-bold text-navy-900">
            Need to change or cancel?
          </p>
          <p className="mt-1 text-sm leading-relaxed text-navy-800">
            {cancellationPolicy.cancelSummary} {cancellationPolicy.noticeRequest}{" "}
            Your confirmation email also sets out your statutory right to cancel
            within 14 days and how to use it.
          </p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <a
              href={business.phoneHref}
              data-analytics-id="confirmation-call"
              className="rounded-xl bg-navy-800 px-[min(1.5rem,7.5vw)] py-3 text-center text-sm font-bold text-white hover:bg-navy-900"
            >
              Call {business.phoneDisplay}
            </a>
            <a
              href={business.whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              data-analytics-id="confirmation-whatsapp"
              className="rounded-xl border-2 border-trust-600 px-[min(1.5rem,7.5vw)] py-3 text-center text-sm font-bold text-trust-600"
            >
              WhatsApp us
            </a>
          </div>
        </div>

        <p className="mt-4 text-center text-xs text-navy-500">
          Quote {booking.reference} if you contact us about this appointment.
        </p>
      </div>
    </section>
  );
}
