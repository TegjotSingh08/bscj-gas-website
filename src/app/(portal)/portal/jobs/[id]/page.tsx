import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { requireAgent } from "@/lib/auth/session";
import { getAgencyJob } from "@/lib/jobs/portal-queries";
import { listAgencyJobCertificates } from "@/lib/documents/certificates";
import { productFor } from "@/lib/booking/products";
import { fetchRecordedException } from "@/lib/notifications/outbox";
import { LateBookingNotice } from "@/components/jobs/LateBookingNotice";
import { AccessCard } from "@/components/access/AccessCard";
import { accessInitialFromView } from "@/lib/access/form";
import { ChangeAccess } from "./ChangeAccess";
import { getJobAccess } from "@/lib/access/service";
import { PortalNav } from "../../PortalNav";
import { ReassignTenant } from "./ReassignTenant";
import { FurtherWork } from "./FurtherWork";
import { agencyPaysForJob, agencyRemedials } from "@/lib/jobs/remedial-actions";
import { describeCustomerStatus } from "@/lib/jobs/customer-status";
import { includesGasSafetyRecord } from "@/lib/booking/products";
import { shortDate, jobTone } from "@/lib/portal/dashboard";
import { Icon } from "@/components/ui/Icon";

export const metadata: Metadata = {
  title: "Job",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

const londonTime = (value: Date) =>
  value.toLocaleString("en-GB", { timeZone: "Europe/London", dateStyle: "full", timeStyle: "short" });

const money = (pence: number) => `£${(pence / 100).toFixed(2)}`;

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="border-b border-navy-100 py-3 last:border-0 sm:grid sm:grid-cols-5 sm:gap-4">
      <dt className="text-xs font-bold uppercase tracking-wide text-navy-700 sm:col-span-2 sm:pt-0.5">{label}</dt>
      <dd className="mt-0.5 text-sm font-semibold text-navy-900 [overflow-wrap:anywhere] sm:col-span-3 sm:mt-0">{value ?? "—"}</dd>
    </div>
  );
}

/**
 * One job, read-only.
 *
 * Confirmation that the request landed and what it will cost. Rescheduling,
 * cancelling and messaging belong to later phases and are deliberately absent:
 * adding a mutation before the lifecycle rules are wired in is the fastest way
 * to put a job into a state `assertTransition` would have refused.
 */
