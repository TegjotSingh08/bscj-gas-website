import type { Metadata } from "next";

import { Band, Cards, DemoCta, Heading, Hero, PrimaryActions, Steps, WhoDoesWhat, requireB2B } from "@/components/b2b/parts";
import { cp12 } from "@/lib/business";
import { pageOpenGraph } from "@/lib/metadata";

export const metadata: Metadata = {
  title: "How BSCJ works",
  description:
    "From your property list to a completed certificate: how BSCJ arranges gas safety inspections and boiler servicing for managed properties.",
  alternates: { canonical: "/how-it-works" },
  openGraph: pageOpenGraph("/how-it-works"),
};

const STEPS = [
  { title: "A conversation about your lettings", body: "We start with how you manage gas safety today: who chases, how tenants are contacted, how empty properties are handled." },
  { title: "You send us the properties", body: "Send the list or export you already have. You do not need to reformat it, and sending it does not book anything." },
  { title: "You choose the work", body: "You decide which properties need an inspection or a boiler service, and the price is agreed before anything is booked." },
  { title: "We arrange the appointment", body: "BSCJ contacts the tenant and arranges the appointment. If the property is empty, or you would rather arrange access yourself, we agree keys or an access code with you." },
  { title: "The engineer attends", body: "A Gas Safe registered engineer carries out the work at the property." },
  { title: "You receive the certificate", body: `${cp12.certificateDelivery}.` },
] as const;

const IN_THE_PORTAL = [
  { title: "Import with a preview", body: "An agency's own export is read row by row, and nothing is saved until it is confirmed." },
  { title: "Requests with the price first", body: "Choose a property and a service, and see the price before the request is made." },
  { title: "Tenants choose a time", body: "A private link lets the tenant pick an appointment. Access is agreed separately for empty properties." },
  { title: "The record in one place", body: "The certificate, the invoice and the next renewal date sit with the property's history." },
] as const;

export default function HowItWorksPage() {
  requireB2B();
  return (
    <>
      <Hero
        eyebrow="How BSCJ works"
        title="From your property list to a completed certificate"
        lede="A clear sequence in which you stay in control of what is requested, and deal with one business throughout."
      >
        <PrimaryActions />
      </Hero>
      <Band narrow>
        <Heading title="How we work with you" />
        <Steps items={STEPS} />
      </Band>
      <Band tone="tint">
        <Heading
          title="How the portal handles it"
          lede="We have built a portal around the same sequence. This is what we walk you through in a demonstration."
        />
        <Cards items={IN_THE_PORTAL} columns={2} />
      </Band>
      <Band>
        <Heading title="Who you deal with" />
        <WhoDoesWhat />
      </Band>
      <DemoCta />
    </>
  );
}
