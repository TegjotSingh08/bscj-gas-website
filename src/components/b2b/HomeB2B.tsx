import Link from "next/link";

import { Band, Cards, DemoCta, Heading, Hero, PrimaryActions, Screenshot, TrustStrip, WhoDoesWhat } from "./parts";

const BENEFITS = [
  { title: "One point of contact", body: "One business to call about gas safety across the properties you manage, from the first request to the certificate." },
  { title: "Flexible service arrangements", body: "Ask for one property at a time, or talk to us about the whole portfolio. Pricing and invoicing are agreed with you directly." },
  { title: "Less administration", body: "Send the property list you already export. There is no supplier template to fill in first." },
  { title: "Simpler tenant appointments", body: "BSCJ contacts the tenant and arranges the appointment. Where a property is empty, we agree access with you." },
  { title: "Centralised portfolios", body: "The BSCJ portal brings properties, landlords, certificates and invoices together. Ask us to show you how." },
  { title: "Renewals in view", body: "In the demonstration, see how overdue, due soon and missing certificate dates appear across a whole portfolio." },
] as const;

const PORTAL = [
  "Overdue and upcoming renewals across a portfolio",
  "Job progress, from the first request to the completed visit",
  "Certificates reviewed by BSCJ before they are released to the agency",
  "Invoices kept against the job they belong to",
] as const;

export function HomeB2B() {
  return (
    <>
      <Hero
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
        {/* The private-customer way in: secondary to the agency actions above, but a box of its own rather than a footnote. */}
        <div className="mt-6 max-w-xl rounded-2xl border border-white/25 bg-white/10 p-4 sm:flex sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-5 sm:gap-y-3 sm:p-5">
          <p className="min-w-0 text-base font-bold text-white">
            Homeowner or landlord?
            <span className="mt-0.5 block text-sm font-medium text-navy-100">
              Fixed prices. No account needed.
            </span>
          </p>
          <Link
            href="/book"
            data-analytics-id="home-book-check"
            className="mt-3 flex min-h-12 items-center justify-center rounded-xl bg-white px-5 py-2 text-center text-base font-bold text-navy-900 transition hover:bg-navy-100 sm:mt-0"
          >
            Book a gas safety check
          </Link>
          <Link
            href="/landlords-and-homeowners"
            className="mt-3 inline-block py-1 text-sm font-semibold text-white underline underline-offset-4 sm:mt-0 sm:w-full"
          >
            Boiler servicing, both together, and prices
          </Link>
        </div>
      </Hero>

      <TrustStrip />

      <Band>
        <Heading
          title="Real engineering, with portfolio tools to match"
          lede="Software does not carry out an inspection, and an inspection on its own does not organise a portfolio. BSCJ brings the two together: gas safety and boiler servicing you can arrange today, and portfolio tools we can show you."
        />
        <Cards items={BENEFITS} />
      </Band>

      <Band tone="tint">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-2">
          <div>
            <Heading
              title="The portal is the mechanism, not the product"
              lede="What matters is that the work is done and the record is easy to find. The portal is how we bring that together for a portfolio. In a demonstration you will see:"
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
              <Link href="/portfolio-management" className="py-1 text-flame-700 underline underline-offset-4">Portfolio management →</Link>
              <Link href="/how-it-works" className="py-1 text-flame-700 underline underline-offset-4">How BSCJ works →</Link>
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
        <Heading title="Individual landlords and homeowners" lede="You do not need a portfolio to use BSCJ. Gas safety certificates and annual boiler services can still be booked online at fixed prices, with a confirmation email and a digital certificate." />
        <p className="mt-6 flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-6">
          <Link href="/book" data-analytics-id="home-individual-book" className="inline-block rounded-xl bg-navy-900 px-7 py-3.5 text-sm font-bold text-white shadow-lg transition hover:-translate-y-0.5 hover:bg-navy-800">Book a gas safety check</Link>
          <Link href="/gas-safety-certificate-wolverhampton" className="py-1 text-sm font-bold text-flame-700 underline underline-offset-4">Gas safety certificates in Wolverhampton</Link>
        </p>
      </Band>

      <DemoCta />
    </>
  );
}
