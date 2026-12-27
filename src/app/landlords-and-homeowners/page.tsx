import type { Metadata } from "next";
import Link from "next/link";

import { LandlordChoice } from "@/components/LandlordChoice";
import { AfterBooking } from "@/components/AfterBooking";
import { AreasCovered } from "@/components/AreasCovered";
import { BookPanel } from "@/components/BookPanel";
import { CTABand } from "@/components/CTABand";
import { FAQ } from "@/components/FAQ";
import { PricingCards } from "@/components/PricingCards";
import { Band, Heading, Hero, requireB2B } from "@/components/b2b/parts";
import { cp12 } from "@/lib/business";
import { pageOpenGraph } from "@/lib/metadata";
import { JsonLd, breadcrumbSchema, serviceSchema } from "@/lib/schema";

export const metadata: Metadata = {
  title: "Prices for homeowners and private landlords",
  description:
    "Book a fixed-price gas safety certificate or annual boiler service online in Wolverhampton. Pay after completion, digital certificate by email.",
  alternates: { canonical: "/landlords-and-homeowners" },
  openGraph: pageOpenGraph("/landlords-and-homeowners"),
};

export default function LandlordsPage() {
  requireB2B();
  return (
    <>
      <Hero
        eyebrow="Homeowners and private landlords"
        title="One visit, one fixed price"
        lede={`A gas safety check, a boiler service, or both together. Pick a time online and pay when the work is done.`}
        aside={<BookPanel idPrefix="landlords" heading="Choose what you need" />}
      />

      <Band>
        <LandlordChoice chooseHref="/book" idPrefix="landlords" />
        <Heading title="What happens after you book" />
        <div className="mt-12">
          <AfterBooking idPrefix="landlords" />
        </div>
      </Band>

      <section id="prices" className="bg-navy-50 py-16 sm:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Heading
            title="Prices, and what they cover"
            lede={`Landlords need a gas safety check every 12 months. Homeowners do not have to have one, though many do. The certificate covers ${cp12.includes}.`}
          />
          <div className="mt-10">
            <PricingCards />
          </div>
          <p className="mt-8 text-base">
            <Link href="/gas-safety-certificate-wolverhampton" className="py-1 font-bold text-flame-700 underline underline-offset-4">
              What a gas safety certificate is, and what gets checked
            </Link>
          </p>
        </div>
      </section>

      <Band>
        <h2 className="text-center text-3xl font-extrabold tracking-tight text-navy-900 sm:text-4xl">Areas we cover</h2>
        <div className="mt-6"><AreasCovered /></div>
        <h2 className="mt-20 text-center text-3xl font-extrabold tracking-tight text-navy-900 sm:text-4xl">Common questions</h2>
        <div className="mt-8"><FAQ /></div>
      </Band>

      <Band tone="tint" narrow>
        <Heading
          title="Managing several properties?"
          lede="Talk to us about arranging the work together, rather than booking one property at a time."
        />
        <p className="mt-5 text-base">
          <Link href="/letting-agents" className="py-1 font-bold text-flame-700 underline underline-offset-4">How we work with letting agents and portfolio landlords</Link>
        </p>
      </Band>
      <CTABand heading="Ready to choose a time?" />

      <JsonLd data={serviceSchema} />
      <JsonLd
        data={breadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "Homeowners and landlords", path: "/landlords-and-homeowners" },
        ])}
      />
    </>
  );
}
