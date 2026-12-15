import type { Metadata } from "next";
import Link from "next/link";

import { Band, Cards, Heading, Hero, WhoDoesWhat, requireB2B } from "@/components/b2b/parts";
import { business } from "@/lib/business";
import { pageOpenGraph } from "@/lib/metadata";

export const metadata: Metadata = {
  title: "Commercial enquiries",
  description:
    "Portfolio pricing, service arrangements and onboarding for estate agencies, property managers and landlord portfolios.",
  alternates: { canonical: "/commercial-enquiries" },
  openGraph: pageOpenGraph("/commercial-enquiries"),
};

const TOPICS = [
  { title: "Portfolio pricing", body: "Pricing for a managed portfolio is agreed with you directly. We do not publish agency rates." },
  { title: "Service arrangements", body: "Per-job requests, or monthly consolidated invoicing by agreement. Arrangements are set around how you work." },
  { title: "Onboarding", body: "We set up your account and portfolio with you from your own export. Accounts are opened by BSCJ." },
  { title: "Long-term relationship", body: "One accountable contact, rather than a different contractor each time." },
] as const;

export default function CommercialEnquiriesPage() {
  requireB2B();
  return (
    <>
      <Hero
        eyebrow="Commercial enquiries"
        title="Talk to us about your portfolio"
        lede="Tell us how many properties you manage and how gas safety is handled today, and we will propose an arrangement that suits."
      >
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <a href={`mailto:${business.emailGeneral}?subject=${encodeURIComponent("Commercial enquiry")}`} data-analytics-id="commercial-email" className="rounded-xl bg-flame-500 px-8 py-4 text-center text-base font-bold text-navy-900 hover:bg-flame-400">
            Email {business.emailGeneral}
          </a>
          <a href={business.phoneHref} data-analytics-id="commercial-call" className="rounded-xl border-2 border-white/40 px-8 py-4 text-center text-base font-bold text-white hover:border-white">
            Call {business.phoneDisplay}
          </a>
        </div>
      </Hero>
      <Band>
        <Heading title="What we can discuss" />
        <Cards items={TOPICS} columns={2} />
        <p className="mt-6 text-sm text-navy-800">
          Prefer to see it first?{" "}
          <Link href="/request-a-demo" className="font-bold text-flame-700 underline underline-offset-4">Request a demonstration</Link>.
        </p>
      </Band>
      <Band tone="tint">
        <Heading title="Who you would be contracting with" />
        <WhoDoesWhat />
      </Band>
    </>
  );
}
