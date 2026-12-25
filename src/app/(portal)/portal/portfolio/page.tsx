import type { Metadata } from "next";
import Link from "next/link";

import { PropertyTick, SelectProperties } from "@/components/portal/SelectProperties";
import { requireAgent } from "@/lib/auth/session";
import { propertiesWithOpenWork } from "@/lib/jobs/batch-service";
import { listPortfolio, portfolioSummary } from "@/lib/portfolio/queries";
import { deadlineRisk } from "@/lib/compliance/renewal";
import { shortDate } from "@/lib/portal/dashboard";
import { PortalNav } from "../PortalNav";

export const metadata: Metadata = {
  title: "Portfolio",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

/** Today, in the booking timezone, as the risk calculation expects it. */
function todayIso(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

const RISK_STYLE: Record<string, string> = {
  overdue: "bg-flame-400/25 text-navy-900 ring-1 ring-inset ring-flame-500",
  urgent: "bg-flame-400/20 text-flame-700",
  approaching: "bg-navy-100 text-navy-800",
  normal: "bg-navy-50 text-navy-700",
};

/**
 * The portfolio.
 *
 * Every property the agency holds, with the three things they actually need at
 * a glance: who owns it, who is in it, and when its certificate runs out. The
 * compliance column is sorted to the top of attention by colour rather than by
 * order, so the list stays in address order and stays scannable.
 *
 * `requireAgent()` supplies the organisation. It is never read from the URL —
 * there is no organisation in the URL at all, which is the simplest way to
 * guarantee one cannot be substituted.
 */
export default async function PortfolioPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { user, organisationId, organisationName } = await requireAgent();
  const { q = "" } = await searchParams;

  const [rows, summary, openWork] = await Promise.all([
    listPortfolio(organisationId, q),
    portfolioSummary(organisationId),
    propertiesWithOpenWork(organisationId),
  ]);

  const today = todayIso();
  const tick = (row: NonNullable<typeof rows>[number]) => (
    <PropertyTick id={row.id} label={`${row.houseOrName} ${row.street}, ${row.postcode}`} open={openWork?.has(row.id) ?? false} />
  );

  return (
    <>
      <PortalNav
        organisationName={organisationName}
        userName={user.name}
        current="portfolio"
      />

      <main id="portal-main" tabIndex={-1} className="focus:outline-none mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-8 sm:pt-10">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-black tracking-tight text-navy-900 sm:text-4xl">Portfolio</h1>
            {summary && (
              <p className="mt-1 text-sm text-navy-700">
                {summary.properties}{" "}
                {summary.properties === 1 ? "property" : "properties"} ·{" "}
                {summary.landlords}{" "}
                {summary.landlords === 1 ? "landlord" : "landlords"} ·{" "}
                {summary.withTenant} with a tenant on file ·{" "}
                {summary.withCompliance} with a certificate date
              </p>
            )}
          </div>
          <div className="grid w-full grid-cols-2 gap-3 sm:flex sm:w-auto">
            <Link href="/portal/records" className="col-span-2 inline-flex min-h-12 items-center justify-center rounded-xl border border-edge px-5 py-3 text-sm font-bold text-navy-900 hover:border-navy-600">Download records</Link>
            <Link
              href="/portal/portfolio/import"
              className="inline-flex items-center justify-center text-center min-h-12 rounded-xl border border-edge px-5 py-3 text-sm font-bold text-navy-900 hover:border-navy-600"
            >
              Import properties
            </Link>
            <Link
              href="/portal/portfolio/new"
              className="inline-flex items-center justify-center text-center min-h-12 rounded-xl bg-flame-500 px-5 py-3 text-sm font-bold text-navy-900 hover:bg-flame-400"
            >
              Add property
            </Link>
          </div>
        </div>

        <form method="get" className="mt-6 flex gap-2">
          <input
            type="search"
            name="q"
            defaultValue={q}
            placeholder="Search address, postcode, landlord or tenant"
            aria-label="Search the portfolio"
            className="min-h-12 w-full rounded-xl border border-edge bg-white px-4 py-3 text-base text-navy-900 placeholder:text-navy-700/75 focus:border-navy-900 focus:outline-none"
          />
          <button
            type="submit"
            className="min-h-12 rounded-xl border border-edge px-5 py-2.5 text-sm font-bold text-navy-900 hover:border-navy-600"
          >
            Search
          </button>
        </form>

        {rows === null ? (
          <p className="mt-6 rounded-xl bg-navy-50 px-4 py-3 text-sm text-navy-700">
            The portfolio is temporarily unavailable.
          </p>
        ) : rows.length === 0 && q ? (
          <div className="mt-6 rounded-3xl bg-white shadow-card ring-1 ring-navy-900/5 p-8 text-center">
            <p className="text-sm text-navy-700">
              Nothing matched “{q}”.
            </p>
            <Link
              href="/portal/portfolio"
              className="mt-2 inline-block text-sm font-bold text-navy-900 underline"
            >
              Clear the search
            </Link>
          </div>
        ) : rows.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-dashed border-edge bg-white p-8 text-center">
            <h2 className="text-lg font-extrabold text-navy-900">
              Add your first property
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-navy-700">
              Enter a postcode and we fill in the rest. Add the landlord and the
              tenant as you go, and the certificate date if you have it — that
              is what lets us tell you when a renewal is coming.
            </p>
            <Link
              href="/portal/portfolio/new"
              className="mt-5 inline-flex min-h-12 items-center rounded-xl bg-flame-500 px-6 py-3 text-sm font-bold text-navy-900 hover:bg-flame-400"
            >
              Add property
            </Link>
          </div>
        ) : (
          <SelectProperties>
            {/* Phones: a card per property, so nothing scrolls sideways. */}
            <ul className="mt-6 grid gap-3 md:hidden">
              {rows.map((row) => {
                const risk = row.dueDate ? deadlineRisk(row.dueDate, today) : null;
                return (
                  <li key={row.id} className="rounded-3xl bg-white shadow-card ring-1 ring-navy-900/5 p-4">
                    <div className="flex items-start gap-1">
                      {tick(row)}
                      <Link href={`/portal/portfolio/${row.id}`} className="block min-w-0 break-words py-2 text-base font-extrabold text-navy-900 underline">
                        {row.houseOrName} {row.street}
                      </Link>
                    </div>
                    <p className="text-sm text-navy-700">{[row.town, row.postcode].filter(Boolean).join(", ")}</p>
                    <p className="mt-2 text-sm text-navy-800">
                      Landlord:{" "}
                      <Link href={`/portal/landlords/${row.landlordId}`} className="font-semibold underline">
                        {row.landlordName}
                      </Link>
                    </p>
                    <p className="text-sm text-navy-800">
                      Tenant: {row.tenantName ? row.tenantName : row.tenancyId ? "unnamed" : "none on file"}
                    </p>
                    <p className="mt-2">
                      {row.dueDate ? (
                        <span className={`inline-block rounded-lg px-2.5 py-1 text-sm font-bold ${RISK_STYLE[risk ?? "normal"]}`}>
                          CP12 due {shortDate(row.dueDate)}
                          {risk === "overdue" ? " · overdue" : ""}
                        </span>
                      ) : (
                        <span className="inline-block rounded-lg bg-navy-100 px-2.5 py-1 text-sm font-bold text-navy-900">CP12 date not on file</span>
                      )}
                    </p>
                  </li>
                );
              })}
            </ul>

            <div className="mt-6 hidden overflow-x-auto rounded-3xl bg-white shadow-card ring-1 ring-navy-900/5 md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-navy-200 bg-navy-50 text-xs uppercase tracking-wide text-navy-700">
                  <tr>
                    <th className="w-11 py-3 pl-4"><span className="sr-only">Select</span></th>
                    <th className="px-4 py-3 font-bold">Property</th>
                    <th className="px-4 py-3 font-bold">Landlord</th>
                    <th className="px-4 py-3 font-bold">Tenant</th>
                    <th className="px-4 py-3 font-bold">CP12 due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-navy-100">
                  {rows.map((row) => {
                    const risk = row.dueDate ? deadlineRisk(row.dueDate, today) : null;
                    return (
                      <tr key={row.id} className="hover:bg-navy-50">
                        <td className="py-2 pl-4">{tick(row)}</td>
                        <td className="px-4 py-3">
                          <Link href={`/portal/portfolio/${row.id}`} className="font-bold text-navy-900 underline">
                            {row.houseOrName} {row.street}
                          </Link>
                          <p className="text-xs text-navy-700">{[row.town, row.postcode].filter(Boolean).join(", ")}</p>
                        </td>
                        <td className="px-4 py-3 text-navy-800">
                          <Link href={`/portal/landlords/${row.landlordId}`} className="underline">
                            {row.landlordName}
                          </Link>
                        </td>
                        <td className="px-4 py-3 text-navy-800">
                          {row.tenantName ? row.tenantName : row.tenancyId ? <span className="text-navy-700">Tenant unnamed</span> : <span className="text-navy-700">No tenant on file</span>}
                        </td>
                        <td className="px-4 py-3">
                          {row.dueDate ? (
                            <span className={`inline-block rounded-lg px-2.5 py-1 text-xs font-bold ${RISK_STYLE[risk ?? "normal"]}`}>
                              {shortDate(row.dueDate)}
                              {risk === "overdue" ? " · overdue" : ""}
                            </span>
                          ) : (
                            // Never "compliant" and never "overdue" by assumption.
                            <span className="inline-block rounded-lg bg-navy-100 px-2.5 py-1 text-xs font-bold text-navy-900">Not on file</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </SelectProperties>
        )}
      </main>
    </>
  );
}
