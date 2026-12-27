import Link from "next/link";

import { Band, DemoCta, Heading, Hero, WhoDoesWhat } from "./parts";
import { business, legal } from "@/lib/business";

export function AboutB2B() {
  return (
    <>
      <Hero
        eyebrow="About BSCJ"
        title="Engineering and technology, brought together"
        lede={`${business.legalName} runs BSCJ and looks after the customer relationship. Work is carried out by Gas Safe registered engineers.`}
      />
      <Band narrow>
        <Heading title="Why we built it this way" />
        <p className="mt-4 text-base leading-relaxed text-navy-800">
          Gas safety for a portfolio is mostly coordination: who is due, who has
          been contacted, whether the tenant can attend, where the certificate
          went and whether the invoice matches. We have built a portal to make
          that visible, which we can show you, and we coordinate the
          engineering ourselves, so there is one party to speak to when
          something needs to change.
        </p>
        <p className="mt-4 text-base leading-relaxed text-navy-800">
          We aim for personal, long-term working relationships with the agencies
          and landlords we serve, rather than a different supplier each time.
        </p>
      </Band>
      <Band tone="tint">
        <Heading title="Who you deal with" />
        <WhoDoesWhat />
      </Band>
      <Band narrow>
        <Heading title="Company details" />
        <p className="mt-3 text-sm leading-relaxed text-navy-800">
          {business.name} is a trading name of {business.legalName}, company
          number {legal.companyNumber}. Registered office: {legal.registeredAddress}.
        </p>
        <p className="mt-3 text-sm">
          <Link href="/contact" className="font-bold text-flame-700 underline underline-offset-4">Contact us</Link>
          {" · "}
          <Link href="/privacy" className="font-bold text-flame-700 underline underline-offset-4">Privacy</Link>
          {" · "}
          <Link href="/terms" className="font-bold text-flame-700 underline underline-offset-4">Terms</Link>
        </p>
      </Band>
      <DemoCta />
    </>
  );
}