export default async function AgencyJobPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { user, organisationId, organisationName } = await requireAgent();
  const { id } = await params;

  const found = await getAgencyJob(organisationId, id);
  if (!found) notFound();

  /*
    Scoped by the organisation in its own `WHERE`, not filtered after. The
    job was already proved to be theirs above; this proves the certificate
    is too, which is the check that matters when a document is about to be
    offered for download.
  */
  const certificates = await listAgencyJobCertificates(organisationId, id);
  // Scoped to this agency inside the query; the key-safe code is never returned to it.
  const access = await getJobAccess(id, { kind: "agency", organisationId });
  // Only what BSCJ has asked about; scoped to this agency inside the query.
  const [furtherWork, agencyPays] = await Promise.all([agencyRemedials(organisationId, id), agencyPaysForJob(organisationId, id)]);

  const {
    job,
    property,
    landlord,
    priceSnapshot,
    invitation,
    tenantEmailMissing,
    tenantReplaced,
    currentTenant,
    cancelledAppointment,
  } = found;
  const status = describeCustomerStatus(
    job.lifecycleStatus,
    /* "We will contact the tenant" is only true when there is one. */
    Boolean(invitation) && Boolean(job.tenancyId) && !tenantReplaced,
    tenantEmailMissing,
  );
  const product = productFor(job.productId);

  /*
    The agency sees the same facts BSCJ does, minus the notification plumbing:
    whether their own alert was accepted by a provider is our operational
    detail, not theirs.
  */
  const exception = job.deadlineExceptionAt
    ? await fetchRecordedException(job.id, job.appointmentStart)
    : null;

  return (
    <>
      <PortalNav
        organisationName={organisationName}
        userName={user.name}
        current="jobs"
      />

      <main id="portal-main" tabIndex={-1} className="focus:outline-none mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-8 sm:pt-10">
        <Link href="/portal/jobs" className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-navy-700 hover:text-navy-900">
          <Icon name="back" className="h-4 w-4" />
          Jobs
        </Link>

        <div className="mt-1">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-flame-700">{product.name}</p>
            <h1 className="mt-1 text-3xl font-black tracking-tight text-navy-900 sm:text-4xl">{job.reference}</h1>
            <p className="mt-1 text-sm text-navy-700">
              {property.houseOrName} {property.street}, {property.postcode} · quote the reference if you call us.
            </p>
          </div>
        </div>

        <div className="relative mt-6 overflow-hidden rounded-3xl bg-white p-5 pl-7 shadow-card ring-1 ring-navy-900/5 sm:p-6 sm:pl-8">
          <span aria-hidden className={`absolute inset-y-0 left-0 w-2 ${jobTone(job.lifecycleStatus) === "attention" ? "bg-flame-500" : jobTone(job.lifecycleStatus) === "active" ? "bg-trust-600" : "bg-navy-600"}`} />
          <p className="text-lg font-extrabold tracking-tight text-navy-900">{status.title}</p>
          <p className="mt-1 text-sm leading-relaxed text-navy-700">{status.detail}</p>
          {cancelledAppointment && (
            <p className="mt-2 text-sm text-navy-800">
              <strong>Appointment cancelled.</strong> The visit on {londonTime(cancelledAppointment)} is not going ahead.
            </p>
          )}
          {tenantReplaced &&
            ["tenant_outreach", "awaiting_tenant", "scheduled", "engineer_assigned", "draft"].includes(
              job.lifecycleStatus,
            ) && (
              <div className="mt-2 text-sm text-navy-800">
                <p>
                  <strong>The tenant has changed.</strong> This job was booked
                  for the previous tenant, who has moved out. They are no longer
                  contacted about it and their links no longer work, and nothing
                  has been passed to the new tenant.
                </p>
                {currentTenant ? (
                  <>
                    <p className="mt-1">
                      Choose below to give it to the current tenant — any
                      appointment already in the diary is kept, so check it with
                      them. Or cancel the job.
                    </p>
                    <ReassignTenant
                      jobId={job.id}
                      currentTenantName={currentTenant.name}
                    />
                  </>
                ) : (
                  <p className="mt-1">
                    There is no current tenant on the{" "}
                    <Link
                      href={`/portal/portfolio/${property.id}`}
                      className="font-bold text-navy-900 underline"
                    >
                      property
                    </Link>
                    . Add one first, then come back here.
                  </p>
                )}
              </div>
            )}
          {tenantEmailMissing &&
            ["tenant_outreach", "awaiting_tenant", "scheduled"].includes(
              job.lifecycleStatus,
            ) && (
              <p className="mt-2 text-sm text-navy-800">
                <strong>To let them choose online:</strong> add the tenant&rsquo;s email on{" "}
                <Link
                  href={`/portal/portfolio/${property.id}`}
                  className="font-bold text-navy-900 underline"
                >
                  the property
                </Link>{" "}
                (Change tenant); BSCJ can then send the invitation. Or give
                the tenant reference <strong>{job.reference}</strong> and the
                property postcode to choose a time at{" "}
                <Link href="/schedule" className="font-bold text-navy-900 underline">
                  /schedule
                </Link>
                .
              </p>
            )}
        </div>

        {exception && (
          <LateBookingNotice
            exception={exception}
            notifications={[]}
            audience="agent"
          />
        )}

        {furtherWork === null ? (
          <p role="status" className="mt-6 rounded-3xl bg-white p-5 text-sm font-semibold text-navy-900 shadow-card ring-1 ring-navy-900/5">
            Further work on this job could not be loaded just now. Please try again, or call us.
          </p>
        ) : (
          furtherWork.length > 0 && (
            <FurtherWork jobId={job.id} items={furtherWork} agencyPays={agencyPays} finished={job.lifecycleStatus === "completed" || job.lifecycleStatus === "cancelled"} />
          )
        )}

        <div className="mt-6 grid gap-6 lg:grid-cols-3 lg:items-start">
          <div className="space-y-6 lg:col-span-2">
        <div className="[&>*]:!mt-0 space-y-3">
        {access && <AccessCard access={access} viewer="agency" />}
        {access &&
          !["in_progress", "remedial_required", "completed", "cancelled"].includes(job.lifecycleStatus) &&
          accessInitialFromView(access) && (
            <ChangeAccess
              jobId={job.id}
              occupancy={access.occupancy}
              existing={accessInitialFromView(access)!}
              waitingOnTenant={job.lifecycleStatus === "tenant_outreach" || job.lifecycleStatus === "awaiting_tenant"}
            />
          )}

        </div>
        <section className="rounded-3xl bg-white p-5 shadow-card ring-1 ring-navy-900/5 sm:p-7">
          <h2 className="text-lg font-extrabold tracking-tight text-navy-900">Work requested</h2>
          <dl className="mt-2">
            <Row label="Service" value={product.name} />
            <Row
              label="Appliances"
              value={
                job.applianceCount === null
                  ? "Not priced by appliance"
                  : String(job.applianceCount)
              }
            />
            <Row
              label="Needed"
              value={
                job.requestedAsap
                  ? "As soon as possible"
                  : (job.completeByDate ?? "—")
              }
            />
            <Row
              label="Appointment"
              value={
                job.appointmentStart
                  ? londonTime(job.appointmentStart)
                  : job.lifecycleStatus === "cancelled"
                    ? "Cancelled"
                    : cancelledAppointment
                      ? "Cancelled, no new time yet"
                      : "Not yet arranged"
              }
            />
          </dl>
        </section>

        {(includesGasSafetyRecord(job.productId) || certificates.length > 0) && (
        <section className="rounded-3xl bg-white p-5 shadow-card ring-1 ring-navy-900/5 sm:p-7">
          <h2 className="text-lg font-extrabold tracking-tight text-navy-900">
            Gas safety record
          </h2>
          {/*
            Released certificates only, and only this organisation's. A PDF
            that has been uploaded but not yet reviewed does not appear here
            at all — not greyed out, not "pending", not mentioned. Until
            somebody at BSCJ has read it, there is nothing to tell an agency
            about, and a document listed before it is checked is one that
            gets forwarded to a landlord.
          */}
          {certificates.length === 0 ? (
            <p className="mt-2 text-sm text-navy-700">
              No certificate has been issued for this job yet. It appears here
              once the inspection has been carried out and the record checked.
            </p>
          ) : (
            <ul className="mt-2 grid gap-3">
              {certificates.map((cert) => (
                <li
                  key={cert.id}
                  className={`rounded-xl border-2 px-4 py-3 ${
                    cert.status === "issued"
                      ? "border-trust-600 bg-trust-50"
                      : "border-navy-200 bg-white"
                  }`}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm font-extrabold text-navy-900">
                      {cert.certificateNumber}
                      {cert.version > 1 && ` · version ${cert.version}`}
                    </p>
                    <p className="text-xs font-bold uppercase tracking-wide text-navy-700">
                      {cert.status === "issued" ? "Current" : "Superseded"}
                    </p>
                  </div>
                  <dl className="mt-1">
                    <Row label="Inspection date" value={shortDate(cert.inspectionDate)} />
                    <Row label="Next due" value={shortDate(cert.nextDueDate)} />
                    {cert.correctionReason && (
                      <Row label="Correction" value={cert.correctionReason} />
                    )}
                  </dl>
                  {cert.documentId && (
                    <a
                      href={`/api/documents/${cert.documentId}`}
                      target="_blank"
                      rel="noopener"
                      className="mt-2 inline-flex min-h-12 items-center rounded-xl bg-flame-500 px-5 py-2.5 text-sm font-extrabold text-navy-900 hover:bg-flame-400"
                    >
                      Open the certificate
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
        )}

          </div>
          <div className="space-y-6">
        <section className="rounded-3xl bg-white p-5 shadow-card ring-1 ring-navy-900/5 sm:p-7">
          <h2 className="text-lg font-extrabold tracking-tight text-navy-900">Property</h2>
          <dl className="mt-2">
            <Row
              label="Address"
              value={
                <Link
                  href={`/portal/portfolio/${property.id}`}
                  className="font-bold text-navy-900 underline"
                >
                  {property.houseOrName} {property.street}
                </Link>
              }
            />
            <Row label="Postcode" value={property.postcode} />
            <Row label="Landlord" value={landlord.name} />
          </dl>
        </section>

        <section className="rounded-3xl bg-white p-5 shadow-card ring-1 ring-navy-900/5 sm:p-7">
          <h2 className="text-lg font-extrabold tracking-tight text-navy-900">Price</h2>
          <dl className="mt-2">
            <Row label="Total" value={money(job.priceTotalPence)} />
            {/*
              Read from the frozen snapshot, never re-resolved. What this job
              costs is what it cost when it was booked, whatever the price list
              says later.
            */}
            <Row
              label="Rate"
              value={
                priceSnapshot
                  ? priceSnapshot.source === "agreement"
                    ? `${money(priceSnapshot.unitPricePence)} — your account rate`
                    : `${money(priceSnapshot.unitPricePence)} — standard price`
                  : "—"
              }
            />
            {priceSnapshot && priceSnapshot.extraChargePence > 0 && (
              <Row
                label="Extra appliances"
                value={money(priceSnapshot.extraChargePence)}
              />
            )}
            <Row label="Payment" value="After completion" />
          </dl>
        </section>
          </div>
        </div>
      </main>
    </>
  );
}


