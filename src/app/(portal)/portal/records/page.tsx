import type { Metadata } from "next";

import { requireAgent } from "@/lib/auth/session";
import { bookingConfig } from "@/lib/booking/config";
import { isoDateInZone } from "@/lib/booking/time";
import { Panel, PageHeader } from "@/components/ui/Panel";
import { findCertificates } from "@/lib/export/queries";
import { CERTIFICATE_LIMITS, overLimit, readCertificateFilter } from "@/lib/export/rows";
import { listLandlords } from "@/lib/portfolio/queries";
import { PortalNav } from "../PortalNav";

export const metadata: Metadata = {
  title: "Download your records",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

/**
 * An agency's records, to take away and use beside whatever it already runs on.
 *
 * The certificates are chosen first and counted here, so somebody asking for
 * too many is told before they press download rather than after. The download
 * itself works everything out again from the session.
 *
 * Plain `<a>` links rather than `next/link`: each address answers with a file,
 * and prefetching one would make it, and record it, without anybody asking.
 */

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** The same day last year, as a place to start. Shown in the form and editable. */
function yearBefore(iso: string): string {
  const day = iso.slice(4) === "-02-29" ? "-02-28" : iso.slice(4);
  return `${Number(iso.slice(0, 4)) - 1}${day}`;
}

const FIELD = "mt-1 block min-h-12 w-full rounded-xl border border-edge bg-white px-3 py-2 text-base font-normal text-navy-900";
const DOWNLOAD = "inline-flex min-h-12 items-center justify-center rounded-xl bg-flame-500 px-5 py-3 text-center text-sm font-extrabold text-navy-900 hover:bg-flame-400 active:bg-flame-600";

export default async function RecordsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { user, organisationId, organisationName } = await requireAgent();
  const query = await searchParams;
  const today = isoDateInZone(new Date(), bookingConfig.timeZone);

  // Only an untouched page gets the starting dates. A date somebody cleared means no limit on that side.
  const untouched = query.from === undefined && query.to === undefined && query.landlord === undefined;
  const asked = untouched ? { from: yearBefore(today), to: today, landlord: "" } : { from: one(query.from) ?? "", to: one(query.to) ?? "", landlord: one(query.landlord) ?? "" };

  const parsed = readCertificateFilter(asked);
  const [landlords, found] = await Promise.all([listLandlords(organisationId).catch(() => null), parsed.ok ? findCertificates(organisationId, parsed.filter) : null]);

  const refused = !parsed.ok
    ? parsed.message
    : !found
      ? "We could not count your certificates just now. Please try again in a few minutes."
      : overLimit(found.length, found.reduce((sum, c) => sum + (c.sizeBytes ?? 0), 0));
  const count = found?.length ?? 0;
  const superseded = found?.filter((c) => c.status !== "issued").length ?? 0;
  const href = `/api/portal/records/certificates?${new URLSearchParams(asked)}`;

  return (
    <>
      <PortalNav organisationName={organisationName} userName={user.name} current="renewals" />
      <main id="portal-main" tabIndex={-1} className="focus:outline-none mx-auto max-w-3xl px-4 pb-16 pt-6 sm:px-8 sm:pt-10">
        <PageHeader title="Download your records" intro="Take your gas safety records out as ordinary files, to use beside the software you already have." />

        <div className="mt-8 space-y-8">
          <Panel title="Property register" headingId="register" description="A spreadsheet (CSV) of every property in your portfolio, with one row for each service.">
            <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-navy-700">
              <li>It has the address, landlord name, renewal date, last inspection, latest certificate number and any work in hand.</li>
              <li>A blank means we have nothing on file for that column. It does not mean that nothing is needed.</li>
              <li>Tenant names and contact details are left out, so the file is easier to share.</li>
            </ul>
            <a href="/api/portal/records/register" className={`mt-5 w-full sm:w-auto ${DOWNLOAD}`}>
              Download property register
            </a>
          </Panel>

          <Panel title="Certificates" headingId="certificates" description="The certificate PDFs we have released to you, in one ZIP file. Choose dates, a landlord, or both.">
            <form method="get" className="grid grid-cols-2 items-end gap-3">
              <label className="text-sm font-bold text-navy-900">
                Inspected from
                <input type="date" name="from" defaultValue={asked.from} className={FIELD} />
              </label>
              <label className="text-sm font-bold text-navy-900">
                to
                <input type="date" name="to" defaultValue={asked.to} className={FIELD} />
              </label>
              <label className="col-span-2 text-sm font-bold text-navy-900">
                Landlord
                <select name="landlord" defaultValue={asked.landlord} className={FIELD}>
                  <option value="">All landlords</option>
                  {(landlords ?? []).map((landlord) => (
                    <option key={landlord.id} value={landlord.id}>
                      {landlord.name}
                      {landlord.company ? ` (${landlord.company})` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" className="col-span-2 min-h-12 rounded-xl bg-navy-900 px-6 py-2.5 text-sm font-extrabold text-white hover:bg-navy-700 active:bg-navy-800 sm:col-span-1">
                Find certificates
              </button>
              <p className="col-span-2 text-sm leading-relaxed text-navy-700">
                Leave a date blank for no limit on that side. One download holds up to {CERTIFICATE_LIMITS.files} certificates and {CERTIFICATE_LIMITS.bytes / 1024 / 1024} MB.
              </p>
            </form>

            <div className="mt-5 border-t border-navy-100 pt-5" aria-live="polite">
              {refused ? (
                <p role="alert" className="rounded-xl border-l-4 border-flame-600 bg-flame-400/15 p-4 text-sm font-semibold text-navy-900">
                  {refused}
                </p>
              ) : count === 0 ? (
                <p className="text-sm text-navy-700">No released certificate matches that choice.</p>
              ) : (
                <>
                  <p className="text-sm text-navy-900">
                    <strong>
                      {count} certificate{count === 1 ? "" : "s"}
                    </strong>
                    {superseded > 0 && `, including ${superseded} since replaced by a corrected version. ${superseded === 1 ? "Its file name says" : "Their file names say"} SUPERSEDED`}.
                  </p>
                  <a href={href} className={`mt-3 w-full sm:w-auto ${DOWNLOAD}`}>
                    Download certificates
                  </a>
                </>
              )}
            </div>
          </Panel>
        </div>
      </main>
    </>
  );
}
