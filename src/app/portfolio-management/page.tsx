import type { Metadata } from "next";
import Link from "next/link";

import { Availability, Band, Cards, DemoCta, Heading, Hero, PrimaryActions, Screenshot, requireB2B } from "@/components/b2b/parts";
import { pageOpenGraph } from "@/lib/metadata";

export const metadata: Metadata = {
  title: "Portfolio management for gas safety",
  description:
    "One place for your properties, landlords, certificates, invoices and upcoming renewals, backed by the engineers who carry out the work.",
  alternates: { canonical: "/portfolio-management" },
  openGraph: pageOpenGraph("/portfolio-management"),
};

const FEATURES = [
  { title: "Centralised property portfolio", body: "Every property with its landlord, tenant, occupancy and certificate history on one page. Each agency sees only its own records." },
  { title: "Upcoming renewals", body: "Overdue, due within a range you choose, and properties with no date on file, with work already in hand shown beside each." },
  { title: "Inspection scheduling", body: "Request work for a property and see the price first. Tenants choose their own appointment, or access is arranged for you." },
  { title: "Job progress tracking", body: "Plain status words that say what happens next, from request received to completed." },
  { title: "Digital certificates", body: "The released certificate sits on the job. BSCJ reviews it before release, so what reaches you has been read." },
  { title: "Centralised invoices", body: "Each invoice is kept against its job, with its status visible to your team." },
] as const;

export default function PortfolioManagementPage() {
  requireB2B();
  return (
    <>
      <Hero
        eyebrow="Portfolio management"
        title="One portal for the gas safety side of your portfolio"
        lede="Properties, landlords, upcoming renewals, jobs, certificates and invoices together, with the engineering done by the same business."
      >
        <PrimaryActions />
      </Hero>

      <Band>
        <Heading title="What the portal does" />
        <Cards items={FEATURES} />
      </Band>

      <Band tone="tint">
        <div className="grid gap-8 lg:grid-cols-2">
          <Screenshot
            src="/demo/renewals-desktop.jpg"
            alt="The renewals view of the BSCJ agency portal, with overdue and upcoming gas safety renewals for a fictional demonstration agency"
            caption="Renewals, from the demonstration environment. Fictional agency and data."
          />
          <Screenshot
            src="/demo/jobs-desktop.jpg"
            alt="The jobs list of the BSCJ agency portal showing job progress for a fictional demonstration agency"
            caption="Job progress, from the demonstration environment. Fictional agency and data."
          />
        </div>
      </Band>

      <Band>
        <Heading
          title="Set up once, from the spreadsheet you already have"
          lede="Send the export you produce today. We read it with you once and record how your columns are understood. Later uploads show a row-by-row preview, and nothing is saved or booked until you confirm."
        />
        <p className="mt-4 text-sm text-navy-800">
          See <Link href="/how-it-works" className="font-bold text-flame-700 underline underline-offset-4">how BSCJ works</Link> for the full sequence.
        </p>
      </Band>

      <Band tone="tint">
        <Heading
          title="What is available, and what is not yet"
          lede="We only describe what exists. This is the position today."
        />
        <Availability />
      </Band>

      <DemoCta />
    </>
  );
}
