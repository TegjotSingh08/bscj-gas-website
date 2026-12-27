import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { business } from "@/lib/business";
import { b2bSitePublished, loginHref } from "@/lib/config/publication";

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
  aside,
  accentSecondSentence = false,
  lead,
}: {
  eyebrow: string;
  title: string;
  lede: string;
  children?: ReactNode;
  /** Optional visual shown beside the text on large screens, below it on phones. */
  aside?: ReactNode;
  /** Sets the second sentence of the title in the accent colour. */
  accentSecondSentence?: boolean;
  /** Comes before everything else in the hero, on screen and in reading order. */
  lead?: ReactNode;
}) {
  const cut = accentSecondSentence ? title.indexOf(". ") : -1;
  const first = cut > -1 ? title.slice(0, cut + 1) : title;
  const second = cut > -1 ? title.slice(cut + 2) : "";
  return (
    <section className={`premium-hero relative overflow-hidden pb-16 sm:pb-24 ${lead ? "pt-4 sm:pt-6" : "pt-14 sm:pt-20"}`}>
      <div className="premium-grid pointer-events-none absolute inset-0" aria-hidden="true" />
      {lead && <div className="relative mx-auto mb-10 max-w-7xl px-4 sm:px-6">{lead}</div>}
      <div
        className={`relative mx-auto max-w-7xl px-4 sm:px-6 ${aside ? "grid grid-cols-1 items-center gap-12 lg:grid-cols-[1.05fr_1fr] lg:gap-16" : ""}`}
      >
        <div>
          <p className="inline-flex max-w-full items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-flame-400 backdrop-blur">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-flame-500" />
            <span className="min-w-0">{eyebrow}</span>
          </p>
          <h1 className="mt-6 max-w-3xl text-balance text-[2.5rem] font-extrabold leading-[1.05] tracking-tight text-white sm:text-6xl">
            {first}
            {second && (
              <>
                {" "}
                <span className="bg-gradient-to-r from-flame-400 to-flame-500 bg-clip-text text-transparent">
                  {second}
                </span>
              </>
            )}
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-navy-100 sm:text-xl">
            {lede}
          </p>
          {children}
        </div>
        {aside && <div className="relative">{aside}</div>}
      </div>
    </section>
  );
}

