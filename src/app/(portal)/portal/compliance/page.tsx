import type { Metadata } from "next";
import Link from "next/link";

import { bookingConfig } from "@/lib/booking/config";
import { isoDateInZone } from "@/lib/booking/time";
import { business } from "@/lib/business";
import { requireAgent } from "@/lib/auth/session";
import {
  DEFAULT_PAGE_SIZE,
  listDueWork,
  resolveRange,
  type DueBucket,
} from "@/lib/compliance/due-work";
import { LinkButton } from "@/components/ui/Button";
import { Panel, PageHeader, StatStrip } from "@/components/ui/Panel";
import { RenewalRow } from "@/components/portal/RenewalRow";
import { PropertyTick, SelectProperties } from "@/components/portal/SelectProperties";
import { shortDate } from "@/lib/portal/dashboard";
import { PortalNav } from "../PortalNav";

export const metadata: Metadata = {
  title: "Renewals",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

/**
 * What needs renewing across the agency's own properties.
 *
 * The agency's version of the office's renewals list, and the question an agency
 * most wants answered: *which of my properties need a certificate, and is anything
 * already booked?* It reuses the office query, scoped to the signed-in agency's
 * organisation — taken from the session by `requireAgent()`, never from the
 * address — so the rows, the page count and every total are this agency's alone.
 *
 * **It lists, links, and starts a request. It contacts nobody, and it invents nothing.** "Due soon"
 * is the date range shown at the top and editable by the person looking (the
 * default, today to sixty days ahead, is a starting view, not BSCJ's policy). A date
 * is only ever one that is on file — from a certificate BSCJ released, or one the
 * agency imported or entered. A property with no date says so, because that is a
 * real and actionable state.
 */


function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function RenewalsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user, organisationId, organisationName } = await requireAgent();
  const query = await searchParams;

  const today = isoDateInZone(new Date(), bookingConfig.timeZone);
  const range = resolveRange(one(query.from), one(query.to), today);
  const page = Math.max(0, Number.parseInt(one(query.page) ?? "0", 10) || 0);

  const result = await listDueWork({
    organisationId,
    range,
    today,
    includeLater: false,
    page,
    pageSize: DEFAULT_PAGE_SIZE,
  });

  const rows = result?.rows ?? [];
  const summary = result?.summary;
  const link = (p: number) =>
    `/portal/compliance?from=${range.from}&to=${range.to}${p > 0 ? `&page=${p}` : ""}`;

  const groups: { bucket: DueBucket; title: string; blurb: string }[] = [
    { bucket: "overdue", title: "Overdue", blurb: "The date on file has passed." },
    { bucket: "in_range", title: "Due within your date range", blurb: `${shortDate(range.from)} to ${shortDate(range.to)}.` },
    { bucket: "unknown", title: "No date on file", blurb: "We do not know when these are next due. Book an inspection, or tell us the date of the last certificate." },
  ];

  return (
    <>
      <PortalNav organisationName={organisationName} userName={user.name} current="renewals" />
      <main id="portal-main" tabIndex={-1} className="focus:outline-none mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-8 sm:pt-10">
        <PageHeader
          title="Renewals"
          intro="Upcoming and overdue certificate renewals."
          actions={<LinkButton href="/portal/records">Download records</LinkButton>}
        />

        <form method="get" className="mt-6 grid grid-cols-2 items-end gap-3 rounded-3xl bg-white p-5 shadow-card ring-1 ring-navy-900/5 sm:flex sm:flex-wrap sm:p-6">
          <label className="text-sm font-bold text-navy-900">
            Due from
            <input type="date" name="from" defaultValue={range.from} className="mt-1 block min-h-12 w-full rounded-xl border border-edge px-3 py-2 text-base font-normal text-navy-900" />
          </label>
          <label className="text-sm font-bold text-navy-900">
            to
            <input type="date" name="to" defaultValue={range.to} className="mt-1 block min-h-12 w-full rounded-xl border border-edge px-3 py-2 text-base font-normal text-navy-900" />
          </label>
          <button type="submit" className="col-span-2 min-h-12 rounded-xl bg-navy-900 px-6 py-2.5 text-sm font-extrabold text-white transition-colors hover:bg-navy-700 active:bg-navy-800 sm:col-span-1">
            Show
          </button>
          <p className="col-span-2 text-sm leading-relaxed text-navy-700 sm:basis-full">Dates are those on file, from certificates BSCJ has released or that you entered or imported. Overdue and undated properties are always shown.</p>
        </form>

        {!result ? (
          <p role="alert" className="mt-6 rounded-xl border-l-4 border-flame-600 bg-flame-400/15 p-4 text-sm font-semibold text-navy-900">
            We could not load your renewals just now. Please try again, or call {business.phoneDisplay}.
          </p>
        ) : (
          <>
            <div className="mt-6">
              <StatStrip columns={3}>
                {[
                  ["Overdue", summary?.overdue ?? 0, true],
                  ["Due soon", summary?.inRange ?? 0, false],
                  ["No date on file", summary?.unknown ?? 0, false],
                ].map(([label, value, attention]) => (
                  <div key={String(label)} className="px-5 py-4 sm:px-6">
                    <p className="flex items-center gap-2 text-sm font-semibold text-navy-700">
                      {attention && Number(value) > 0 && <span aria-hidden className="h-2 w-2 rounded-full bg-flame-500" />}
                      {label}
                    </p>
                    <p className={`mt-1 text-3xl font-black tabular-nums tracking-tight ${attention && Number(value) > 0 ? "text-flame-700" : "text-navy-900"}`}>{value}</p>
                  </div>
                ))}
              </StatStrip>
            </div>

            {rows.length === 0 && (
              <p className="mt-6 rounded-3xl bg-white p-6 text-sm text-navy-700 shadow-card ring-1 ring-navy-900/5">
                Nothing is overdue or due in this range, and every property has a date on file.
              </p>
            )}

            {rows.length > 0 && (
              <SelectProperties>
                <div className="mt-4 space-y-8">
                  {groups.map((group) => {
                    const inGroup = rows.filter((row) => row.bucket === group.bucket);
                    if (inGroup.length === 0) return null;
                    return (
                      <Panel key={group.bucket} title={group.title} description={group.blurb} headingId={`g-${group.bucket}`}>
                        <ul className="-mt-1">
                          {inGroup.map((row) => (
                            <RenewalRow
                              key={row.key}
                              row={row}
                              today={today}
                              landlordLabel
                              select={<PropertyTick id={row.propertyId} label={`${row.houseOrName} ${row.street}, ${row.postcode}`} open={row.jobs.length > 0} />}
                            />
                          ))}
                        </ul>
                      </Panel>
                    );
                  })}
                </div>
              </SelectProperties>
            )}

            {result.totalPages > 1 && (
              <nav className="mt-8 flex items-center justify-between text-sm font-bold" aria-label="Pages">
                {page > 0 ? <Link href={link(page - 1)} className="underline">← Previous</Link> : <span />}
                <span className="text-navy-700">Page {page + 1} of {result.totalPages}</span>
                {page + 1 < result.totalPages ? <Link href={link(page + 1)} className="underline">Next →</Link> : <span />}
              </nav>
            )}
          </>
        )}
      </main>
    </>
  );
}
