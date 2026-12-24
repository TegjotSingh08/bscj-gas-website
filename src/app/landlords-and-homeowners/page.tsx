import type { Metadata } from "next";
import Link from "next/link";

import { PricingCards } from "@/components/PricingCards";
import { CTABand } from "@/components/CTABand";
import { Band, Heading, Hero, requireB2B } from "@/components/b2b/parts";
import { pageOpenGraph } from "@/lib/metadata";

export const metadata: Metadata = {
  title: "Landlords and homeowners — book online",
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
        eyebrow="Private landlords and homeowners"
        title="Book your own gas safety certificate or boiler service"
        lede="No account and no portfolio needed. Choose a certificate, a boiler service or both, pick a time online, pay after completion, and receive your digital certificate by email."
      >
        <div className="mt-8">
          <Link href="/book" data-analytics-id="landlords-book" className="inline-block rounded-xl bg-flame-500 px-8 py-4 text-base font-bold text-navy-900 hover:bg-flame-400">
            Book a gas safety check
          </Link>
        </div>
      </Hero>
      <Band narrow>
        <Heading
          title="Fixed prices"
          lede="Each price is a fixed total. See the certificate page for what the inspection covers and the areas we serve."
        />
        <p className="mt-4 text-sm">
          <Link href="/gas-safety-certificate-wolverhampton" className="font-bold text-flame-700 underline underline-offset-4">
            Gas safety certificates in Wolverhampton →
          </Link>
        </p>
      </Band>
      <div className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
        <PricingCards />
      </div>
      <Band tone="tint" narrow>
        <Heading
          title="Managing several properties?"
          lede="Talk to us about arranging the work together rather than booking one property at a time. We can also show you the portal we have built for portfolios."
        />
        <p className="mt-4 text-sm">
          <Link href="/request-a-demo" className="font-bold text-flame-700 underline underline-offset-4">Request a demonstration →</Link>
        </p>
      </Band>
      <CTABand />
    </>
  );
}
