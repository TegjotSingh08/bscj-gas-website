import type { Metadata } from "next";
import Link from "next/link";

import { Availability, Band, Cards, DemoCta, Heading, Hero, PrimaryActions, Screenshot, requireB2B } from "@/components/b2b/parts";
import { pageOpenGraph } from "@/lib/metadata";

export const metadata: Metadata = {
  title: "Portfolio management for gas safety",
  description:
    "See how the BSCJ portal brings properties, landlords, certificates, invoices and upcoming renewals together, and what you can arrange with us today.",
  alternates: { canonical: "/portfolio-management" },
  openGraph: pageOpenGraph("/portfolio-management"),
};

const FEATURES = [
  { title: "Centralised property portfolio", body: "Every property with its landlord, tenant, occupancy and certificate history on one page. Each agency sees only its own records." },
  { title: "Upcoming renewals", body: "Overdue, due within a range you choose, and properties with no date on file, with work already in hand shown beside each." },
  { title: "Inspection scheduling", body: "Request work for a property and see the price first. Tenants choose a time from a private link, or access is agreed with the agency." },
  { title: "Job progress tracking", body: "Plain status words that say what happens next, from request received to completed." },
  { title: "Digital certificates", body: "The certificate sits on its job, and is reviewed by BSCJ before it is released to the agency." },
  { title: "Centralised invoices", body: "Each invoice is kept against its job, with its status shown beside it." },
] as const;

export default function PortfolioManagementPage() {
  requireB2B();
  return (
    <>
      <Hero
        eyebrow="Portfolio management"
        title="One place for the gas safety side of your portfolio"
        lede="See how the BSCJ portal brings properties, landlords, renewals, jobs, certificates and invoices together. We will walk you through it, and arrange the gas safety work itself."
      >
        <PrimaryActions />
      </Hero>

      <Band>
        <Heading title="What we can show you" lede="Each of these is part of the portal demonstration, using a fictional agency." />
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
          title="It starts from the spreadsheet you already have"
          lede="You do not reformat anything. We read your export with you and record what each column means. The demonstration shows what happens next: a row-by-row preview, with nothing saved or booked until it is confirmed."
        />
        <p className="mt-4 text-sm text-navy-800">
          See <Link href="/how-it-works" className="font-bold text-flame-700 underline underline-offset-4">how BSCJ works</Link> for the full sequence.
        </p>
      </Band>

      <Band tone="tint">
        <Heading
          title="What you can use today, and what we can show you"
          lede="The gas safety work is available now. Portal accounts are opened by BSCJ, by arrangement."
        />
        <Availability />
      </Band>

      <DemoCta />
    </>
  );
}
