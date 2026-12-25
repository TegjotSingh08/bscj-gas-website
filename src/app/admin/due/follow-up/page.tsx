import type { Metadata } from "next";
import Link from "next/link";

import { Badge, CouldNotRead, Empty, OpsHeader } from "@/components/ops/ui";
import { STATUS_LABELS } from "@/components/jobs/JobLabels";
import { PropertyTick, SelectProperties } from "@/components/portal/SelectProperties";
import { requireAdmin } from "@/lib/auth/session";
import { bookingConfig } from "@/lib/booking/config";
import { productFor } from "@/lib/booking/products";
import { isoDateInZone } from "@/lib/booking/time";
import { resolveRange, type DueBucket } from "@/lib/compliance/due-work";
import { listOrganisationsForAdmin } from "@/lib/organisations/admin";
import { dueWording } from "@/lib/portal/dashboard";
import { followUpQueue, type FollowUpRow } from "@/lib/renewal-followup/queue";
import { AdminNav } from "../../AdminNav";

export const metadata: Metadata = { title: "Renewal follow-up", robots: { index: false, follow: false, nocache: true } };
export const dynamic = "force-dynamic";

/**
 * One agency's renewals, ready to talk through with it on the phone.
 *
 * Reading only. Ticking properties leads to a page that shows everything that
 * would be requested, and nothing is made until that page is confirmed.
 */

const BUCKET: Record<DueBucket, { label: string; tone: "warn" | "neutral" }> = {
  overdue: { label: "Overdue", tone: "warn" },
  in_range: { label: "Due soon", tone: "neutral" },
  later: { label: "Later", tone: "neutral" },
  unknown: { label: "No date on file", tone: "warn" },
};

export default async function FollowUpPage({ searchParams }: { searchParams: Promise<{ org?: string; from?: string; to?: string; page?: string }> }) {
  const { user } = await requireAdmin();
  const query = await searchParams;
  const today = isoDateInZone(new Date(), bookingConfig.timeZone);
  const range = resolveRange(query.from, query.to, today);
  const page = Math.max(0, Number.parseInt(query.page ?? "0", 10) || 0);

  const agencies = (await listOrganisationsForAdmin().catch(() => null))?.filter((agency) => agency.isActive) ?? null;
  const agency = agencies?.find((candidate) => candidate.id === query.org) ?? null;
  const queue = agency ? await followUpQueue({ organisationId: agency.id, range, today, page }) : null;
  const linkTo = (target: number) => `/admin/due/follow-up?${new URLSearchParams({ org: agency?.id ?? "", from: range.from, to: range.to, page: String(target) })}`;

  return (
    <>
      <AdminNav userName={user.name} current="due" />
      <main className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6 lg:pt-8">
        <Link href="/admin/due" className="ops-link inline-flex min-h-11 items-center text-sm">Renewals due</Link>
        <OpsHeader title="Renewal follow-up" intro="One agency at a time: what is due, what is already in hand, and what is missing. Nothing here contacts anybody." />

        {agencies === null ? (
          <div className="mt-6"><CouldNotRead what="The list of agencies" /></div>
        ) : (
          <form method="get" className="ops-panel mt-6 flex flex-wrap items-end gap-4 p-4 sm:p-5">
            <label className="min-w-[min(16rem,100%)] flex-1 text-sm font-bold">
              Agency
              <select name="org" defaultValue={agency?.id ?? ""} required className="mt-1 min-h-11 w-full rounded-lg border border-edge bg-white px-3 text-base font-normal">
                <option value="" disabled>Choose an agency</option>
                {agencies.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
              </select>
            </label>
            <label className="min-w-0 max-w-full text-sm font-bold">Due from<input type="date" name="from" defaultValue={range.from} className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-edge bg-white px-3 text-base font-normal" /></label>
            <label className="min-w-0 max-w-full text-sm font-bold">Due to<input type="date" name="to" defaultValue={range.to} className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-edge bg-white px-3 text-base font-normal" /></label>
            <button type="submit" className="ops-button" data-variant="primary">Show</button>
          </form>
        )}

        {query.org && agencies && !agency && <p role="alert" className="mt-6 font-semibold">That agency was not found, or is switched off.</p>}
        {agency && queue === null && <div className="mt-6"><CouldNotRead what="This agency’s renewals" /></div>}

        {agency && queue && (
          <>
            <p className="mt-6 text-sm" data-testid="follow-up-counts">
              <strong>{queue.summary.overdue}</strong> overdue, <strong>{queue.summary.inRange}</strong> due in these dates, <strong>{queue.summary.unknown}</strong> with no date on file. Each service counts once.
            </p>
            <p className="ops-muted mt-1 text-sm">
              No date on file means only that we do not know. It does not say whether a property has a certificate.
              No timetable for reminding agencies has been agreed, so nothing is chased automatically.
            </p>
            {queue.rows.length === 0 ? (
              <div className="mt-6"><Empty>Nothing is overdue, due in these dates, or missing a date.</Empty></div>
            ) : (
              <SelectProperties action="/admin/due/follow-up/request">
                <input type="hidden" name="org" value={agency.id} />
                <ul className="mt-4 grid gap-3">
                  {queue.rows.map((row) => <Row key={row.key} row={row} today={today} />)}
                </ul>
              </SelectProperties>
            )}
            {queue.totalPages > 1 && (
              <nav aria-label="Pages" className="mt-6 flex flex-wrap items-center justify-between gap-3 text-sm">
                {page > 0 ? <Link href={linkTo(page - 1)} className="ops-button">Previous</Link> : <span />}
                <span>Page {page + 1} of {queue.totalPages}</span>
                {page + 1 < queue.totalPages ? <Link href={linkTo(page + 1)} className="ops-button">Next</Link> : <span />}
              </nav>
            )}
          </>
        )}
      </main>
    </>
  );
}

function Row({ row, today }: { row: FollowUpRow; today: string }) {
  const address = [`${row.houseOrName} ${row.street}`, row.town, row.postcode].filter(Boolean).join(", ");
  const ready = !row.missing && row.jobs.length === 0;
  return (
    <li className="ops-panel flex gap-3 p-4 sm:p-5" data-bucket={row.bucket}>
      {ready ? <PropertyTick id={row.propertyId} label={address} open={false} /> : <span aria-hidden className="-ml-2 hidden w-11 shrink-0 sm:block" />}
      <div className="grid min-w-0 flex-1 gap-x-6 gap-y-2 text-sm lg:grid-cols-2">
        <div className="min-w-0">
          <p className="text-base font-bold [overflow-wrap:anywhere]">{address}</p>
          <p className="ops-muted">Landlord: {row.landlordName}</p>
        </div>
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2">
            <Badge tone={BUCKET[row.bucket].tone}>{BUCKET[row.bucket].label}</Badge>
            <span className="font-semibold">{row.productId ? productFor(row.productId).subjectName : "No service recorded"}{row.dueDate && `, ${dueWording(row.dueDate, today).replace(" — ", ", ")}`}</span>
          </p>
          {row.jobs.map((job) => (
            <p key={job.id} className="mt-1">In hand: <Link href={`/admin/jobs/${job.id}`} className="ops-link">{job.reference}</Link>, {STATUS_LABELS[job.status].toLowerCase()}</p>
          ))}
          {row.missing && row.jobs.length === 0 && <p className="mt-1 font-semibold">{row.missing}</p>}
          {row.note && row.jobs.length === 0 && <p className="ops-muted mt-1">{row.note}</p>}
        </div>
      </div>
    </li>
  );
}
