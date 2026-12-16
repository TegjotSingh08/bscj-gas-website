import Link from "next/link";

import { Band, Cards, DemoCta, Heading, Hero, PrimaryActions, Screenshot, WhoDoesWhat } from "./parts";

const BENEFITS = [
  { title: "Convenience", body: "One supplier, one portal and one point of contact for gas safety across every property you manage." },
  { title: "Flexible service arrangements", body: "Per-job requests today, with monthly consolidated invoicing available by agreement. Arrangements are set around how your lettings team works." },
  { title: "Less administration", body: "No retyping into supplier templates. Send the export you already produce and we set it up with you once." },
  { title: "Simpler tenant appointments", body: "The tenant chooses their own appointment from a private link, against real availability. Where a property is empty, access is arranged for you." },
  { title: "Centralised portfolios", body: "Properties, landlords, tenants, certificates and history in one place, with each agency seeing only its own records." },
  { title: "Renewals in view", body: "Overdue, due soon and no date on file, from the certificate itself rather than a diary entry." },
] as const;

const TRUST = [
  { title: "Gas Safe registered engineers", body: "Work carried out by Gas Safe registered engineers." },
  { title: "Published fixed prices", body: "Clear prices for individual bookings, agreed directly for portfolios." },
  { title: "Reviewed before release", body: "Every certificate checked by BSCJ before you see it." },
  { title: "One accountable business", body: "One point of contact for the work and the paperwork." },
] as const;

const PORTAL = [
  "Inspection scheduling and job progress, from request to completed visit",
  "Digital certificates, released only after BSCJ has reviewed them",
  "Invoices kept against the job they belong to",
  "Portfolio pricing agreed with you directly, alongside our published fixed prices",
] as const;

export function HomeB2B() {
  return (
    <>
      <Hero
        eyebrow="For agencies, property managers and landlords"
        title="Your entire property portfolio. One gas safety solution."
        accentSecondSentence
        lede="BSCJ combines gas safety inspections and boiler servicing with a dedicated portfolio management platform, so the engineering and the paperwork are handled by one accountable business."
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
        <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3 text-sm text-navy-200">
          <Link
            href="/book"
            data-analytics-id="home-book-certificate"
            className="inline-flex items-center gap-2 rounded-lg border border-white/25 px-4 py-2 font-bold text-white transition hover:border-white/60 hover:bg-white/10"
          >
            Book a certificate
          </Link>
          <span>
            Booking for your own home or rental?{" "}
            <Link href="/landlords-and-homeowners" className="font-semibold text-white underline underline-offset-4">
              Individual landlords and homeowners start here
            </Link>
          </span>
        </div>
      </Hero>

      <section aria-label="What you can rely on" className="border-b border-navy-100 bg-white">
        <ul className="mx-auto grid max-w-7xl gap-px px-4 py-2 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
          {TRUST.map((item) => (
            <li key={item.title} className="flex items-start gap-3 px-2 py-5 lg:px-5">
              <span aria-hidden="true" className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-trust-50 text-xs font-bold text-trust-600">✓</span>
              <span>
                <span className="block text-sm font-bold text-navy-900">{item.title}</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-navy-700">{item.body}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <Band>
        <Heading
          title="Real engineering, run through a real platform"
          lede="Most compliance software leaves the work to someone else, and most engineers leave you the admin. BSCJ does both: gas safety and boiler servicing carried out properly, and the portfolio tools that make them easy to manage."
        />
        <Cards items={BENEFITS} />
      </Band>

      <Band tone="tint">
        <div className="grid items-center gap-10 lg:grid-cols-2">
          <div>
            <Heading
              title="The portal is the mechanism, not the product"
              lede="What you are buying is certificates completed on time and a lettings team that stops chasing. The portal is how that stays visible."
            />
            <ul className="mt-8 space-y-4 text-base leading-relaxed text-navy-800">
              {PORTAL.map((item) => (
                <li key={item} className="flex gap-2">
                  <span aria-hidden="true" className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-trust-50 text-xs font-bold text-trust-600">✓</span>
                  {item}
                </li>
              ))}
            </ul>
            <p className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-sm font-bold">
              <Link href="/portfolio-management" className="text-flame-700 underline underline-offset-4">Portfolio management →</Link>
              <Link href="/how-it-works" className="text-flame-700 underline underline-offset-4">How BSCJ works →</Link>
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
        <Heading
          title="Who you deal with"
          lede="You deal with BSCJ. We coordinate your gas safety inspections and boiler servicing, with work carried out by Gas Safe registered engineers."
        />
        <WhoDoesWhat />
      </Band>

      <Band tone="tint" narrow>
        <Heading title="Individual landlords and homeowners" lede="You do not need a portfolio to use BSCJ. Gas safety certificates and annual boiler services can still be booked online at fixed prices, with a confirmation email and a digital certificate the same day." />
        <p className="mt-6">
          <Link href="/book" className="inline-block rounded-xl bg-navy-900 px-7 py-3.5 text-sm font-bold text-white shadow-lg transition hover:-translate-y-0.5 hover:bg-navy-800">Book online</Link>
          <Link href="/gas-safety-certificate-wolverhampton" className="ml-4 text-sm font-bold text-flame-700 underline underline-offset-4">Gas safety certificates in Wolverhampton</Link>
        </p>
      </Band>

      <DemoCta />
    </>
  );
}
