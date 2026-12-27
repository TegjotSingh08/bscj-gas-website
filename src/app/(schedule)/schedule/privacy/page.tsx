import type { Metadata } from "next";
import Link from "next/link";

import { business, legal } from "@/lib/business";

export const metadata: Metadata = { title: "How we use your details" };

/**
 * What a tenant is told, inside the journey so that reading it does not lead out
 * into the public site.
 *
 * **Awaiting the owner's approval** (docs/TENANT_ARRANGING_CANDIDATE.md). It says
 * only what the software does today. The engineer is described as a
 * subcontractor and no more, and it says plainly that nothing is deleted by itself.
 */
const sections: { title: string; body: string[] }[] = [
  { title: "Who we are", body: [`${business.name} is a trading name of ${business.legalName}, company number ${legal.companyNumber}.`] },
  { title: "Where we got your details", body: ["Your landlord or letting agent asked us to carry out work at your home. They gave us your name and your email address or telephone number, so that we can agree a time with you."] },
  { title: "What we use them for", body: ["We use them to arrange this visit, confirm it and answer your questions about it. We do not use them for marketing. Our legal basis is legitimate interests: we need to agree a time with the person who lives there."] },
  { title: "Who sees them", body: ["Your landlord or letting agent is told the time you choose.", "The engineer works with us as a subcontractor. They see the address, the time, the service, any access instructions, and your name and number so that they can reach you about the visit.", "Companies that run our website, email, database and calendar handle the information for us."] },
  { title: "How long we keep them", body: ["Nothing is deleted automatically at present. You can ask us to delete your details once the visit is over, and we will tell you if there is something we have to keep, and why."] },
  { title: "Your choices", body: [`You can ask for a copy of your details, ask us to correct or delete them, or object to how we use them. Call or WhatsApp ${business.phoneDisplay}, or email ${business.emailGeneral}.`, "You can also complain to the Information Commissioner’s Office at ico.org.uk."] },
];

export default function TenantPrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-8">
      <h1 className="text-2xl font-extrabold text-navy-900">How we use your details</h1>
      {sections.map((section) => (
        <section key={section.title} className="mt-6">
          <h2 className="text-base font-extrabold text-navy-900">{section.title}</h2>
          {section.body.map((text) => <p key={text} className="mt-1 text-sm leading-relaxed text-navy-800">{text}</p>)}
        </section>
      ))}
      <Link href="/schedule" className="mt-8 inline-flex min-h-11 items-center rounded-xl border-2 border-navy-300 px-5 text-sm font-bold text-navy-900">Back to booking</Link>
    </main>
  );
}
