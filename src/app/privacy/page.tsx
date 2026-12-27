import type { Metadata } from "next";
import { pageOpenGraph } from "@/lib/metadata";
import { PendingDetail } from "@/components/PendingDetail";
import { business, lastUpdated, legal } from "@/lib/business";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: `How ${business.name} collects, uses and protects your personal information.`,
  alternates: { canonical: "/privacy" },
  openGraph: pageOpenGraph("/privacy"),
  robots: { index: true, follow: true },
};

export default function PrivacyPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-14">
      <h1 className="text-4xl font-extrabold text-navy-900">Privacy Policy</h1>
      <p className="mt-3 text-sm text-navy-600">Last updated: {lastUpdated}</p>

      <p className="mt-8 text-base leading-relaxed text-navy-800">
        This policy explains what personal information {business.name} collects
        when you book with us or get in touch, what we do with it,
        and what rights you have over it.
      </p>

      <h2 className="mt-10 text-2xl font-extrabold text-navy-900">Who we are</h2>
      <p className="mt-3 text-base leading-relaxed text-navy-800">
        {business.name} is a trading name of {business.legalName}, a company
        registered in England and Wales, company number{" "}
        <PendingDetail value={legal.companyNumber} label="Company number" />,
        registered address{" "}
        <PendingDetail value={legal.registeredAddress} label="Registered address" />.
        We are the data controller for the information described here. You can
        contact us at{" "}
        <a
          href={`mailto:${business.emailGeneral}`}
          className="font-semibold text-flame-600 underline underline-offset-4"
        >
          {business.emailGeneral}
        </a>
        .
      </p>

      <h2 className="mt-10 text-2xl font-extrabold text-navy-900">
        What we collect
      </h2>
      <ul className="mt-3 space-y-2 text-base leading-relaxed text-navy-800">
        <li>
          <strong>Booking details</strong> — your name, telephone number, email
          address, whether you are a homeowner, landlord, letting agent or
          tenant, the property address, the service you chose, the number of gas
          appliances where we need it, and any access or parking notes. Notes may
          include a key safe or gate code if you choose to give us one.
        </li>
        <li>
          <strong>Tenant details</strong> — if a tenant will be letting us in,
          the name and telephone number you give us for them.
        </li>
        <li>
          <strong>Your agreement</strong> — the price, the version of our terms
          you accepted, and whether you asked us to start within the cancellation
          period.
        </li>
        <li>
          <strong>Technical details</strong> — your internet (IP) address, used
          for a few minutes to limit repeated requests and protect the booking
          service.
        </li>
        <li>
          <strong>Enquiry details</strong> — whatever you tell us when you call,
          message or email.
        </li>
        <li>
          <strong>Job records</strong> — the results of the work and any
          certificate issued.
        </li>
      </ul>

      <h2 className="mt-10 text-2xl font-extrabold text-navy-900">
        Why we use it and our legal basis
      </h2>
      <ul className="mt-3 space-y-2 text-base leading-relaxed text-navy-800">
        <li>
          <strong>To carry out the work you booked</strong> — arranging the
          appointment, attending the property, issuing your certificate and
          taking payment. Legal basis: performance of a contract.
        </li>
        <li>
          <strong>To arrange access with a tenant</strong> — contacting the person
          who will let us in. Legal basis: legitimate interests, which are getting
          the work done safely at a time that suits the people involved.
        </li>
        <li>
          <strong>To keep a copy of gas safety records</strong> — so we can answer
          questions about the work and replace a lost copy. Legal basis:
          legitimate interests.
        </li>
        <li>
          <strong>To meet our legal duties</strong> — keeping the business records
          that tax and company law require. Legal basis: legal obligation.
        </li>
        <li>
          <strong>To protect the booking service</strong> — limiting repeated
          requests. Legal basis: legitimate interests.
        </li>
        <li>
          <strong>To answer your enquiries</strong> — replying when you contact
          us. Legal basis: legitimate interests.
        </li>
      </ul>
      <p className="mt-3 text-base leading-relaxed text-navy-800">
        We do not sell your information, and we do not use it for advertising.
      </p>

      <h2 className="mt-10 text-2xl font-extrabold text-navy-900">
        If you give us a tenant&rsquo;s details
      </h2>
      <p className="mt-3 text-base leading-relaxed text-navy-800">
        Please make sure they know you have done so and why. We use those details
        only to arrange access for the work you booked. We may call or message
        them about the visit.
      </p>

      <h2 className="mt-10 text-2xl font-extrabold text-navy-900">
        Who else handles your information
      </h2>
      <p className="mt-3 text-base leading-relaxed text-navy-800">
        When you book on this website, your details are saved as an appointment
        in our <strong>Google Calendar</strong>. If you gave us a tenant&rsquo;s
        details or access notes, they are saved with it. Our email is provided
        through Google Workspace.
      </p>
      <p className="mt-3 text-base leading-relaxed text-navy-800">
        These companies help us run the website and take bookings:
      </p>
      <ul className="mt-3 space-y-2 text-base leading-relaxed text-navy-800">
        <li>
          <strong>Vercel</strong> hosts this website.
        </li>
        <li>
          <strong>Resend</strong> sends your confirmation email and tells us about
          your booking.
        </li>
        <li>
          <strong>Upstash</strong> holds your chosen time while you book, remembers
          recent postcode checks and helps prevent misuse. We do not send it your
          name, email address or telephone number.
        </li>
        <li>
          <strong>Postcodes.io</strong> checks that a postcode exists and is in our
          area. We send it the postcode only.
        </li>
      </ul>
      <p className="mt-3 text-base leading-relaxed text-navy-800">
        If you use our alternative booking page instead, that page belongs to
        Google and you give your details to Google directly, under the{" "}
        <a
          href="https://policies.google.com/privacy"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-flame-600 underline underline-offset-4"
        >
          Google Privacy Policy
        </a>
        . If you message us on WhatsApp, that conversation is handled by WhatsApp
        under its own terms.
      </p>
      <p className="mt-3 text-base leading-relaxed text-navy-800">
        <strong>The engineer.</strong> The work is carried out by a Gas Safe
        registered engineer who works with us as a subcontractor. We share your
        booking details with them so they can carry out your visit. That includes
        the address, the time, the service, any access instructions, and names and
        numbers to call.
      </p>
      <p className="mt-3 text-base leading-relaxed text-navy-800">
        Some of these companies store or handle information outside the UK,
        including in the United States. We use suppliers whose terms set out
        safeguards for information sent abroad. Email us if you would like to know
        more about them.
      </p>

      <h2 className="mt-10 text-2xl font-extrabold text-navy-900">
        How long we keep it
      </h2>
      <p className="mt-3 text-base leading-relaxed text-navy-800">
        If you do not finish booking, your chosen time is released after 30
        minutes. Counts of repeated requests are kept for up to 10 minutes, and
        postcode checks for up to a day.
      </p>
      <p className="mt-3 text-base leading-relaxed text-navy-800">
        We keep our copy of a gas safety record for at least two years. We keep
        business records, such as invoices and the details that support them, for
        at least six years from the end of the financial year they relate to.
      </p>
      <p className="mt-3 text-base leading-relaxed text-navy-800">
        We do not have one fixed period for everything else, such as access notes,
        tenant details and messages, and they are not deleted automatically. How
        long we need them depends on whether the work is finished, whether a
        question, complaint or payment is outstanding, and whether the law
        requires us to keep them. You can ask us to delete your details at any
        time, and we will tell you if there is something we have to keep, and why.
      </p>

      <h2 className="mt-10 text-2xl font-extrabold text-navy-900">
        Your rights
      </h2>
      <p className="mt-3 text-base leading-relaxed text-navy-800">
        Under UK data protection law you can ask us for a copy of the personal
        information we hold about you, ask us to correct it if it is wrong, ask
        us to delete it where we are not required to keep it, object to or
        restrict how we use it, and ask for it in a portable format. Email{" "}
        <a
          href={`mailto:${business.emailGeneral}`}
          className="font-semibold text-flame-600 underline underline-offset-4"
        >
          {business.emailGeneral}
        </a>{" "}
        and we will respond within one month.
      </p>
      <p className="mt-3 text-base leading-relaxed text-navy-800">
        If you are unhappy with how we have handled your information you can
        complain to the Information Commissioner&rsquo;s Office at{" "}
        <a
          href="https://ico.org.uk"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-flame-600 underline underline-offset-4"
        >
          ico.org.uk
        </a>{" "}
        or on 0303 123 1113.
      </p>

      <h2 className="mt-10 text-2xl font-extrabold text-navy-900">Cookies</h2>
      <p className="mt-3 text-base leading-relaxed text-navy-800">
        This website does not set cookies. If you follow a link to another
        service, such as Google or WhatsApp, that service may set its own.
      </p>

      <h2 className="mt-10 text-2xl font-extrabold text-navy-900">
        Changes to this policy
      </h2>
      <p className="mt-3 text-base leading-relaxed text-navy-800">
        If we change how we handle personal information we will update this page
        and the date at the top.
      </p>
    </article>
  );
}
