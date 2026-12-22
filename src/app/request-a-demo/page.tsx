import type { Metadata } from "next";

import { Band, Cards, Heading, Hero, requireB2B } from "@/components/b2b/parts";
import { business } from "@/lib/business";
import { pageOpenGraph } from "@/lib/metadata";

export const metadata: Metadata = {
  title: "Request a demonstration",
  description:
    "See the BSCJ agency portal in a short walkthrough using fictional demonstration data, and talk through how it would fit your portfolio.",
  alternates: { canonical: "/request-a-demo" },
  openGraph: pageOpenGraph("/request-a-demo"),
};

const COVERS = [
  { title: "The portfolio and renewals", body: "How properties, landlords and upcoming renewals appear, using a fictional agency." },
  { title: "Requesting work", body: "Choosing a property and service, seeing the price first, and how tenants or vacant-property access are handled." },
  { title: "Certificates and invoices", body: "A sample certificate and invoice, clearly marked as demonstration documents." },
  { title: "Your questions", body: "How your export would be set up, how the account would be opened, and what we would need from you." },
] as const;

const subject = "Demonstration request";
const body = [
  "Hello BSCJ,",
  "",
  "I would like a demonstration of the agency portal.",
  "",
  "Agency / company:",
  "Approximate number of managed properties:",
  "Lettings software or export you use:",
  "Best way and time to reach me:",
].join("\n");

const mailto = `mailto:${business.emailGeneral}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

export default function RequestDemoPage() {
  requireB2B();
  return (
    <>
      <Hero
        eyebrow="Request a demonstration"
        title="See the BSCJ portal for yourself"
        lede="A short walkthrough, using fictional demonstration data, followed by a conversation about how it would fit your lettings."
      >
        <div className="action-row mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <a href={mailto} data-analytics-id="demo-email" className="rounded-xl bg-flame-500 px-8 py-4 text-center text-base font-bold text-navy-900 hover:bg-flame-400">
            Email us to arrange a demo
          </a>
          <a href={business.phoneHref} data-analytics-id="demo-call" className="rounded-xl border-2 border-white/40 px-8 py-4 text-center text-base font-bold text-white hover:border-white">
            Call {business.phoneDisplay}
          </a>
          <a href={business.whatsappHref} target="_blank" rel="noopener noreferrer" data-analytics-id="demo-whatsapp" className="rounded-xl border-2 border-white/40 px-8 py-4 text-center text-base font-bold text-white hover:border-white">
            WhatsApp
          </a>
        </div>
        <p className="mt-4 text-sm text-navy-200">
          The email button opens your mail app with a short template. We reply from {business.emailGeneral}; nothing is submitted on this page.
        </p>
      </Hero>
      <Band>
        <Heading title="What the demonstration covers" />
        <Cards items={COVERS} columns={2} />
      </Band>
      <Band tone="tint" narrow>
        <Heading
          title="Please note"
          lede="The demonstration uses fictional data only. We would not show another agency's information, and your own data is not loaded until your account has been agreed and opened."
        />
      </Band>
    </>
  );
}
