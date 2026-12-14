import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { requireAgent } from "@/lib/auth/session";
import { getProperty } from "@/lib/portfolio/queries";
import { deadlineRisk } from "@/lib/compliance/renewal";
import { productFor } from "@/lib/booking/products";
import { shortDate } from "@/lib/portal/dashboard";
import { PortalNav } from "../../PortalNav";
import { Icon } from "@/components/ui/Icon";
import { Panel } from "@/components/ui/Panel";
import { Pill } from "@/components/ui/Pill";
import { LinkButton } from "@/components/ui/Button";
import { dueWording } from "@/lib/portal/dashboard";
import {
  ComplianceForm,
  OccupancyForm,
  EditPropertyForm,
  TenancyForm,
  TenantChannelForm,
  TenantContactForm,
} from "./PropertyForms";
import { customerStatusLabel } from "@/lib/jobs/customer-status";

export const metadata: Metadata = {
  title: "Property",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

function todayIso(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function Row({ label, value, stacked = false }: { label: string; value: React.ReactNode; stacked?: boolean }) {
  return (
    <div className={`border-b border-navy-100 py-3 last:border-0 ${stacked ? "" : "sm:grid sm:grid-cols-5 sm:gap-4"}`}>
      <dt className={`text-xs font-bold uppercase tracking-wide text-navy-700 ${stacked ? "" : "sm:col-span-2 sm:pt-0.5"}`}>
        {label}
      </dt>
      <dd className={`mt-0.5 text-sm font-semibold text-navy-900 [overflow-wrap:anywhere] ${stacked ? "" : "sm:col-span-3 sm:mt-0"}`}>
        {value ?? "—"}
      </dd>
    </div>
  );
}

/**
 * One property.
 *
 * Three things are kept visibly apart, because they change independently and
 * on different timescales: **the property**, **who owns it**, and **who lives
 * in it**. Collapsing the tenancy into the property is what makes a system
 * overwrite a tenant and lose last year's contact.
 *
 * The tenancy history is shown in full for the same reason. A closed tenancy
 * is not clutter — it is the answer to "who did we write to last time".
 */
export default async function PropertyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { user, organisationId, organisationName } = await requireAgent();
  const { id } = await params;

  /*
    "Not yours" and "no such property" are the same answer, decided inside the
    query by the organisation filter. Distinguishing them would turn an id in
    the address bar into a probe for which records exist.
  */
  const found = await getProperty(organisationId, id);
  if (!found) notFound();

  const { property, landlord, tenancies, current, activeCycle, jobs } = found;
  const risk = activeCycle ? deadlineRisk(activeCycle.dueDate, todayIso()) : null;
  const past = tenancies.filter((tenancy) => tenancy.endedOn !== null);

  return (
    <>
      <PortalNav
        organisationName={organisationName}
        userName={user.name}
        current="portfolio"
      />

      <main id="portal-main" tabIndex={-1} className="focus:outline-none mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-8 sm:pt-10">
        <Link href="/portal/portfolio" className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-navy-700 hover:text-navy-900">
          <Icon name="back" className="h-4 w-4" />
          Portfolio
        </Link>

        <div className="mt-1 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="break-words text-3xl font-black tracking-tight text-navy-900 sm:text-4xl">
              {property.houseOrName} {property.street}
            </h1>
            <p className="mt-1 text-base text-navy-700">{[property.town, property.postcode].filter(Boolean).join(", ")}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Pill tone={property.occupancyStatus === "unconfirmed" ? "neutral" : "waiting"}>
                {property.occupancyStatus === "occupied" ? "Occupied" : property.occupancyStatus === "vacant" ? "Vacant" : "Occupancy not confirmed"}
              </Pill>
              {activeCycle && (
                <Pill tone={risk === "overdue" || risk === "urgent" ? "attention" : "waiting"}>
                  {risk === "overdue" ? "CP12 overdue" : `CP12 due ${shortDate(activeCycle.dueDate)}`}
                </Pill>
              )}
              {!activeCycle && <Pill tone="neutral">No certificate date</Pill>}
            </div>
          </div>
          <LinkButton href={`/portal/portfolio/${property.id}/book`} variant="primary" className="w-full sm:w-auto">
            <Icon name="plus" className="h-5 w-5" />
            Book work
          </LinkButton>
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-3 lg:items-start">
          {/* Right column on a laptop; first on a phone, because the certificate date is what an agent came to check. */}
          <div className="space-y-6 lg:col-start-3 lg:row-start-1">
            <Panel title="Certificate" headingId="cert">
              {activeCycle ? (
                <>
                  <p className="text-3xl font-black tracking-tight text-navy-900">{shortDate(activeCycle.dueDate)}</p>
                  <p className={`mt-1 text-sm font-bold ${risk === "overdue" ? "text-flame-700" : "text-navy-700"}`}>{dueWording(activeCycle.dueDate, todayIso()).split(" — ")[1]}</p>
                  <dl className="mt-4">
                    <Row stacked label="Last inspected" value={activeCycle.inspectionDate ? shortDate(activeCycle.inspectionDate) : null} />
                    <Row
                      stacked
                      label="Source"
                      value={
                        /*
                          `manual` covers two different things: a date the agency
                          typed, and a date an administrator read off a certificate
                          at release. Only the second has a certificate behind it,
                          and saying "entered by your agency" about that was wrong.
                        */
                        activeCycle.certificateId
                          ? "From the gas safety record BSCJ released"
                          : activeCycle.dueDateSource === "manual"
                            ? "Entered by your agency"
                            : "Derived from a completed inspection"
                      }
                    />
                  </dl>
                </>
              ) : (
                <p className="text-sm leading-relaxed text-navy-700">
                  No certificate date on file. We will not guess one — add it and we will tell you when the renewal is coming.
                </p>
              )}
              <div className="mt-4">
                <ComplianceForm propertyId={property.id} dueDate={activeCycle?.dueDate ?? null} />
              </div>
            </Panel>

            <Panel title="Occupancy" headingId="occupancy-h">
              <div id="occupancy" className="scroll-mt-4">
                <p className="text-sm leading-relaxed text-navy-700">
                  {property.occupancyStatus === "occupied" && "You have told us the property is occupied."}
                  {property.occupancyStatus === "vacant" && "You have told us the property is vacant."}
                  {property.occupancyStatus === "unconfirmed" &&
                    (current
                      ? "Not confirmed. A tenant is on file, but we only treat a property as occupied or vacant when you say so."
                      : "Not confirmed. Having no tenant on file does not mean the property is vacant, and it is never treated as permission to enter.")}{" "}
                  This is separate from <em>how</em> we get in, which you choose when you book work.
                </p>
                <OccupancyForm propertyId={property.id} occupancy={property.occupancyStatus} hasTenant={Boolean(current)} />
              </div>
            </Panel>
          </div>

          <div className="space-y-6 lg:col-span-2 lg:row-start-1">
            <Panel title="Current tenancy" headingId="tenancy">
              {current ? (
                <dl>
                  <Row label="Name" value={current.name ?? "Not given"} />
                  <Row label="Mobile" value={current.phone} />
                  <Row label="Email" value={current.email} />
                  <Row label="Started" value={current.startedOn} />
                  <Row label="Notes" value={current.notes} />
                </dl>
              ) : (
                <p className="text-sm leading-relaxed text-navy-700">
                  No tenant on file. The property may be empty, or the details may not have reached you yet — either is fine, but we will need a mobile before a tenant can choose their own appointment.
                </p>
              )}

              <div className="mt-4 flex flex-wrap gap-3">
                {current && (
                  <TenantContactForm
                    propertyId={property.id}
                    tenant={{
                      id: current.id,
                      name: current.name,
                      email: current.email,
                      phone: current.phone,
                      startedOn: current.startedOn,
                      notes: current.notes,
                      updatedAt: current.updatedAt.toISOString(),
                    }}
                  />
                )}
                <TenancyForm propertyId={property.id} hasCurrent={Boolean(current)} />
              </div>
              {current && (
                <TenantChannelForm
                  propertyId={property.id}
                  tenant={{ id: current.id, channel: current.messageChannel, hasPermission: Boolean(current.smsPermissionAt) }}
                />
              )}

              {past.length > 0 && (
                <div className="mt-6 border-t border-navy-100 pt-4">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-navy-700">Previous tenancies</h3>
                  {/* Kept, never overwritten: it is what makes "who did we contact last year" answerable. */}
                  <ul className="mt-2 divide-y divide-navy-100">
                    {past.map((tenancy) => (
                      <li key={tenancy.id} className="py-2 text-sm text-navy-700">
                        <span className="font-bold text-navy-900">{tenancy.name ?? "Unnamed tenant"}</span>
                        {tenancy.phone ? ` · ${tenancy.phone}` : ""}
                        <span className="block text-xs text-navy-700">
                          {tenancy.startedOn ?? "start not recorded"} to {tenancy.endedOn}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Panel>

            <Panel title="Jobs" headingId="jobs-h">
              {jobs.length === 0 ? (
                <p className="text-sm text-navy-700">
                  No work booked for this property yet.{" "}
                  <Link href={`/portal/portfolio/${property.id}/book`} className="font-bold text-navy-900 underline decoration-flame-500 decoration-2 underline-offset-4">
                    Book work
                  </Link>
                  .
                </p>
              ) : (
                <ul className="divide-y divide-navy-100">
                  {jobs.map((job) => (
                    <li key={job.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0">
                      <span>
                        <Link href={`/portal/jobs/${job.id}`} className="font-extrabold text-navy-900 underline decoration-flame-500 decoration-2 underline-offset-4">
                          {job.reference}
                        </Link>
                        <span className="text-sm text-navy-700"> · {productFor(job.productId).subjectName}</span>
                      </span>
                      <span className="text-sm font-semibold text-navy-900">{customerStatusLabel(job.lifecycleStatus)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel title="Property and landlord" headingId="details">
              <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
                <div>
                  <h3 className="text-xs font-extrabold uppercase tracking-[0.12em] text-navy-700">Property</h3>
                  <dl className="mt-1">
                    <Row label="Address" value={`${property.houseOrName} ${property.street}`} />
                    <Row label="Town" value={property.town} />
                    <Row label="Postcode" value={property.postcode} />
                    <Row label="Access notes" value={property.accessNotes} />
                  </dl>
                  <div className="mt-3">
                    <EditPropertyForm propertyId={property.id} property={property} />
                  </div>
                </div>
                <div>
                  <h3 className="text-xs font-extrabold uppercase tracking-[0.12em] text-navy-700">Landlord</h3>
                  <dl className="mt-1">
                    <Row
                      label="Name"
                      value={
                        <Link href={`/portal/landlords/${landlord.id}`} className="font-extrabold text-navy-900 underline decoration-flame-500 decoration-2 underline-offset-4">
                          {landlord.name}
                        </Link>
                      }
                    />
                    <Row label="Company" value={landlord.company} />
                    <Row label="Email" value={landlord.email} />
                    <Row label="Phone" value={landlord.phone} />
                  </dl>
                </div>
              </div>
            </Panel>
          </div>
        </div>
      </main>
    </>
  );
}
