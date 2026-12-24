import type { Metadata } from "next";
import Link from "next/link";

import { pageOpenGraph } from "@/lib/metadata";
import { AreasCovered } from "@/components/AreasCovered";
import { Band, Cards, DemoCta, Heading, Hero, TrustStrip, requireB2B } from "@/components/b2b/parts";
import { boilerService, boilerServiceBundle, business, cp12 } from "@/lib/business";
import { JsonLd, breadcrumbSchema } from "@/lib/schema";

/**
 * The page for letting agents and portfolio landlords.
 *
 * **It separates what an agency can arrange today from what BSCJ can show
 * them.** The gas work is available now, arranged by phone, WhatsApp or email.
 * The portal is described only as a demonstration, because no agency account is
 * open to the public and this release contains no portal at all.
 *
 * Publication is a real switch — `BSCJ_AGENCY_PAGE`, absent by default — and
 * the route answers 404 without it. `noindex` would only be a request to search
 * engines, not an access control.
 *
 * What is deliberately absent, because none of it is true or agreed yet:
 *
 * - **No agency pricing.** The page gives the published fixed prices and says
 *   that portfolio terms are a conversation.
 * - **No compliance guarantee.** The legal duty stays with the landlord.
 * - **No customer numbers, agency names or reviews.**
 * - **No claim of automatic reminders, monthly billing or online payment.**
 * - **No sign-in link.** Agency access is explained on /agency-login.
 */

/*
  Evaluated when the site is built, like the homepage and navigation it sits
  beside, so they cannot disagree. Publishing is the variable plus a redeploy.
*/

export const metadata: Metadata = {
  title: "Estate agencies and property managers — gas safety, managed",
  description: "CP12 certificates and boiler servicing for letting agents and portfolio landlords in Wolverhampton, with appointments arranged and one point of contact.",
  alternates: { canonical: "/letting-agents" },
  openGraph: pageOpenGraph("/letting-agents"),
  /*
    Reaching this metadata at all means the page is published (the gate below
    404s otherwise), so it is indexable and listed in the sitemap.
  */
};

const SERVICES = [
  { title: "Gas safety certificates", body: "Landlord gas safety inspections (CP12) for the properties you manage, carried out by a Gas Safe registered engineer." },
  { title: "Annual boiler servicing", body: "On its own, or in the same visit as the gas safety certificate." },
  { title: "Appointments arranged for you", body: "BSCJ contacts the tenant and arranges the appointment. If a property is empty, or you would rather arrange access yourself, we agree keys or an access code with you." },
  { title: "Digital certificates", body: `${cp12.certificateDelivery}.` },
] as const;

const PRICES = [
  { price: cp12.priceDisplay, name: "Gas Safety Certificate (CP12)", detail: `Covers ${cp12.includes}.` },
  { price: boilerService.priceDisplay, name: "Annual Boiler Service", detail: "One boiler, fixed price." },
  { price: boilerServiceBundle.priceDisplay, name: "CP12 + Annual Boiler Service", detail: "Both in one visit." },
] as const;

const CAREFUL = [
  { title: "The legal duty stays with the landlord", body: "We carry out the work and record it. The gas safety obligation under the regulations belongs to the landlord, and nothing we do transfers it." },
  { title: "Nothing is booked without you asking", body: "Sending us a property list does not raise jobs, contact tenants or cost anything. Work happens when you request it." },
  { title: "Tenants hear from us about their appointment", body: "BSCJ contacts the tenant about the work you asked for. We do not market to them. An adult still needs to be there to let the engineer in, unless other access is agreed." },
] as const;

const secondary =
  "rounded-xl border border-white/25 bg-white/5 px-8 py-4 text-center text-base font-bold text-white backdrop-blur transition hover:border-white/60 hover:bg-white/10";

