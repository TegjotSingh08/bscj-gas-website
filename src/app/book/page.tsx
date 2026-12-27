import type { Metadata } from "next";
import { pageOpenGraph } from "@/lib/metadata";
import { LandlordChoice } from "@/components/LandlordChoice";
import { BookingFlow } from "@/components/booking/BookingFlow";
import { TrustRow } from "@/components/TrustRow";
import {
  availability,
  business,
  cancellationPolicy,
  cp12,
} from "@/lib/business";
import { products } from "@/lib/booking/products";
import { JsonLd, breadcrumbSchema, serviceSchema } from "@/lib/schema";

export const metadata: Metadata = {
  title: "Book a Gas Safety Certificate or Boiler Service Online",
  description: `Book a ${cp12.priceDisplay} gas safety certificate (CP12) or a ${products["boiler-service"].priceDisplay} boiler service in Wolverhampton. Pick a slot from the engineer's live calendar — confirmed instantly, ${cp12.payment.toLowerCase()}.`,
  alternates: { canonical: "/book" },
  openGraph: pageOpenGraph("/book"),
};

export default function BookPage() {
  return (
    <>
      {/*
        Transactional, not promotional. Someone who reached /book has already
        decided; the job here is to get them to a date.

        Measured before this change at 320px: the first booking control sat
        912px down — 1.6 screens of hero, prose and trust cards. The compact
        block below is ~180px, and the four trust cards are now one line on a
        phone and the full row from `sm` up.
      */}
      <section className="premium-hero relative overflow-hidden pb-6 pt-6 sm:pb-10 sm:pt-10">
        <div className="premium-grid pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="relative mx-auto max-w-6xl px-4">
          <h1 className="text-balance text-2xl font-extrabold leading-tight tracking-tight text-white sm:text-4xl lg:text-5xl">
            Book a gas safety check or boiler service
          </h1>

          {/*
            Both prices, because both are selectable immediately below. Stating
            only the £45 here would read as the price of whatever you pick.
          */}
          <p className="mt-2 text-base font-bold text-flame-400 sm:mt-4 sm:text-lg">
            {cp12.priceTotalDisplay} · {products["boiler-service"].priceDisplay}{" "}
            boiler service · {products["cp12-boiler-service"].priceDisplay} both
            · {cp12.payment}
          </p>

          {/* The reassurance a phone needs, in one line. */}
          <p className="mt-1.5 text-sm text-navy-100 sm:hidden">
            Gas Safe registered engineer · family-run business ·
            nothing to pay now
          </p>

          <p className="mt-4 hidden max-w-2xl text-lg leading-relaxed text-navy-100 sm:block">
            Choose an available appointment below and it goes straight into the
            engineer&rsquo;s diary — confirmed on the spot, with nothing to pay
            now.
          </p>
        </div>
      </section>

      <section className="hidden border-b border-navy-100 bg-navy-50 py-8 sm:block">
        <div className="mx-auto max-w-6xl px-4">
          <TrustRow />
        </div>
      </section>

      <section className="mx-auto max-w-3xl px-4 py-6 sm:py-12">
        <LandlordChoice chooseHref="#choose-a-time" idPrefix="book" />
        <div id="choose-a-time" className="scroll-mt-24"><BookingFlow /></div>
      </section>

      {/* Kept for phones, below the booking interface rather than ahead of it. */}
      <section className="border-y border-navy-100 bg-navy-50 py-8 sm:hidden">
        <div className="mx-auto max-w-6xl px-4">
          <TrustRow />
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-4 pb-12 pt-8 sm:pb-16">
        <div className="grid grid-cols-1 gap-4 sm:gap-6 md:grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))]">
          <div className="rounded-2xl border border-navy-100 bg-white p-[min(1.5rem,7.5vw)]">
            <h2 className="text-lg font-bold text-navy-900">
              Before you book
            </h2>
            <ul className="mt-3 space-y-2 text-sm leading-relaxed text-navy-800">
              <li>
                Booking a certificate? Count your gas appliances.{" "}
                {cp12.priceDisplay} covers {cp12.includes}; each extra one is{" "}
                {cp12.extraApplianceDisplay}. A boiler service on its own is{" "}
                {products["boiler-service"].priceTotalDisplay} whatever else
                runs on gas.
              </li>
              <li>
                If a tenant will be letting us in, pick a time that suits them.
                You can give us their name and number too.
              </li>
              <li>
                Tell us about parking or access issues so we arrive prepared.
              </li>
            </ul>
          </div>

          <div className="rounded-2xl border border-navy-100 bg-white p-[min(1.5rem,7.5vw)]">
            <h2 className="text-lg font-bold text-navy-900">
              Changing your booking
            </h2>
            <ul className="mt-3 space-y-2 text-sm leading-relaxed text-navy-800">
              <li>{cancellationPolicy.cancelSummary}</li>
              <li>{cancellationPolicy.noticeRequest}</li>
              <li>
                Booking online also gives you a statutory right to cancel within
                14 days — see the{" "}
                {/*
                  New tab, like the one on the review step. This link sits on
                  the booking page, so a customer holding a reservation could
                  tap it mid-booking; navigating away fires the abandonment
                  beacon and releases their slot.
                */}
                <a
                  href="/terms"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-flame-600 underline underline-offset-4"
                >
                  Terms &amp; Conditions
                </a>{" "}
                <span className="text-navy-600">(opens in a new tab)</span>.
              </li>
              <li>
                You can book up to {availability.maximumAdvanceDays} days ahead.
              </li>
            </ul>
          </div>

          <div className="rounded-2xl border border-navy-100 bg-white p-[min(1.5rem,7.5vw)]">
            <h2 className="text-lg font-bold text-navy-900">
              Rather not book online?
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-navy-800">
              No problem — call or message and we will sort it out for you.
            </p>
            <div className="mt-4 flex flex-col gap-2">
              <a
                href={business.phoneHref}
                data-analytics-id="bookpage-call"
                className="rounded-lg bg-navy-800 px-[min(1rem,5vw)] py-3 text-center text-sm font-bold text-white hover:bg-navy-900"
              >
                Call {business.phoneDisplay}
              </a>
              <a
                href={business.whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                data-analytics-id="bookpage-whatsapp"
                className="rounded-lg border-2 border-trust-600 px-[min(1rem,5vw)] py-3 text-center text-sm font-bold text-trust-600"
              >
                WhatsApp us
              </a>
            </div>
          </div>
        </div>
      </section>

      <JsonLd data={serviceSchema} />
      <JsonLd
        data={breadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "Book", path: "/book" },
        ])}
      />
    </>
  );
}
