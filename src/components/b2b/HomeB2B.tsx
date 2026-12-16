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
        eyebrow="Gas safety for estate agencies, property managers and landlord portfolios"
        title="Your entire property portfolio. One gas safety solution."
        lede="BSCJ combines gas safety inspections and boiler servicing with a dedicated portfolio management platform, so the engineering and the paperwork are handled by one accountable business."
      >
        <PrimaryActions />
        <p className="mt-4 text-sm text-navy-200">
          <Link
            href="/book"
            data-analytics-id="home-book-certificate"
            className="mr-3 inline-block rounded-lg border-2 border-white/40 px-4 py-2 font-bold text-white hover:border-white"
          >
            Book a certificate
          </Link>
          Booking for your own home or rental?{" "}
          <Link href="/landlords-and-homeowners" className="font-semibold text-white underline underline-offset-4">
            Individual landlords and homeowners start here
          </Link>
          .
        </p>
      </Hero>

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
            <ul className="mt-6 space-y-3 text-sm leading-relaxed text-navy-800">
              {PORTAL.map((item) => (
                <li key={item} className="flex gap-2">
                  <span aria-hidden="true" className="text-trust-600">✓</span>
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
            src="/demo/dashboard-desktop.jpg"
            alt="The BSCJ agency dashboard showing overdue and upcoming renewals and job activity for a fictional demonstration agency"
            caption="The agency dashboard, from the BSCJ demonstration environment. The agency, properties and tenants are fictional."
            priority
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
          <Link href="/book" className="inline-block rounded-xl bg-navy-900 px-6 py-3 text-sm font-bold text-white hover:bg-navy-800">Book online</Link>
          <Link href="/gas-safety-certificate-wolverhampton" className="ml-4 text-sm font-bold text-flame-700 underline underline-offset-4">Gas safety certificates in Wolverhampton</Link>
        </p>
      </Band>

      <DemoCta />
    </>
  );
}