export default function LettingAgentsPage() {
  /* Not published means not served: the same 404 an unknown route gives. */
  requireB2B();

  return (
    <>
      <JsonLd
        data={breadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "Letting agents", path: "/letting-agents" },
        ])}
      />

      <Hero
        eyebrow="For letting agents and portfolio landlords"
        title="Your gas safety certificates, managed properly"
        lede="Tell us which properties you manage and what needs doing. We arrange the appointments, a Gas Safe registered engineer carries out the work, and you deal with one business throughout."
      >
        <div className="action-row mt-10 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <Link
            href="/request-a-demo"
            data-analytics-id="agents-demo"
            className="rounded-xl bg-flame-500 px-8 py-4 text-center text-base font-bold text-navy-900 shadow-[0_10px_30px_-8px_rgba(247,141,9,0.7)] transition hover:-translate-y-0.5 hover:bg-flame-400"
          >
            Request a demonstration
          </Link>
          <a href={business.phoneHref} data-analytics-id="agents-call" className={secondary}>
            Call {business.phoneDisplay}
          </a>
          <a
            href={business.whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            data-analytics-id="agents-whatsapp"
            className={secondary}
          >
            WhatsApp us
          </a>
        </div>
        <p className="mt-6 text-sm text-navy-200">
          Or email{" "}
          <a
            href={`mailto:${business.emailGeneral}`}
            data-analytics-id="agents-email"
            className="font-semibold text-white underline underline-offset-4"
          >
            {business.emailGeneral}
          </a>{" "}
          and tell us how you handle gas safety today.
        </p>
      </Hero>

      <TrustStrip />

      <Band>
        <Heading
          title="What you can arrange with us today"
          lede="Start with one property or several. You do not need an account or any new software."
        />
        <Cards items={SERVICES} columns={2} />
      </Band>

      <Band tone="tint" narrow>
        <Heading title="The bit that usually costs you a morning" />
        <p className="mt-6 text-base leading-relaxed text-navy-800">
          Every system exports differently. Addresses in one cell, two name
          columns nobody labelled, dates that could be March or December. Too
          often somebody at your end retypes it into whatever template the
          contractor sent.
        </p>
        <p className="mt-4 text-base leading-relaxed text-navy-800">
          We do it the other way round.{" "}
          <span className="font-bold">
            Send the list you already have, and we will work out with you how to
            read it.
          </span>{" "}
          Where a row is genuinely unclear, such as a flat number that could
          belong to two properties, we ask rather than guess.
        </p>
        <p className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-sm font-bold">
          <Link href="/how-it-works" className="py-1 text-flame-700 underline underline-offset-4">How BSCJ works →</Link>
          <Link href="/portfolio-management" className="py-1 text-flame-700 underline underline-offset-4">See the portfolio portal →</Link>
        </p>
      </Band>

      <Band>
        <Heading
          title="What it costs"
          lede={`Our published fixed prices for individual bookings, with no separate call-out charge. For services that include a certificate, each further appliance is ${cp12.extraApplianceDisplay}.`}
        />
        <ul className="mt-12 grid gap-5 sm:grid-cols-3">
          {PRICES.map((item) => (
            <li
              key={item.name}
              className="rounded-2xl bg-white p-7 shadow-[0_1px_2px_rgba(11,27,48,0.06),0_12px_32px_-12px_rgba(11,27,48,0.18)] ring-1 ring-navy-100"
            >
              <p className="text-4xl font-extrabold tracking-tight text-navy-900">{item.price}</p>
              <h3 className="mt-3 text-base font-bold text-navy-900">{item.name}</h3>
              <p className="mt-1 text-sm leading-relaxed text-navy-700">{item.detail}</p>
            </li>
          ))}
        </ul>
        {/* No agency rate is quoted: none has been agreed or approved. */}
        <p className="mt-8 max-w-3xl text-base leading-relaxed text-navy-800">
          If you manage a number of properties,{" "}
          <Link href="/commercial-enquiries" className="font-bold text-flame-700 underline underline-offset-4">talk to us about terms</Link>.
          We would rather agree something that fits your portfolio than publish
          a number that does not.
        </p>
      </Band>

      <Band tone="tint">
        <Heading title="What we are careful about" />
        <Cards items={CAREFUL} />
        <p className="mt-8 text-sm text-navy-800">
          We use what you send us to arrange the work you ask for.{" "}
          <Link href="/privacy" className="font-bold text-flame-700 underline underline-offset-4">Our privacy notice</Link>{" "}
          sets out the rest.
        </p>
      </Band>

      <Band>
        <AreasCovered />
      </Band>

      <DemoCta
        heading="Tell us about your properties"
        body="One conversation about what you manage and how gas safety is handled today, and a walkthrough of the portal if you would like to see it."
      />
    </>
  );
}
