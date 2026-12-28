import Link from "next/link";

import { StatusBadge } from "@/components/ops/StatusBadge";
import { Badge } from "@/components/ops/ui";
import { Icon } from "@/components/ui/Icon";
import { bookingConfig } from "@/lib/booking/config";
import { productFor } from "@/lib/booking/products";
import { isoDateInZone, timeLabelInZone } from "@/lib/booking/time";
import type { EngineerJobRow } from "@/lib/jobs/engineer-queries";
import type { WebsiteVisit } from "@/lib/ops/engineer-website-visits";

const TZ = bookingConfig.timeZone;

export const addressOf = (job: { houseOrName: string | null; street: string | null; town?: string | null }) =>
  [[job.houseOrName, job.street].filter(Boolean).join(" "), job.town].filter(Boolean).join(", ");

export const shortDay = (value: Date) =>
  value.toLocaleDateString("en-GB", { timeZone: TZ, weekday: "short", day: "numeric", month: "short", ...(isoDateInZone(value, TZ).slice(0, 4) === isoDateInZone(new Date(), TZ).slice(0, 4) ? {} : { year: "numeric" }) });

export const mapsLink = (address: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

/** Whose visit it is, said only when it is not the reader's own. */
export function Whose({ job, userId }: { job: { assignedEngineerId: string | null; assignedTo: string | null }; userId: string }) {
  if (job.assignedEngineerId === userId) return null;
  return <Badge tone={job.assignedEngineerId ? "neutral" : "warn"}>{job.assignedEngineerId ? (job.assignedTo ?? "Another engineer") : "Nobody assigned"}</Badge>;
}

/** One visit as a full card: the time, the place, how to get in and who to ring. */
export function VisitCard({ job, userId }: { job: EngineerJobRow; userId: string }) {
  const phone = job.tenantPhone ?? job.customerPhone;
  const whom = job.tenantPhone ? (job.tenantName ?? "the tenant") : (job.customerName ?? "the customer");
  const address = addressOf(job);
  return (
    <article className="ops-panel min-w-0 overflow-hidden">
      <Link href={`/engineer/jobs/${job.id}`} className="block p-4 hover:bg-navy-50 sm:p-5">
        <span className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-2xl font-extrabold">{job.appointmentStart ? timeLabelInZone(job.appointmentStart, TZ) : "No time"}</span>
          <span className="flex flex-wrap gap-2">
            <Whose job={job} userId={userId} />
            <StatusBadge status={job.lifecycleStatus} />
          </span>
        </span>
        <span className="mt-2 block text-base font-bold">{address}</span>
        <span className="block text-base font-extrabold tracking-wide">{job.postcode}</span>
        <span className="ops-muted mt-1 block text-sm">
          {productFor(job.productId).subjectName} · {job.reference}
        </span>
        {job.accessNotes && <span className="ops-inset mt-3 block px-3 py-2 text-sm">Access: {job.accessNotes}</span>}
      </Link>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 px-4 pb-4 sm:flex sm:flex-wrap sm:px-5">
        <Link href={`/engineer/jobs/${job.id}`} className="ops-button col-span-2" data-variant="primary">Open the job</Link>
        {phone && <a href={`tel:${phone}`} className="ops-button min-w-0"><Icon name="phone" className="h-4 w-4 shrink-0" /><span className="truncate">Ring {whom}</span></a>}
        <a href={mapsLink(`${address}, ${job.postcode}`)} target="_blank" rel="noopener noreferrer" className={phone ? "ops-button" : "ops-button col-span-2"}>Map</a>
      </div>
    </article>
  );
}

/** One visit as a line in a list. */
export function VisitRow({ job, userId, withDay = false }: { job: EngineerJobRow; userId: string; withDay?: boolean }) {
  return (
    <Link href={`/engineer/jobs/${job.id}`} className="ops-panel ops-row grid min-h-14 grid-cols-[4.25rem_minmax(0,1fr)] items-start gap-3 px-4 py-3 text-sm">
      <span className="min-w-0">
        <span className="block text-base font-extrabold">{job.appointmentStart ? timeLabelInZone(job.appointmentStart, TZ) : "—"}</span>
        {withDay && <span className="ops-muted block text-xs font-semibold">{job.appointmentStart ? shortDay(job.appointmentStart) : "No date yet"}</span>}
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span className="block font-bold">{addressOf(job)}, {job.postcode}</span>
        <span className="ops-muted block">{[productFor(job.productId).subjectName, job.customerName, job.reference].filter(Boolean).join(" · ")}</span>
        <span className="mt-1.5 flex flex-wrap gap-2">
          <StatusBadge status={job.lifecycleStatus} />
          <Whose job={job} userId={userId} />
        </span>
      </span>
    </Link>
  );
}

/** A booking from the website that the office has not added yet. Shown as what it is, never as a job. */
export function WebsiteRow({ visit, withDay = false }: { visit: WebsiteVisit; withDay?: boolean }) {
  return (
    <Link href={`/engineer/website/${encodeURIComponent(visit.reference)}`} className="ops-panel ops-row grid min-h-14 grid-cols-[4.25rem_minmax(0,1fr)] items-start gap-3 px-4 py-3 text-sm">
      <span className="min-w-0">
        <span className="block text-base font-extrabold">{timeLabelInZone(visit.start, TZ)}</span>
        {withDay && <span className="ops-muted block text-xs font-semibold">{shortDay(visit.start)}</span>}
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span className="block font-bold">{visit.address ?? "Address not given"}</span>
        <span className="ops-muted block">{[visit.productId ? productFor(visit.productId).subjectName : visit.serviceText, visit.customerName, visit.reference].filter(Boolean).join(" · ")}</span>
        <span className="mt-1.5 flex flex-wrap gap-2"><Badge tone="warn">Website booking, not added yet</Badge></span>
      </span>
    </Link>
  );
}
