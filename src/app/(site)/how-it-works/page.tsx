import type { Metadata } from "next";

import { Band, DemoCta, Heading, Hero, PrimaryActions, Steps, WhoDoesWhat, requireB2B } from "@/components/b2b/parts";
import { pageOpenGraph } from "@/lib/metadata";

export const metadata: Metadata = {
  title: "How BSCJ works",
  description:
    "From your spreadsheet to a released certificate: how BSCJ sets up a portfolio, schedules tenants, carries out the work and keeps the record.",
  alternates: { canonical: "/how-it-works" },
  openGraph: pageOpenGraph("/how-it-works"),
};

const STEPS = [
  { title: "A conversation about your lettings", body: "We start with how you manage gas safety today: who chases, how tenants are contacted, how empty properties are handled." },
  { title: "We set up your portfolio with you", body: "Send the export you already produce. We read it with you once and record how its columns are understood. You do not reformat anything." },
  { title: "Your account is opened by BSCJ", body: "We create your agency account and send a link so each person sets their own password. We never choose a password for you." },
  { title: "You request the work you want", body: "Choose the property and service and see the price before you commit. Nothing is booked because a file was uploaded." },
  { title: "The tenant picks their appointment", body: "The tenant receives a private link and chooses a time against real availability. If the property is empty, or you would rather arrange access, we work from your instructions." },
  { title: "The engineer attends", body: "A Gas Safe registered engineer from our contractor carries out the work, and the record is completed on site." },
  { title: "We review, then release", body: "BSCJ checks the certificate before it is released. The next renewal date is taken from the released certificate." },
  { title: "Certificate and invoice, on the job", body: "Both sit against the job in your portal, with the property history beside them." },
] as const;

export default function HowItWorksPage() {
  requireB2B();
  return (
    <>
      <Hero
        eyebrow="How BSCJ works"
        title="From your spreadsheet to a released certificate"
        lede="A deliberate sequence in which you stay in control of what is requested and we are accountable for what is delivered."
      >
        <PrimaryActions />
      </Hero>
      <Band narrow>
        <Steps items={STEPS} />
      </Band>
      <Band tone="tint">
        <Heading title="Two businesses, clearly separated" />
        <WhoDoesWhat />
      </Band>
      <DemoCta />
    </>
  );
}
