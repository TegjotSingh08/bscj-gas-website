import type { Metadata } from "next";
import Link from "next/link";

import { PricingCards } from "@/components/PricingCards";
import { Band, DemoCta, Heading, Hero, WhoDoesWhat, requireB2B } from "@/components/b2b/parts";
import { pageOpenGraph } from "@/lib/metadata";

export const metadata: Metadata = {
  title: "Gas safety inspections and boiler servicing",
  description:
    "Landlord gas safety inspections (CP12) and annual boiler servicing, delivered by a Gas Safe registered engineer and managed through the BSCJ portal.",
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
        lede="Two services, one fixed price for each, carried out by a Gas Safe registered engineer and tracked in the same portal."
      />
      <Band narrow>
        <Heading
          title="Published prices for individual bookings"
          lede="These fixed totals apply to any booking made online. Portfolio pricing for agencies is agreed directly with you and is not listed here."
        />
      </Band>
      <PricingCards />
      <Band tone="tint" narrow>
        <Heading
          title="Annual boiler service"
          lede="Offered as an annual boiler service at a fixed price, alone or with the gas safety certificate. We do not publish a list of what the service includes."
        />
        <p className="mt-4 text-sm text-navy-800">
          Repairs, replacement parts and remedial work are separate and are agreed with you before they are carried out. See{" "}
          <Link href="/terms" className="font-bold text-flame-700 underline underline-offset-4">our terms</Link>.
        </p>
      </Band>
      <Band>
        <Heading title="Who carries out the work" />
        <WhoDoesWhat />
      </Band>
      <DemoCta />
    </>
  );
}
