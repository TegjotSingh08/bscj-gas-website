import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Badge, CouldNotRead, OpsHeader, OpsPanel } from "@/components/ops/ui";
import { requireEngineer } from "@/lib/auth/session";
import { bookingConfig } from "@/lib/booking/config";
import { productFor } from "@/lib/booking/products";
import { isoDateInZone } from "@/lib/booking/time";
import { engineerView } from "@/lib/engineers/lead";
import { websiteVisitsFor } from "@/lib/ops/engineer-website-visits";
import { EngineerNav } from "../../EngineerNav";
import { mapsLink } from "../../Visits";

export const metadata: Metadata = {
  title: "Website booking",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

/** One booking from the public website, for a lead engineer. To read: the office adds it to the jobs. */
export default async function EngineerWebsiteVisitPage({ params }: { params: Promise<{ reference: string }> }) {
  const session = await requireEngineer();
  const { lead } = await engineerView(session);
  if (!lead) notFound();
  const { reference } = await params;
  const website = await websiteVisitsFor(lead);
  const visit = website.status === "ok" ? website.visits.find((v) => v.reference === decodeURIComponent(reference)) : undefined;
  if (website.status !== "unavailable" && !visit) notFound();

  const when = visit?.start.toLocaleString("en-GB", { timeZone: bookingConfig.timeZone, dateStyle: "full", timeStyle: "short" });
  return (
    <>
      <EngineerNav user={session.user} lead={lead} current="calendar" />
      <main className="mx-auto max-w-3xl px-4 pb-10 pt-6 sm:px-6 lg:pt-8">
        <Link href={visit ? `/engineer/calendar?day=${isoDateInZone(visit.start, bookingConfig.timeZone)}` : "/engineer/calendar"} className="ops-link inline-flex min-h-11 items-center text-sm">Back to the calendar</Link>
        {!visit ? <CouldNotRead what="This booking" /> : (
          <>
            <OpsHeader title={visit.address ?? visit.reference} intro={when} />
            <p className="mt-3"><Badge tone="warn">Website booking, not added yet</Badge></p>
            <div className="mt-4 flex flex-wrap gap-2">
              {visit.phone && <a href={`tel:${visit.phone}`} className="ops-button" data-variant="primary">Ring {visit.customerName ?? "the customer"}</a>}
              {visit.address && <a href={mapsLink(visit.address)} target="_blank" rel="noopener noreferrer" className="ops-button">Map</a>}
            </div>
            <OpsPanel title="The visit" id="visit" className="mt-4">
              <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
                {([
                  ["Service", visit.productId ? productFor(visit.productId).name : visit.serviceText],
                  ["Customer", visit.customerName],
                  ["Phone", visit.phone],
                  ["Tenant", visit.tenant],
                  ["Access notes", visit.accessNotes],
                  ["Reference", visit.reference],
                ] as const).map(([label, value]) => (
                  <div key={label} className="min-w-0">
                    <dt className="ops-muted text-xs font-semibold">{label}</dt>
                    <dd className="[overflow-wrap:anywhere]">{value ?? "Not given"}</dd>
                  </div>
                ))}
              </dl>
            </OpsPanel>
            <p className="ops-inset mt-4 px-4 py-3 text-sm leading-relaxed">
              This came from the website’s calendar. Once the office adds it to the jobs and gives it to you, you can start the visit and fill in its certificate here.
            </p>
          </>
        )}
      </main>
    </>
  );
}
