import Link from "next/link";

import { AfterBooking } from "@/components/AfterBooking";
import { AreasCovered } from "@/components/AreasCovered";
import { business } from "@/lib/business";
import { JsonLd, serviceSchema } from "@/lib/schema";

import { Band, Cards, Heading, Hero, PrimaryActions, Screenshot, TrustStrip, WhoDoesWhat } from "./parts";
import { PrivateBooking } from "./PrivateBooking";

/**
 * The homepage: agency-led, with the private customer's booking first in the
 * page. On a phone that is the first thing under the header; on a wide screen
 * it is a single row above the agency headline and the dashboard.
 */
const AGENCY = [
  { title: "We contact your tenants", body: "BSCJ contacts the tenant and arranges the appointment. Where a property is empty, we agree access with you." },
  { title: "One point of contact", body: "One business to call about gas safety across the properties you manage, from the first request to the certificate." },
  { title: "Start with the list you have", body: "Send the property list you already export. There is no supplier template to fill in first, and sending it does not book anything." },
] as const;

const PORTAL = [
  "Overdue and upcoming renewals across a portfolio",
  "Job progress, from the first request to the completed visit",
  "Certificates reviewed by BSCJ before they are released to the agency",
  "Invoices kept against the job they belong to",
] as const;

const link = "py-1 font-bold text-flame-700 underline underline-offset-4";

export function HomeB2B() {
  return (
    <>
      <Hero
        lead={<PrivateBooking />}
        eyebrow="For agencies, property managers and landlords"
        title="Your entire property portfolio. One gas safety solution."
        accentSecondSentence
        lede="BSCJ arranges gas safety inspections and boiler servicing for managed properties, with one accountable business looking after the work and the paperwork. We can also show you the portfolio platform we have built for agencies."
        aside={
          <Screenshot
            src="/demo/dashboard-desktop.jpg"
            alt="The BSCJ agency dashboard showing overdue and upcoming renewals and job activity for a fictional demonstration agency"
            caption="The agency dashboard, from the BSCJ demonstration environment. The agency, properties and tenants are fictional."
            priority
            tone="dark"
            height="max-h-[26rem] sm:max-h-[32rem]"
          />
        }
      >
        <PrimaryActions />
      </Hero>

      <TrustStrip />

      <Band>
        <Heading
          title="For letting agents: the work, the tenants and the paperwork"
          lede="Gas safety checks and boiler servicing you can arrange with us today, for one managed property or many. Portfolio pricing is agreed with you directly."
        />
        <Cards items={AGENCY} />
        <p className="mt-8 flex flex-wrap gap-x-7 gap-y-2 text-base">
          <Link href="/letting-agents" className={link}>For letting agents</Link>
          <Link href="/how-it-works" className={link}>How it works, step by step</Link>
          <Link href="/commercial-enquiries" className={link}>Talk about your portfolio</Link>
        </p>
      </Band>

      <Band tone="tint">
        <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-2">
          <div>
            <Heading
              title="Portfolio tools we can show you"
              lede="We have built a portal for agencies, which we open by arrangement. You do not need it to ask us for work. In a demonstration you will see:"
            />
            <ul className="mt-8 space-y-4 text-base leading-relaxed text-navy-800">
              {PORTAL.map((item) => (
                <li key={item} className="flex gap-3">
                  <span aria-hidden="true" className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-trust-50 text-xs font-bold text-trust-600">✓</span>
                  {item}
                </li>
              ))}
            </ul>
            <p className="mt-6 text-base">
              <Link href="/portfolio-management" className={link}>See what the portal does</Link>
            </p>
          </div>
          <Screenshot
            src="/demo/renewals-desktop.jpg"
            alt="The renewals view of the BSCJ agency portal, with overdue and upcoming gas safety renewals for a fictional demonstration agency"
            caption="Renewals, from the demonstration environment. Fictional agency and data."
          />
        </div>
      </Band>

      <Band>
        <Heading title="Booking for yourself? What happens next" lede="Homeowners and private landlords choose a time online, and it is confirmed there and then. This is the rest of it." />
        <div className="mt-12">
          <AfterBooking idPrefix="home" />
        </div>
        <p className="mt-8 flex flex-wrap gap-x-7 gap-y-2 text-base">
          <Link href="/landlords-and-homeowners" className={link}>Prices and what they cover</Link>
          <Link href="/gas-safety-and-boiler-servicing" className={link}>Boiler servicing</Link>
          <Link href="/gas-safety-certificate-wolverhampton" className={link}>Gas safety certificates explained</Link>
        </p>
      </Band>

      <Band tone="tint">
        <Heading
          title="Who you deal with"
          lede="You deal with BSCJ. We coordinate your gas safety inspections and boiler servicing, with work carried out by Gas Safe registered engineers."
        />
        <WhoDoesWhat />
      </Band>

      <section id="areas" className="py-16 sm:py-24">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="text-center text-3xl font-extrabold tracking-tight text-navy-900 sm:text-4xl">Areas we cover</h2>
          <div className="mt-6"><AreasCovered /></div>
        </div>
      </section>

      <section className="premium-hero relative -mb-20 overflow-hidden py-16 sm:py-24">
        <div className="premium-grid pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="relative mx-auto grid max-w-6xl grid-cols-1 gap-10 px-4 sm:px-6 md:grid-cols-2 md:gap-0 md:divide-x md:divide-white/20">
          <div className="md:pr-12">
            <h2 className="text-balance text-3xl font-extrabold leading-tight tracking-tight text-white sm:text-4xl">Booking for yourself?</h2>
            <p className="mt-3 text-base leading-relaxed text-navy-100 sm:text-lg">See the free times and choose one. Nothing to pay now.</p>
            <Link href="/book" data-analytics-id="home-cta-book" className="mt-6 inline-flex min-h-14 items-center justify-center rounded-xl bg-flame-500 px-7 py-3 text-center text-base font-bold text-navy-900 transition-colors hover:bg-flame-400">
              Book a gas safety check
            </Link>
          </div>
          <div className="md:pl-12">
            <h2 className="text-balance text-3xl font-extrabold leading-tight tracking-tight text-white sm:text-4xl">Managing properties?</h2>
            <p className="mt-3 text-base leading-relaxed text-navy-100 sm:text-lg">Tell us what you manage and how gas safety is handled today.</p>
            <div className="action-row mt-6 flex flex-col items-start gap-3 sm:flex-row sm:flex-wrap">
              <Link href="/commercial-enquiries" data-analytics-id="home-cta-agencies" className="inline-flex min-h-14 items-center justify-center rounded-xl border-2 border-white/70 px-7 py-3 text-center text-base font-bold text-white transition-colors hover:bg-white hover:text-navy-900">
                Talk to us about your portfolio
              </Link>
              <a href={business.phoneHref} data-analytics-id="home-cta-call" className="inline-flex min-h-14 items-center px-2 text-base font-bold text-white underline underline-offset-4 hover:text-flame-400">
                Call {business.phoneDisplay}
              </a>
            </div>
          </div>
        </div>
      </section>

      <JsonLd data={serviceSchema} />
    </>
  );
}
