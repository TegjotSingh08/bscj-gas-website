import type { Metadata } from "next";

import Link from "next/link";

import { requireAgent } from "@/lib/auth/session";
import { business } from "@/lib/business";
import { listDueWork, resolveRange } from "@/lib/compliance/due-work";
import { portfolioSummary } from "@/lib/portfolio/queries";
import { PortalNav } from "./PortalNav";

export const metadata: Metadata = {
  title: "Dashboard",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

/**
 * The agency dashboard.
 *
 * Deliberately empty of operational data. The portfolio, jobs, compliance and
 * invoice screens arrive in later phases, and a dashboard of zeroes would
 * invite the reading that there is no work on — which would be wrong rather
 * than empty.
 *
 * `requireAgent()` is what makes this page an agency's. It verifies the
 * session, re-reads the role and the organisation from the database, and
 * refuses a suspended user or a suspended agency. An administrator is sent to
 * the portal sign-in rather than shown somebody's account: view-as is an
 * audited feature, not a side effect of being staff.
 */

/** The surfaces this portal will grow. Named now so the shape is visible. */
/**
 * The rest of the portal.
 *
 * `href` is what decides whether a card is a link or a promise. Jobs and
 * Invoices were still labelled "coming soon" long after both shipped — an
 * agent reading this dashboard had no way to know the pages existed, which is
 * the same as not having built them.
 */
const SECTIONS = [
  {
    title: "Jobs",
    description: "Work requested, scheduled and completed.",
    href: "/portal/jobs",
  },
  {
    title: "Invoices",
    description: "What has been billed, and what is outstanding.",
    href: "/portal/invoices",
  },
  {
    title: "Landlords",
    description: "The owners behind your properties, and their details.",
    href: "/portal/landlords",
  },
  {
    title: "Renewals",
    description: "What is overdue, due soon, or has no date on file.",
    href: "/portal/compliance",
  },
] as const;

/** Today in the booking timezone, as `YYYY-MM-DD`. */
function todayIso(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export default async function PortalDashboardPage() {
  const { user, organisationId, organisationName } = await requireAgent();
  const [summary, due] = await Promise.all([
    portfolioSummary(organisationId),
    listDueWork({
      organisationId,
      range: resolveRange(undefined, undefined, todayIso()),
      today: todayIso(),
      pageSize: 1,
    }),
  ]);

  return (
    <>
    <PortalNav
      organisationName={organisationName}
      userName={user.name}
      current="dashboard"
    />
    <main className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="text-2xl font-extrabold text-navy-900">Dashboard</h1>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Properties", summary?.properties ?? 0],
          ["Landlords", summary?.landlords ?? 0],
          ["With a tenant", summary?.withTenant ?? 0],
          ["With a CP12 date", summary?.withCompliance ?? 0],
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-2xl border-2 border-navy-200 bg-white p-5">
            <p className="text-xs font-bold uppercase tracking-wide text-navy-600">
              {label}
            </p>
            <p className="mt-1 text-2xl font-extrabold text-navy-900">{value}</p>
          </div>
        ))}
      </div>

      {due && (due.summary.overdue > 0 || due.summary.unknown > 0) && (
        <Link
          href="/portal/compliance"
          className="mt-6 block rounded-2xl border-2 border-flame-500 bg-flame-400/10 p-5 hover:bg-flame-400/20"
        >
          <p className="text-sm font-extrabold text-navy-900">
            {due.summary.overdue > 0 &&
              `${due.summary.overdue} ${due.summary.overdue === 1 ? "property is" : "properties are"} overdue`}
            {due.summary.overdue > 0 && due.summary.unknown > 0 && " · "}
            {due.summary.unknown > 0 && `${due.summary.unknown} with no date on file`}
          </p>
          <p className="mt-1 text-sm text-navy-700">See what needs renewing, and what is already booked.</p>
        </Link>
      )}

      <div className="mt-6 rounded-2xl border-2 border-navy-200 bg-white p-6">
        <h2 className="text-lg font-extrabold text-navy-900">Your portfolio</h2>
        <p className="mt-2 text-sm leading-relaxed text-navy-700">
          Add the properties you look after and we will track their certificate
          dates. You can request work on any of them from its own page, or
          import a whole portfolio from a spreadsheet. Prefer to talk? Call or
          WhatsApp {business.phoneDisplay}.
        </p>
        <Link
          href="/portal/portfolio"
          className="mt-4 inline-block rounded-xl bg-flame-500 px-6 py-3 text-sm font-bold text-white hover:bg-flame-600"
        >
          Open portfolio
        </Link>
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {SECTIONS.map((section) => (
          <Link
            key={section.title}
            href={section.href}
            className="rounded-2xl border-2 border-navy-200 bg-white p-5 hover:border-navy-600"
          >
            <h3 className="text-sm font-extrabold text-navy-900">{section.title}</h3>
            <p className="mt-1 text-sm text-navy-600">{section.description}</p>
            <p className="mt-3 inline-block text-xs font-bold text-flame-600 underline">Open</p>
          </Link>
        ))}
        <div className="rounded-2xl border-2 border-navy-200 bg-white p-5">
          <h3 className="text-sm font-extrabold text-navy-900">Contact BSCJ</h3>
          <p className="mt-1 text-sm text-navy-600">
            About a job, a property or an invoice. Quote the job reference if you have one.
          </p>
          <p className="mt-3 text-sm font-bold text-navy-900">
            <a href={`tel:${business.phone}`} className="underline">{business.phoneDisplay}</a>
            {" · "}
            <a href={business.whatsappHref} className="underline">WhatsApp</a>
          </p>
        </div>
      </div>
    </main>
    </>
  );
}