export function PrimaryActions() {
  return (
    <div className="action-row mt-10 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
      <Link
        href="/request-a-demo"
        data-analytics-id="b2b-request-demo"
        className="group inline-flex items-center justify-center gap-2 rounded-xl bg-flame-500 px-8 py-4 text-center text-base font-bold text-navy-900 shadow-[0_10px_30px_-8px_rgba(247,141,9,0.7)] transition hover:-translate-y-0.5 hover:bg-flame-400"
      >
        Request a demonstration
        <span aria-hidden="true" className="transition group-hover:translate-x-1">→</span>
      </Link>
      <Link
        href={loginHref()}
        data-analytics-id="b2b-agency-login"
        className="inline-flex items-center justify-center rounded-xl border border-white/25 bg-white/5 px-8 py-4 text-center text-base font-bold text-white backdrop-blur transition hover:border-white/60 hover:bg-white/10"
      >
        Login
      </Link>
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
    tone === "tint"
      ? "bg-gradient-to-b from-navy-50 to-white"
      : tone === "navy"
        ? "premium-hero"
        : "bg-white";
  return (
    <section className={`${bg} py-20 sm:py-28`}>
      <div className={`mx-auto px-4 sm:px-6 ${narrow ? "max-w-4xl" : "max-w-7xl"}`}>
        {children}
      </div>
    </section>
  );
}

export function Heading({
  title,
  lede,
  light = false,
  eyebrow,
}: {
  title: string;
  lede?: string;
  light?: boolean;
  eyebrow?: string;
}) {
  return (
    <div className="max-w-3xl">
      {eyebrow ? (
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-flame-600">{eyebrow}</p>
      ) : (
        <span aria-hidden="true" className="block h-1 w-12 rounded-full bg-flame-500" />
      )}
      <h2
        className={`mt-4 text-balance text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl ${light ? "text-white" : "text-navy-900"}`}
      >
        {title}
      </h2>
      {lede && (
        <p
          className={`mt-4 text-base leading-relaxed sm:text-lg ${light ? "text-navy-100" : "text-navy-700"}`}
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
      className={`mt-12 grid grid-cols-1 gap-5 sm:grid-cols-2 ${columns === 3 ? "lg:grid-cols-3" : ""}`}
    >
      {items.map((item, index) => (
        <li
          key={item.title}
          className="group relative overflow-hidden rounded-2xl bg-white p-7 shadow-[0_1px_2px_rgba(11,27,48,0.06),0_12px_32px_-12px_rgba(11,27,48,0.18)] ring-1 ring-navy-100 transition duration-300 hover:-translate-y-1 hover:shadow-[0_20px_44px_-14px_rgba(11,27,48,0.28)]"
        >
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-1 origin-left scale-x-0 bg-gradient-to-r from-flame-500 to-flame-400 transition duration-300 group-hover:scale-x-100"
          />
          <span
            aria-hidden="true"
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-navy-900 text-xs font-extrabold tracking-wider text-flame-400"
          >
            {String(index + 1).padStart(2, "0")}
          </span>
          <h3 className="mt-5 text-lg font-bold text-navy-900">{item.title}</h3>
          <p className="mt-2 text-sm leading-relaxed text-navy-700">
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
    <ol className="relative mt-12 space-y-5 before:absolute before:bottom-8 before:left-[1.4rem] before:top-8 before:w-px before:bg-gradient-to-b before:from-flame-500 before:to-navy-100">
      {items.map((step, index) => (
        <li
          key={step.title}
          className="relative flex gap-5 rounded-2xl bg-white p-6 shadow-[0_1px_2px_rgba(11,27,48,0.06),0_12px_32px_-12px_rgba(11,27,48,0.16)] ring-1 ring-navy-100"
        >
          <span
            aria-hidden="true"
            className="relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-navy-900 text-sm font-extrabold text-flame-400 ring-4 ring-white"
          >
            {index + 1}
          </span>
          <div>
            <h3 className="text-lg font-bold text-navy-900">{step.title}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-navy-700">
              {step.body}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** True heights, so the browser reserves the right space before each loads. */
const IMAGE_HEIGHT: Record<string, number> = {
  "/demo/dashboard-desktop.jpg": 1472,
  "/demo/renewals-desktop.jpg": 1962,
  "/demo/jobs-desktop.jpg": 900,
};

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
  tone = "light",
  captionFirst = false,
}: {
  src: string;
  alt: string;
  caption: string;
  priority?: boolean;
  height?: string;
  tone?: "light" | "dark";
  /** Puts the "Demonstration data" label above, for a picture cropped at the foot. */
  captionFirst?: boolean;
}) {
  return (
    <figure className={captionFirst ? "flex flex-col-reverse gap-4" : undefined}>
      <div className="relative">
        <div
          aria-hidden="true"
          className="absolute -inset-4 -z-10 rounded-[2rem] bg-gradient-to-tr from-flame-500/25 via-transparent to-navy-600/30 blur-2xl"
        />
        <div className={`overflow-hidden bg-white ${captionFirst ? "rounded-t-2xl" : "rounded-2xl"} shadow-[0_30px_80px_-20px_rgba(11,27,48,0.55)] ring-1 ring-navy-900/10`}>
          <div className="flex items-center gap-1.5 border-b border-navy-100 bg-navy-50 px-4 py-2.5">
            <span className="h-2.5 w-2.5 rounded-full bg-navy-200" />
            <span className="h-2.5 w-2.5 rounded-full bg-navy-200" />
            <span className="h-2.5 w-2.5 rounded-full bg-navy-200" />
          </div>
          <div className={`overflow-hidden ${height}`}>
            <Image
              src={src}
              alt={alt}
              width={1280}
              height={IMAGE_HEIGHT[src] ?? 900}
              priority={priority}
              sizes="(min-width: 1024px) 560px, 100vw"
              className="w-full object-top"
            />
          </div>
        </div>
      </div>
      <figcaption
        className={`text-sm leading-relaxed ${captionFirst ? "" : "mt-4"} ${tone === "dark" ? "text-navy-200" : "text-navy-700"}`}
      >
        <span className={`font-bold ${tone === "dark" ? "text-flame-400" : "text-flame-600"}`}>Demonstration data.</span>{" "}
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
    <section className="premium-hero relative -mb-20 overflow-hidden py-24 sm:py-32">
      <div className="premium-grid pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="relative mx-auto max-w-3xl px-4 text-center">
        <h2 className="text-balance text-3xl font-extrabold leading-tight tracking-tight text-white sm:text-5xl">
          {heading}
        </h2>
        <p className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-navy-100 sm:text-lg">
          {body}
        </p>
        <div className="action-row mt-10 flex flex-col justify-center gap-3 sm:flex-row sm:flex-wrap">
          <Link
            href="/request-a-demo"
            data-analytics-id="b2b-cta-demo"
            className="rounded-xl bg-flame-500 px-8 py-4 text-base font-bold text-navy-900 shadow-[0_10px_30px_-8px_rgba(247,141,9,0.7)] transition hover:-translate-y-0.5 hover:bg-flame-400"
          >
            Request a demonstration
          </Link>
          <a
            href={business.phoneHref}
            data-analytics-id="b2b-cta-call"
            className="rounded-xl border border-white/25 bg-white/5 px-8 py-4 text-base font-bold text-white transition hover:border-white/60 hover:bg-white/10"
          >
            Call {business.phoneDisplay}
          </a>
          <a
            href={business.whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            data-analytics-id="b2b-cta-whatsapp"
            className="rounded-xl border border-white/25 bg-white/5 px-8 py-4 text-base font-bold text-white transition hover:border-white/60 hover:bg-white/10"
          >
            WhatsApp
          </a>
        </div>
      </div>
    </section>
  );
}

const panel =
  "rounded-2xl bg-white p-7 shadow-[0_1px_2px_rgba(11,27,48,0.06),0_12px_32px_-12px_rgba(11,27,48,0.18)] ring-1 ring-navy-100";

/**
 * Who you deal with. BSCJ Gas & Heating is the service brand; BSCJ SOLUTIONS
 * LTD is the legal business behind the service and the customer
 * relationship. No other business is named, and no registration or insurance
 * is attributed to BSCJ SOLUTIONS LTD.
 */
export function WhoDoesWhat() {
  return (
    <div className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-2">
      <div className={`${panel} border-t-4 border-flame-500`}>
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-flame-600">
          Service and relationship
        </p>
        <h3 className="mt-2 text-xl font-bold text-navy-900">
          {business.name}
        </h3>
        <p className="mt-3 text-sm leading-relaxed text-navy-700">
          {business.legalName} arranges the work, sends your certificates and
          invoices, and is your single point of contact.
        </p>
      </div>
      <div className={`${panel} border-t-4 border-navy-900`}>
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-flame-600">
          The engineering
        </p>
        <h3 className="mt-2 text-xl font-bold text-navy-900">
          Gas Safe registered engineers
        </h3>
        <p className="mt-3 text-sm leading-relaxed text-navy-700">
          We coordinate your gas safety inspections and boiler servicing, with
          work carried out by Gas Safe registered engineers.
        </p>
      </div>
    </div>
  );
}

/**
 * What a customer can use today, beside what BSCJ can show them. The portal is
 * described only as something demonstrated: no agency has a live account, so
 * nothing here may read as a service an agency can switch on by itself.
 */
export function Availability() {
  return (
    <div className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-2">
      <div className={`${panel} border-t-4 border-trust-600`}>
        <h3 className="text-xl font-bold text-navy-900">Use today</h3>
        <ul className="mt-4 space-y-2.5 text-sm leading-relaxed text-navy-700">
          <li>Gas safety inspections (CP12) and annual boiler servicing</li>
          <li>Online booking for individual properties, at published fixed prices</li>
          <li>Work across several properties, arranged by phone, WhatsApp or email</li>
          <li>Digital certificates by email</li>
        </ul>
      </div>
      <div className={`${panel} border-t-4 border-flame-500`}>
        <h3 className="text-xl font-bold text-navy-900">See in a demonstration</h3>
        <ul className="mt-4 space-y-2.5 text-sm leading-relaxed text-navy-700">
          <li>Agency accounts, each seeing only its own portfolio</li>
          <li>Property and landlord records, with a preview before anything is imported</li>
          <li>Renewals: overdue, due soon, and no date on file</li>
          <li>Requesting work, with the price shown first</li>
          <li>Tenants choosing an appointment from a private link</li>
          <li>Job progress, certificates and invoices on each job</li>
        </ul>
      </div>
    </div>
  );
}

const TRUST = [
  { title: "Gas Safe registered engineers", body: "Work carried out by Gas Safe registered engineers." },
  { title: "Published fixed prices", body: "Clear prices for individual bookings, agreed directly for portfolios." },
  { title: "Digital certificates", body: "Sent by email, as well as the copy completed at the property." },
  { title: "One accountable business", body: "One point of contact for the work and the paperwork." },
] as const;

export function TrustStrip() {
  return (
    <section aria-label="What you can rely on" className="border-b border-navy-100 bg-white">
      <ul className="mx-auto grid max-w-7xl grid-cols-1 gap-px px-4 py-2 sm:grid-cols-2 sm:px-6 lg:grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))]">
        {TRUST.map((item) => (
          <li key={item.title} className="flex items-start gap-3 px-2 py-5 lg:px-5">
            <span aria-hidden="true" className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-trust-50 text-xs font-bold text-trust-600">✓</span>
            <span className="min-w-0">
              <span className="block text-base font-bold text-navy-900">{item.title}</span>
              <span className="mt-0.5 block text-sm leading-relaxed text-navy-700">{item.body}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
