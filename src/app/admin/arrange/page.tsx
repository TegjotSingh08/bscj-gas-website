import type { Metadata } from "next";
import Link from "next/link";

import { Badge, CouldNotRead, Empty, OpsHeader, type Tone } from "@/components/ops/ui";
import { requireAdmin } from "@/lib/auth/session";
import { bookingConfig } from "@/lib/booking/config";
import { tenantsMayChooseTimes } from "@/lib/config/tenant-requests";
import { productFor } from "@/lib/booking/products";
import { CONTACT_OUTCOMES } from "@/lib/jobs/arrange";
import { listTenantBooked, listToArrange, type ArrangeRow, type TenantBookedRow } from "@/lib/jobs/arrange-queries";
import { AdminNav } from "../AdminNav";
import { LogContact } from "../jobs/LogContact";
import { PrepareMessage } from "../jobs/TenantRequestControls";

export const metadata: Metadata = {
  title: "To arrange",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

const when = (value: Date) => value.toLocaleString("en-GB", { timeZone: bookingConfig.timeZone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const daysSince = (value: Date, now: Date) => Math.floor((now.getTime() - value.getTime()) / 86_400_000);

/**
 * What stands between each request and a visit.
 *
 * One line per job: whose move it is and what the move is. Booking, access,
 * keys and invitations are all still done on the job's own page, by the
 * controls that already exist there. This only finds the work.
 */
export default async function ArrangePage() {
  const { user, scope } = await requireAdmin();
  const [rows, booked] = await Promise.all([listToArrange(scope), listTenantBooked(scope)]);
  const office = rows?.filter((r) => r.step.owner === "office") ?? [];
  const tenant = rows?.filter((r) => r.step.owner === "tenant") ?? [];
  const now = new Date();

  return (
    <>
      <AdminNav userName={user.name} current="arrange" />
      <main className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6 lg:pt-8">
        <OpsHeader title="To arrange" intro="Visits with something still to settle: a time, a way in, or a set of keys." />
        {!tenantsMayChooseTimes() && (
          <p role="status" className="ops-panel mt-5 p-4 text-sm">
            <strong>Tenants cannot choose a time online yet.</strong> This office and the website do not share one diary, so invitations are held and not sent. Phone the tenant, check Website bookings, and book the time they agree.
          </p>
        )}
        {rows === null ? (
          <div className="mt-6"><CouldNotRead what="This list" /></div>
        ) : (
          <>
            <Group title="Your move" empty="Nothing is waiting on the office." rows={office} now={now} />
            <Group title="Waiting on a tenant" empty="No tenant has a link they have not used." rows={tenant} now={now} />
          </>
        )}
        <TenantBooked rows={booked} />
      </main>
    </>
  );
}

const DIARY: Readonly<Record<TenantBookedRow["diary"], { tone: Tone; label: string }>> = {
  synced: { tone: "good", label: "Appointment confirmed" },
  pending: { tone: "warn", label: "Time chosen, not in the diary yet" },
  failed: { tone: "bad", label: "Time chosen, could not be put in the diary" },
  not_required: { tone: "neutral", label: "Time chosen" },
};

/** Where a request goes once its tenant has chosen, so it does not simply vanish from the lists above. */
function TenantBooked({ rows }: { rows: TenantBookedRow[] | null }) {
  return (
    <section className="mt-6" aria-label="Booked by the tenant">
      <h2 className="text-lg font-extrabold">Booked by the tenant <span className="ops-muted text-base font-semibold">{rows?.length ?? ""}</span></h2>
      {rows === null ? (
        <div className="mt-3"><CouldNotRead what="This list" /></div>
      ) : rows.length === 0 ? (
        <div className="mt-3"><Empty>No visit to come was chosen by a tenant.</Empty></div>
      ) : (
        <ul className="mt-3 grid gap-3">
          {rows.map((row) => (
            <li key={row.jobId} className="ops-panel flex flex-wrap items-start justify-between gap-3 p-4 text-sm sm:p-5" data-diary={row.diary}>
              <div className="min-w-0">
                <Link href={`/admin/jobs/${row.jobId}`} className="ops-link text-base">{row.reference}</Link>
                <p className="mt-1 font-semibold">{row.start.toLocaleString("en-GB", { timeZone: bookingConfig.timeZone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</p>
                <p className="[overflow-wrap:anywhere]">{row.address}</p>
                <p className="ops-muted">{productFor(row.productId).subjectName}{row.organisationName ? ` for ${row.organisationName}` : ""}</p>
              </div>
              <Badge tone={DIARY[row.diary].tone}>{DIARY[row.diary].label}</Badge>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Group({ title, empty, rows, now }: { title: string; empty: string; rows: ArrangeRow[]; now: Date }) {
  return (
    <section className="mt-6" aria-label={title}>
      <h2 className="text-lg font-extrabold">{title} <span className="ops-muted text-base font-semibold">{rows.length}</span></h2>
      {rows.length === 0 ? (
        <div className="mt-3"><Empty>{empty}</Empty></div>
      ) : (
        <ul className="mt-3 grid gap-3">
          {rows.map((row) => (
            <li key={row.jobId} className="ops-panel p-4 sm:p-5" data-step={row.step.code}>
              <div className="grid gap-x-6 gap-y-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
                <div className="min-w-0 text-sm">
                  <Link href={`/admin/jobs/${row.jobId}`} className="ops-link text-base">{row.reference}</Link>
                  <p className="mt-1 font-semibold [overflow-wrap:anywhere]">{row.address}</p>
                  <p className="ops-muted">{productFor(row.productId).subjectName} for {row.organisationName ?? (row.request ? "a private landlord" : "a private customer")}</p>
                  <p className="ops-muted">
                    Requested {daysSince(row.createdAt, now) === 0 ? "today" : `${daysSince(row.createdAt, now)} days ago`}
                    {row.completeByDate && <>, wanted by {row.completeByDate}</>}
                  </p>
                </div>
                <div className="min-w-0 text-sm">
                  <Badge tone={row.step.owner === "office" ? "warn" : "neutral"}>{row.step.title}</Badge>
                  <p className="mt-2 leading-relaxed">{row.step.next}</p>
                  {(row.tenantName || row.tenantPhone) && (
                    <p className="mt-2">
                      Tenant: {row.tenantName ?? "name not given"}
                      {row.tenantPhone && <>, <a href={`tel:${row.tenantPhone.replace(/\s/g, "")}`} className="ops-link">{row.tenantPhone}</a></>}
                    </p>
                  )}
                  {row.invitedAt && <p className="ops-muted mt-1">Link sent {when(row.invitedAt)}</p>}
                  {row.lastContact && row.lastContactAt && <p className="ops-muted mt-1">Last contact {when(row.lastContactAt)}: {CONTACT_OUTCOMES[row.lastContact].toLowerCase()}</p>}
                  {row.step.code === "check_request" && <Link href={`/admin/jobs/${row.jobId}`} className="ops-button mt-3">Check the request<span className="sr-only"> {row.reference}</span></Link>}
                  {row.canMessage && <PrepareMessage jobId={row.jobId} reference={row.reference} />}
                  {row.canMessage && <LogContact jobId={row.jobId} reference={row.reference} />}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
