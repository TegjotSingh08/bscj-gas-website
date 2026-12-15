import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { business } from "@/lib/business";
import { b2bSitePublished } from "@/lib/config/publication";

/**
 * Shared pieces of the agency-facing public site.
 *
 * Every B2B page calls `requireB2B()` first, so with the switch off the routes
 * answer 404 exactly like an unknown URL and the public site is the existing
 * private-customer site, unchanged. See `lib/config/publication.ts`.
 *
 * Nothing here invents a customer, a statistic, a saving or a partnership.
 */

export function requireB2B() {
  if (!b2bSitePublished()) notFound();
}

export function Hero({
  eyebrow,
  title,
  lede,
  children,
}: {
  eyebrow: string;
  title: string;
  lede: string;
  children?: ReactNode;
}) {
  return (
    <section className="bg-gradient-to-b from-navy-900 to-navy-800 pb-14 pt-12">
      <div className="mx-auto max-w-6xl px-4">
        <p className="text-sm font-bold uppercase tracking-wider text-flame-400">
          {eyebrow}
        </p>
        <h1 className="mt-3 max-w-3xl text-4xl font-extrabold leading-tight text-white sm:text-5xl">
          {title}
        </h1>
        <p className="mt-5 max-w-2xl text-lg leading-relaxed text-navy-100">
          {lede}
        </p>
        {children}
      </div>
    </section>
  );
}

export function PrimaryActions({ secondary = true }: { secondary?: boolean }) {
  return (
    <div className="mt-8 flex flex-col gap-3 sm:flex-row">
      <Link
        href="/request-a-demo"
        data-analytics-id="b2b-request-demo"
        className="rounded-xl bg-flame-500 px-8 py-4 text-center text-base font-bold text-navy-900 hover:bg-flame-400"
      >
        Request a demonstration
      </Link>
      {secondary && (
        <Link
          href="/agency-login"
          data-analytics-id="b2b-agency-login"
          className="rounded-xl border-2 border-white/40 px-8 py-4 text-center text-base font-bold text-white hover:border-white"
        >
          Agency login
        </Link>
      )}
    </div>
  );
}

export function Band({
  tone = "white",
  children,
  narrow = false,
}: {
  tone?: "white" | "tint" | "navy";
  children: ReactNode;
  narrow?: boolean;
}) {
  const bg =
    tone === "tint" ? "bg-navy-50" : tone === "navy" ? "bg-navy-900" : "bg-white";
  return (
    <section className={`${bg} py-16`}>
      <div className={`mx-auto px-4 ${narrow ? "max-w-4xl" : "max-w-6xl"}`}>
        {children}
      </div>
    </section>
  );
}

export function Heading({
  title,
  lede,
  light = false,
}: {
  title: string;
  lede?: string;
  light?: boolean;
}) {
  return (
    <div className="max-w-3xl">
      <h2
        className={`text-3xl font-extrabold tracking-tight ${light ? "text-white" : "text-navy-900"}`}
      >
        {title}
      </h2>
      {lede && (
        <p
          className={`mt-3 text-base leading-relaxed ${light ? "text-navy-100" : "text-navy-800"}`}
        >
          {lede}
        </p>
      )}
    </div>
  );
}

export function Cards({
  items,
  columns = 3,
}: {
  items: readonly { title: string; body: string }[];
  columns?: 2 | 3;
}) {
  return (
    <ul
      className={`mt-8 grid gap-4 sm:grid-cols-2 ${columns === 3 ? "lg:grid-cols-3" : ""}`}
    >
      {items.map((item) => (
        <li
          key={item.title}
          className="rounded-2xl border-2 border-navy-100 bg-white p-6"
        >
          <h3 className="text-lg font-bold text-navy-900">{item.title}</h3>
          <p className="mt-2 text-sm leading-relaxed text-navy-800">
            {item.body}
          </p>
        </li>
      ))}
    </ul>
  );
}

