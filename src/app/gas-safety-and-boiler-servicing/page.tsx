import type { Metadata } from "next";
import Link from "next/link";

import { PricingCards } from "@/components/PricingCards";
import { Band, DemoCta, Heading, Hero, WhoDoesWhat, requireB2B } from "@/components/b2b/parts";
import { pageOpenGraph } from "@/lib/metadata";

export const metadata: Metadata = {
  title: "Gas safety inspections and boiler servicing",
  description:
    "Landlord gas safety inspections (CP12) and annual boiler servicing, carried out by a Gas Safe registered engineer, with fixed published prices for individual bookings.",
  alternates: { canonical: "/gas-safety-and-boiler-servicing" },
  openGraph: pageOpenGraph("/gas-safety-and-boiler-servicing"),
};

export default function ServicesPage() {
  requireB2B();
  return (
    <>
      <Hero
        eyebrow="Services"
        title="Gas safety inspections and boiler servicing"
        lede="Two services, each at a published fixed price, carried out by a Gas Safe registered engineer. Book one property online, or talk to us about several."
      />
      <Band narrow>
        <Heading
          title="Published prices for individual bookings"
          lede="These fixed totals apply to any booking made online. Portfolio pricing for agencies is agreed directly with you and is not listed here."
        />
      </Band>
      <div className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
        <PricingCards />
      </div>
      <Band tone="tint" narrow>
        <Heading
          title="Annual boiler service"
          lede="Available at a fixed price, on its own or with the gas safety certificate. If you have a question about the service, call us before you book."
        />
        <p className="mt-4 text-sm text-navy-800">
          Repairs, replacement parts and remedial work are separate and are agreed with you before they are carried out. See{" "}
          <Link href="/terms" className="font-bold text-flame-700 underline underline-offset-4">our terms</Link>.
        </p>
      </Band>
      <Band>
        <Heading title="Who you deal with" />
        <WhoDoesWhat />
      </Band>
      <DemoCta />
    </>
  );
}
