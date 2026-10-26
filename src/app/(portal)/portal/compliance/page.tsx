import type { Metadata } from "next";
import Link from "next/link";

import { bookingConfig } from "@/lib/booking/config";
import { isoDateInZone } from "@/lib/booking/time";
import { productFor } from "@/lib/booking/products";
import { business } from "@/lib/business";
import { requireAgent } from "@/lib/auth/session";
import { customerStatusLabel } from "@/lib/jobs/customer-status";
import {
  DEFAULT_PAGE_SIZE,
  listDueWork,
  resolveRange,
  type DueBucket,
  type DueWorkRow,
} from "@/lib/compliance/due-work";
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
 * **It lists and links. It contacts nobody, and it invents nothing.** "Due soon"
 * is the date range shown at the top and editable by the person looking (the
 * default, today to sixty days ahead, is a starting view, not BSCJ's policy). A date
 * is only ever one that is on file — from a certificate BSCJ released, or one the
 * agency imported or entered. A property with no date says so, because that is a
 * real and actionable state.
 */

const BUCKET_STYLE: Record<DueBucket, string> = {
  overdue: "border-flame-500 bg-flame-400/10",
  in_range: "border-navy-300 bg-white",
  later: "border-navy-100 bg-white",
  unknown: "border-navy-200 bg-navy-50",
};

function longDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

function dueWording(row: DueWorkRow, today: string): string {
  if (!row.dueDate) return "No date on file";
  const days = daysBetween(today, row.dueDate);
  if (days < 0) return `${longDate(row.dueDate)} — ${-days} day${days === -1 ? "" : "s"} overdue`;
  if (days === 0) return `${longDate(row.dueDate)} — due today`;
  return `${longDate(row.dueDate)} — in ${days} day${days === 1 ? "" : "s"}`;
}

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
    { bucket: "in_range", title: "Due in the range you chose", blurb: `Between ${longDate(range.from)} and ${longDate(range.to)}.` },
    { bucket: "unknown", title: "No date on file", blurb: "We do not know when these are next due. Book an inspection, or tell us the date of the last certificate." },
  ];

  return (
    <>
      <PortalNav organisationName={organisationName} userName={user.name} current="renewals" />
      <main className="mx-auto max-w-5xl px-4 py-8">
        <h1 className="text-2xl font-extrabold text-navy-900">Renewals</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-navy-700">
          Each line is one of your properties and one service. Dates come from
          certificates BSCJ has released, or that you imported or entered — we
          never guess one. Nothing here contacts anybody or books anything; open a
          property to request work. Prefer to talk? Call or WhatsApp {business.phoneDisplay}.
        </p>

        <form method="get" className="mt-5 flex flex-wrap items-end gap-3 rounded-2xl border-2 border-navy-200 bg-white p-4">
          <label className="text-xs font-bold uppercase tracking-wide text-navy-600">
            Due from
            <input type="date" name="from" defaultValue={range.from} className="mt-1 block rounded-lg border-2 border-navy-200 px-3 py-2 text-sm font-normal normal-case text-navy-900" />
          </label>
          <label className="text-xs font-bold uppercase tracking-wide text-navy-600">
            to
            <input type="date" name="to" defaultValue={range.to} className="mt-1 block rounded-lg border-2 border-navy-200 px-3 py-2 text-sm font-normal normal-case text-navy-900" />
          </label>
          <button type="submit" className="rounded-xl bg-navy-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-navy-800">
            Show
          </button>
          <p className="basis-full text-xs text-navy-600">
            Showing today ({longDate(today)}) onwards to the end date, as a starting view you can change.
            Overdue properties and those with no date are always shown.
          </p>
        </form>

        {!result ? (
          <p role="alert" className="mt-6 rounded-xl border-2 border-flame-500 bg-flame-400/10 p-4 text-sm font-semibold text-navy-900">
            We could not load your renewals just now. Please try again, or call {business.phoneDisplay}.
          </p>
        ) : (
          <>
            <div className="mt-6 grid gap-4 sm:grid-cols-3">
              {[
                ["Overdue", summary?.overdue ?? 0],
                ["Due in your range", summary?.inRange ?? 0],
                ["No date on file", summary?.unknown ?? 0],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-2xl border-2 border-navy-200 bg-white p-5">
                  <p className="text-xs font-bold uppercase tracking-wide text-navy-600">{label}</p>
                  <p className="mt-1 text-2xl font-extrabold text-navy-900">{value}</p>
                </div>
              ))}
            </div>

            {rows.length === 0 && (
              <p className="mt-6 rounded-2xl border-2 border-navy-200 bg-white p-5 text-sm text-navy-700">
                Nothing is overdue or due in this range, and every property has a date on file.
              </p>
            )}

            {groups.map((group) => {
              const inGroup = rows.filter((row) => row.bucket === group.bucket);
              if (inGroup.length === 0) return null;
              return (
                <section key={group.bucket} className="mt-8" aria-labelledby={`g-${group.bucket}`}>
                  <h2 id={`g-${group.bucket}`} className="text-lg font-extrabold text-navy-900">{group.title}</h2>
                  <p className="text-sm text-navy-600">{group.blurb}</p>
                  <ul className="mt-3 grid gap-3">
                    {inGroup.map((row) => {
                      const service = row.productId ? productFor(row.productId as never)?.name ?? row.productId : "Gas safety certificate (CP12)";
                      return (
                        <li key={row.key} className={`rounded-2xl border-2 p-4 ${BUCKET_STYLE[row.bucket]}`}>
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <Link href={`/portal/portfolio/${row.propertyId}`} className="text-sm font-extrabold text-navy-900 underline">
                                {row.houseOrName} {row.street}, {row.postcode}
                              </Link>
                              <p className="text-sm text-navy-700">
                                {service} · Landlord: {row.landlordName}
                              </p>
                              <p className="mt-1 text-sm font-bold text-navy-900">{dueWording(row, today)}</p>
                            </div>
                            <div className="text-sm">
                              {row.jobs.length > 0 ? (
                                <div>
                                  <p className="text-xs font-bold uppercase tracking-wide text-navy-600">Already in hand</p>
                                  <ul>
                                    {row.jobs.map((job) => (
                                      <li key={job.id}>
                                        <Link href={`/portal/jobs/${job.id}`} className="font-bold underline">
                                          {job.reference}
                                        </Link>{" "}
                                        — {customerStatusLabel(job.status)}
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              ) : (
                                <Link
                                  href={`/portal/portfolio/${row.propertyId}/book`}
                                  className="inline-block rounded-xl bg-flame-500 px-4 py-2 text-sm font-bold text-white hover:bg-flame-600"
                                >
                                  Request work
                                </Link>
                              )}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}

            {result.totalPages > 1 && (
              <nav className="mt-8 flex items-center justify-between text-sm font-bold" aria-label="Pages">
                {page > 0 ? <Link href={link(page - 1)} className="underline">← Previous</Link> : <span />}
                <span className="text-navy-600">Page {page + 1} of {result.totalPages}</span>
                {page + 1 < result.totalPages ? <Link href={link(page + 1)} className="underline">Next →</Link> : <span />}
              </nav>
            )}
          </>
        )}
      </main>
    </>
  );
}