export function Steps({
  items,
}: {
  items: readonly { title: string; body: string }[];
}) {
  return (
    <ol className="mt-8 space-y-4">
      {items.map((step, index) => (
        <li
          key={step.title}
          className="flex gap-4 rounded-2xl border-2 border-navy-100 bg-white p-5"
        >
          <span
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-navy-900 text-sm font-extrabold text-flame-400"
          >
            {index + 1}
          </span>
          <div>
            <h3 className="text-lg font-bold text-navy-900">{step.title}</h3>
            <p className="mt-1 text-sm leading-relaxed text-navy-800">
              {step.body}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}

/**
 * A genuine screenshot of the BSCJ agency portal, taken from the demonstration
 * environment. The data in it is fictional and the picture says so, in the
 * image and in the caption, wherever it appears.
 */
export function Screenshot({
  src,
  alt,
  caption,
  priority = false,
  height = "max-h-[34rem]",
}: {
  src: string;
  alt: string;
  caption: string;
  priority?: boolean;
  height?: string;
}) {
  return (
    <figure>
      <div
        className={`overflow-hidden rounded-2xl border-2 border-navy-200 bg-white shadow-card ${height}`}
      >
        <Image
          src={src}
          alt={alt}
          width={1280}
          height={1472}
          priority={priority}
          sizes="(min-width: 1024px) 560px, 100vw"
          className="w-full object-top"
        />
      </div>
      <figcaption className="mt-2 text-xs leading-relaxed text-navy-700">
        <span className="font-bold text-flame-700">Demonstration data.</span>{" "}
        {caption}
      </figcaption>
    </figure>
  );
}

export function DemoCta({
  heading = "See it with your own portfolio in mind",
  body = "A short walkthrough of the portal, using fictional demonstration data, and a conversation about how your lettings work today.",
}: {
  heading?: string;
  body?: string;
}) {
  return (
    <section className="bg-navy-900 py-16">
      <div className="mx-auto max-w-3xl px-4 text-center">
        <h2 className="text-3xl font-extrabold text-white sm:text-4xl">
          {heading}
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-navy-100">
          {body}
        </p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <Link
            href="/request-a-demo"
            data-analytics-id="b2b-cta-demo"
            className="rounded-xl bg-flame-500 px-8 py-4 text-base font-bold text-navy-900 hover:bg-flame-400"
          >
            Request a demonstration
          </Link>
          <a
            href={business.phoneHref}
            data-analytics-id="b2b-cta-call"
            className="rounded-xl border-2 border-white/30 px-8 py-4 text-base font-bold text-white hover:border-white"
          >
            Call {business.phoneDisplay}
          </a>
          <a
            href={business.whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            data-analytics-id="b2b-cta-whatsapp"
            className="rounded-xl border-2 border-white/30 px-8 py-4 text-base font-bold text-white hover:border-white"
          >
            WhatsApp
          </a>
        </div>
      </div>
    </section>
  );
}

/**
 * Who does what. BSCJ SOLUTIONS LTD runs the platform and the customer
 * relationship; Supreme Gas Ltd is the engineering contractor. Registrations
 * and insurance belong to the contractor and are never attributed to BSCJ.
 */
export function WhoDoesWhat() {
  return (
    <div className="mt-8 grid gap-4 md:grid-cols-2">
      <div className="rounded-2xl border-2 border-navy-100 bg-white p-6">
        <p className="text-xs font-bold uppercase tracking-wider text-flame-700">
          Platform and relationship
        </p>
        <h3 className="mt-1 text-lg font-bold text-navy-900">
          {business.legalName}
        </h3>
        <p className="mt-2 text-sm leading-relaxed text-navy-800">
          Operates the BSCJ portal, schedules the work, reviews certificates
          before release, issues invoices and is your single point of contact.
        </p>
      </div>
      <div className="rounded-2xl border-2 border-navy-100 bg-white p-6">
        <p className="text-xs font-bold uppercase tracking-wider text-flame-700">
          Engineering contractor
        </p>
        <h3 className="mt-1 text-lg font-bold text-navy-900">Supreme Gas Ltd</h3>
        <p className="mt-2 text-sm leading-relaxed text-navy-800">
          Carries out the gas safety inspections and boiler servicing through a
          Gas Safe registered engineer. Registration and insurance held by the
          contractor belong to the contractor; {business.legalName} does not
          claim them as its own.
        </p>
      </div>
    </div>
  );
}

/** What can be used today and what cannot, stated plainly. */
export function Availability() {
  return (
    <div className="mt-8 grid gap-4 md:grid-cols-2">
      <div className="rounded-2xl border-2 border-trust-600/30 bg-white p-6">
        <h3 className="text-lg font-bold text-navy-900">Built and in use</h3>
        <ul className="mt-3 space-y-2 text-sm leading-relaxed text-navy-800">
          <li>Agency accounts, each seeing only its own portfolio</li>
          <li>Property and landlord records; spreadsheet import with a preview</li>
          <li>Renewals view: overdue, due soon, and no date on file</li>
          <li>Requesting work, with the price shown first</li>
          <li>Tenant self-scheduling by private link; access arranged for vacant properties</li>
          <li>Job progress, released certificates and invoices on each job</li>
        </ul>
      </div>
      <div className="rounded-2xl border-2 border-flame-500/40 bg-white p-6">
        <h3 className="text-lg font-bold text-navy-900">Not available yet</h3>
        <ul className="mt-3 space-y-2 text-sm leading-relaxed text-navy-800">
          <li>Online card payment: invoices state how they are paid</li>
          <li>Monthly consolidated invoicing, available by agreement once released</li>
          <li>Open self-registration: accounts are opened by BSCJ, by arrangement</li>
          <li>Automatic tenant reminders: work is requested deliberately</li>
        </ul>
      </div>
    </div>
  );
}
