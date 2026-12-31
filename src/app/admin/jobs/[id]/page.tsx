import type { Metadata } from "next";
import Link from "next/link";
import { agencyNoticeOffers } from "@/lib/agency-notices/service";
import { AgencyNotices } from "../AgencyNotices";
import { notFound } from "next/navigation";

import { requireAdmin } from "@/lib/auth/session";
import { getJob, jobTimeline, listEngineers } from "@/lib/jobs/queries";
import { productFor } from "@/lib/booking/products";
import { bookingConfig } from "@/lib/booking/config";
import {
  fetchNotificationStates,
  fetchRecordedException,
} from "@/lib/notifications/outbox";
import { LateBookingNotice } from "@/components/jobs/LateBookingNotice";
import { JobMessages } from "@/components/jobs/JobMessages";
import { JobTimeline } from "@/components/jobs/JobTimeline";
import {
  DeadlineNote,
} from "@/components/jobs/JobLabels";
import {
  ATTENTION_LABELS,
  ATTENTION_NOTES,
} from "@/lib/jobs/attention";
import { assignRefusal, canAssign, canUnassign, officeFinishRefusal } from "@/lib/jobs/work";
import type { JobLifecycleStatus } from "@/lib/jobs/lifecycle";
import { ResendInvitation } from "../ResendInvitation";
import { AssignEngineer } from "../AssignEngineer";
import { FinishVisit } from "../FinishVisit";
import { canUploadCertificate } from "@/lib/documents/release";
import { officeRecordState } from "@/lib/documents/draft-gaps";
import { OfficeCertificate } from "../OfficeCertificate";
import {
  ReleaseCertificate,
  ReturnForCorrection,
  SendCertificate,
  UpdateRenewal,
} from "../CertificateReview";
import {
  certificateRecipientAddresses,
  latestOpenReturn,
  listJobCertificates,
  listPendingDocuments,
  listReturnedDocuments,
} from "@/lib/documents/certificates";
import { renewalIsOutstanding } from "@/lib/compliance/outstanding";
import { storageStatus } from "@/lib/storage/documents";
import { listJobInvoices } from "@/lib/invoices/invoices";
import { monthlyBillingFor } from "@/lib/invoices/monthly";
import { serviceAddressFacts } from "@/lib/invoices/address-corrections";
import { ServiceAddress } from "../../invoices/ServiceAddress";
import { monthLabel, monthOfInstant } from "@/lib/invoices/monthly-model";
import { formatPence } from "@/lib/invoices/model";
import { RaiseInvoice } from "../RaiseInvoice";
import { JobBillingHold } from "../JobBillingHold";
import { activeHoldsFor } from "@/lib/billing/holds";
import { InvoiceStatusPill } from "../../invoices/StatusPill";
import { Badge, OpsHeader } from "@/components/ops/ui";
import { StatusBadge } from "@/components/ops/StatusBadge";
import { CONTACT_OUTCOMES } from "@/lib/jobs/arrange";
import { arrangeStepFor } from "@/lib/jobs/arrange-queries";
import { jobFacts } from "@/lib/jobs/list-facts";
import { LogContact } from "../LogContact";
import { AcceptRequest, CorrectTenant, PrepareMessage } from "../TenantRequestControls";
import { otherOpenWork } from "@/lib/jobs/tenant-request";
import { FurtherWork } from "../FurtherWork";
import { officeRemedials } from "@/lib/jobs/remedial-actions";
import { isoDateInZone } from "@/lib/booking/time";
import { AdminNav } from "../../AdminNav";
import { AppointmentControls } from "../AppointmentControls";
import { WebsiteEntry } from "../WebsiteEntry";
import { AccessCard } from "@/components/access/AccessCard";
import { accessInitialFromView, toLondonLocalInput } from "@/lib/access/form";
import { getJobAccess } from "@/lib/access/service";
import { engineerSight } from "@/lib/jobs/engineer-visibility";
import { EngineerSightNote } from "../EngineerSightNote";
import { ConfirmCollection, KeysButtons, SetAccess } from "../AccessControls";
import { loadCancellationNotice, loadOfficeFacts } from "@/lib/scheduling/office";
import { canReinvite, externalRefusal, officeOptions } from "@/lib/scheduling/office-effects";
import { loadAvailability } from "@/lib/booking/availability";
import { fetchJobDeadline } from "@/lib/scheduling/deadline-lookup";
import { isDeadlinePast, toNotice } from "@/lib/scheduling/deadline";
import { draftSummaryForOffice } from "@/lib/documents/draft-gaps";
import { DraftSummaryNote } from "../DraftSummaryNote";
import { includesGasSafetyRecord, isProductId } from "@/lib/booking/products";

export const metadata: Metadata = {
  title: "Job",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

const money = (pence: number) => `£${(pence / 100).toFixed(2)}`;

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="border-b border-navy-100 py-2 last:border-0 sm:grid sm:grid-cols-3 sm:gap-4">
      <dt className="text-xs font-bold uppercase tracking-wide text-navy-600">
        {label}
      </dt>
      <dd className="mt-0.5 text-sm text-navy-900 sm:col-span-2 sm:mt-0">
        {value ?? "—"}
      </dd>
    </div>
  );
}

function StateCell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="ops-panel min-w-0 px-4 py-3">
      <dt className="ops-muted text-xs font-semibold">{label}</dt>
      <dd className="mt-1.5">{children}</dd>
    </div>
  );
}

/**
 * One job, in full.
 *
 * It was a read-only check that a website booking had been recorded. It is
 * now the screen somebody runs a job from, and the difference is one
 * mutation: **allocation**. Starting and completing the work belong to
 * whoever is actually standing at the property, so those controls live on the
 * engineer's own screen and are not duplicated here — an administrator who
 * needs them opens `/engineer`, which they are allowed to do, and acts as
 * themselves rather than on somebody's behalf.
 *
 * Everything the allocation controls decide is decided again in the action,
 * from the row. The buttons are rendered from the same pure rules the write
 * enforces, so what is offered and what is permitted cannot drift apart.
 */
export default async function AdminJobPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { user, scope } = await requireAdmin();
  const { id } = await params;

  // Out of scope and non-existent are the same answer, decided in the query.
  const found = await getJob(scope, id);
  if (!found) notFound();

  const {
    job,
    customer,
    property,
    tenancy,
    priceSnapshot,
    engineerName,
    organisationName,
    billedToName,
    risk,
    attention,
  } = found;
  const product = productFor(job.productId);
  const status = job.lifecycleStatus as JobLifecycleStatus;

  const facts = {
    lifecycleStatus: status,
    assignedEngineerId: job.assignedEngineerId,
    hasAppointment: job.appointmentStart !== null,
  };

  const [
    engineers,
    timeline,
    notifications,
    pendingDocuments,
    allCertificates,
    recipients,
    invoices,
    draftSummary,
    returnedDocuments,
    openReturn,
    monthlyBilling,
    invoiceAddresses,
    agencyNotices,
  ] = await Promise.all([
      listEngineers(scope),
      jobTimeline(scope, job.id),
      fetchNotificationStates(job.id),
      listPendingDocuments(job.id),
      listJobCertificates(job.id),
      certificateRecipientAddresses(job.id),
      listJobInvoices(job.id),
      draftSummaryForOffice(job.id),
      listReturnedDocuments(job.id),
      latestOpenReturn(job.id),
      monthlyBillingFor(job.id),
      serviceAddressFacts([job.id]),
      job.agentOrganisationId ? agencyNoticeOffers(job.id) : [],
    ]);

  /*
    "Live" means not voided. A job with a voided invoice and nothing else may
    be invoiced again — which is the whole reason voiding exists — so the
    control is offered from the state of the invoices, not from whether any
    have ever been raised.
  */
  const liveInvoice = invoices.find((invoice) => invoice.status !== "void") ?? null;

  /* Nobody is on it because its time moved in the website calendar, and nothing about who is on it has happened since. */
  const lastAllocation = [...timeline]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .find((entry) => ["job.engineer_assigned", "job.engineer_unassigned", "appointment.matched_to_website"].includes(entry.kind));
  const off = lastAllocation?.detail as { engineerUnassigned?: boolean; previousEngineerId?: string; engineerReasons?: string[] } | null | undefined;
  const engineerTakenOff =
    status === "scheduled" && job.assignedEngineerId === null && lastAllocation?.kind === "appointment.matched_to_website" && off?.engineerUnassigned
      ? { name: engineers.find((engineer) => engineer.id === off.previousEngineerId)?.name ?? null, reasons: (off.engineerReasons ?? []).join(" ") }
      : null;

  const currentCertificate =
    allCertificates.find((c) => c.status === "issued") ?? null;
  const storage = storageStatus();

  /*
    **Was this certificate released without its renewal moving?**

    Read from the records rather than remembered from the release's response.
    A response is transient — refresh the page, or come back tomorrow, and the
    only trace that something was left undone would be gone. An issued
    certificate with no active position pointing at it *is* the state.
  */
  const renewalState = currentCertificate
    ? await renewalIsOutstanding(currentCertificate.id)
    : "resolved";

  /*
    What the outbox says about each recipient, **per certificate version**.
    The key carries the certificate id, so a correction starts with a clean
    slate — which is right: somebody told about the old version should hear
    about the new one.
  */
  const sendStates = (certificateId: string) =>
    notifications
      .filter(
        (n) =>
          n.kind === "certificate-release" &&
          n.idempotencyKey.includes(certificateId),
      )
      .map((n) => ({
        id: n.idempotencyKey,
        recipient: n.recipient,
        approvedAddress: n.recipientAddress,
        state: n.state,
        attempts: n.attempts,
        lastError: n.lastError,
        sentAt: n.sentAt,
      }));

  const when = (value: Date | null) =>
    value
      ? value.toLocaleString("en-GB", {
          timeZone: bookingConfig.timeZone,
          dateStyle: "full",
          timeStyle: "short",
        })
      : null;

  /*
    Only read when the job actually carries an exception, so an ordinary job
    costs nothing extra. The flag is on the row; the detail is on the timeline.
  */
  const exception = job.deadlineExceptionAt
    ? await fetchRecordedException(job.id, job.appointmentStart)
    : null;

  /*
    The office's appointment controls. Facts are read fresh and the same pure
    rules the service enforces decide what is offered. Times are only fetched
    when booking or moving is actually allowed, so a finished job costs no
    calendar read.
  */
  const jobHold = (await activeHoldsFor({ jobId: job.id })).find(
    (hold) => hold.subjectType === "job" && hold.source === "admin",
  );
  const officeFacts = await loadOfficeFacts(job.id);
  const office = officeFacts ? officeOptions(officeFacts) : null;
  /* Held in the website's calendar: read here, changed there. */
  const websiteEntryWhy = externalRefusal(officeFacts?.appointmentSource);
  /* Who would be told of a cancellation, and if nobody can be, why. A failed read offers nothing rather than guessing. */
  const cancellationNotice = job.appointmentStart
    ? await loadCancellationNotice(job.id).catch(() => null)
    : null;
  const schedulable =
    office !== null &&
    isProductId(job.productId) &&
    (office.book.allowed || office.move.allowed);
  const availability = schedulable
    ? await loadAvailability({ productId: product.id, ownJobId: job.id })
    : null;
  const deadlineLookup = schedulable
    ? await fetchJobDeadline(job.id, bookingConfig.timeZone)
    : null;

  // Office view: everything, including key-safe details.
  const access = await getJobAccess(job.id, { kind: "office" });
  const now = new Date();
  const finishable = officeFinishRefusal({ ...facts, hasOpenRemedial: false }, job.appointmentStart, now) === null;
  const recordState = await officeRecordState(job.id);
  const sight = ["completed", "cancelled"].includes(job.lifecycleStatus) ? await engineerSight(job.id) : undefined;
  const [states, arrange, furtherWork] = await Promise.all([
    jobFacts([job.id]).then((all) => all?.get(job.id) ?? null),
    arrangeStepFor(scope, job.id),
    officeRemedials(scope, job.id),
  ]);
  const sameAddress = arrange?.step.code === "check_request" ? await otherOpenWork(job.id) : [];
  const accessEditable = ["draft", "tenant_outreach", "awaiting_tenant", "awaiting_scheduling", "scheduled", "engineer_assigned"].includes(
    job.lifecycleStatus,
  );

  return (
    <>
      <AdminNav userName={user.name} current="jobs" />
      <main className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6 lg:pt-8">
        <Link href="/admin/jobs" className="ops-link inline-flex min-h-9 items-center text-sm">Back to jobs</Link>
        <div className="mt-1">
          <OpsHeader
            title={job.reference}
            intro={
              <>
                {product.name}, {money(job.priceTotalPence)}, for {organisationName ?? customer?.name ?? "a private customer"}
                {property && <span className="block">{[property.houseOrName, property.street].filter(Boolean).join(" ")}, {property.postcode}</span>}
              </>
            }
          />
        </div>

        {/* Six separate facts. None of them implies another. */}
        <dl className="ops-tiles mt-5" data-testid="job-states">
          <StateCell label="Visit"><StatusBadge status={status} /></StateCell>
          <StateCell label="Appointment">
            <span className="text-sm font-bold">{job.appointmentStart ? job.appointmentStart.toLocaleString("en-GB", { timeZone: bookingConfig.timeZone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "No time agreed"}</span>
          </StateCell>
          <StateCell label="Certificate">{states ? <a href="#certificate" className="-my-2 inline-flex min-h-11 items-center" aria-label={`Certificate: ${states.certificate.label}. Go to it`}><Badge tone={states.certificate.tone}>{states.certificate.label}</Badge></a> : "Unavailable"}</StateCell>
          <StateCell label="Invoice">{states ? <Badge tone={states.invoice.tone}>{states.invoice.label}</Badge> : "Unavailable"}</StateCell>
          <StateCell label="Payment">{states ? <Badge tone={states.payment.tone}>{states.payment.label}</Badge> : "Unavailable"}</StateCell>
          <StateCell label="Access">{states ? <Badge tone={states.access.tone}>{states.access.label}</Badge> : "Unavailable"}</StateCell>
        </dl>

        {arrange && (
          <section className="ops-panel mt-4 p-5" aria-labelledby="next-step" data-step={arrange.step.code}>
            <h2 id="next-step" className="text-base font-extrabold">{arrange.step.title}</h2>
            <p className="mt-1 text-sm leading-relaxed">{arrange.step.next}</p>
            {arrange.tenantPhone && (
              <p className="mt-2 text-sm">Tenant: {arrange.tenantName ?? "name not given"}, <a href={`tel:${arrange.tenantPhone.replace(/\s/g, "")}`} className="ops-link">{arrange.tenantPhone}</a></p>
            )}
            {arrange.lastContact && <p className="ops-muted mt-1 text-sm">Last contact: {CONTACT_OUTCOMES[arrange.lastContact].toLowerCase()}</p>}
            {arrange.step.code === "check_request" && <AcceptRequest jobId={job.id} reference={job.reference} tenantHasEmail={Boolean(arrange.request?.tenant?.email)} others={sameAddress} />}
            {arrange.canMessage && <PrepareMessage jobId={job.id} reference={job.reference} />}
            {arrange.request?.tenant && <CorrectTenant jobId={job.id} tenant={arrange.request.tenant} />}
            {arrange.canMessage && <LogContact jobId={job.id} reference={job.reference} />}
          </section>
        )}

        {attention.length > 0 && (
          <section
            role="alert"
            className="mt-4 rounded-2xl border-2 border-flame-500 bg-flame-400/10 p-5"
          >
            <h2 className="text-sm font-extrabold text-navy-900">
              This job needs somebody
            </h2>
            <ul className="mt-2 grid gap-2 text-sm text-navy-800">
              {attention.map((reason) => (
                <li key={reason}>
                  <strong className="font-extrabold text-navy-900">
                    {ATTENTION_LABELS[reason]}
                  </strong>{" "}
                  — {ATTENTION_NOTES[reason]}
                </li>
              ))}
            </ul>
          </section>
        )}

        {exception && (
          <LateBookingNotice
            exception={exception}
            notifications={notifications.filter(
              (n) => n.kind === "late-booking-exception",
            )}
            audience="admin"
          />
        )}

        <FurtherWork
          jobId={job.id}
          items={furtherWork}
          isAgency={job.agentOrganisationId !== null}
          finished={status === "completed" || status === "cancelled"}
          today={isoDateInZone(new Date(), bookingConfig.timeZone)}
          timeZone={bookingConfig.timeZone}
        />

        <div className="ops-fit"><div className="ops-columns" data-stacked>
        <div className="min-w-0">
        <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
          <h2 className="text-sm font-extrabold text-navy-900">Who is on it</h2>
          <dl className="mt-2">
            <Row
              label="Engineer"
              value={engineerName ?? "Nobody allocated yet"}
            />
            <Row label="Started" value={when(job.workStartedAt)} />
            <Row label="Finished" value={when(job.completedAt)} />
            {job.completionNotes && (
              <Row
                label="What the engineer recorded"
                value={
                  <span className="whitespace-pre-wrap">
                    {job.completionNotes}
                  </span>
                }
              />
            )}
          </dl>

          {engineerTakenOff && (
            <p role="alert" className="ops-inset mt-3 px-4 py-3 text-sm leading-relaxed">
              <strong>Needs an engineer again.</strong> The time was changed to match the website calendar and{" "}
              {engineerTakenOff.name ?? "the engineer"} was taken off. {engineerTakenOff.reasons} Allocate somebody who has agreed to the new time.
            </p>
          )}
          <AssignEngineer
            jobId={job.id}
            engineers={engineers}
            assignedEngineerId={job.assignedEngineerId}
            canAssign={canAssign(facts)}
            canUnassign={canUnassign(facts)}
            refusal={assignRefusal(facts)}
          />
          {finishable && (
            <FinishVisit
              jobId={job.id}
              finished={toLondonLocalInput(new Date(Math.min(job.appointmentEnd?.getTime() ?? now.getTime(), now.getTime())))!}
              latest={toLondonLocalInput(now)!}
              engineerName={engineerName ?? "the engineer"}
            />
          )}
        </section>

        <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
          <h2 className="text-sm font-extrabold text-navy-900">Appointment</h2>
          <dl className="mt-2">
            <Row label="Service" value={product.name} />
            <Row label="Starts" value={when(job.appointmentStart)} />
            <Row label="Ends" value={when(job.appointmentEnd)} />
            <Row
              label="Duration"
              value={job.durationMinutes ? `${job.durationMinutes} minutes` : null}
            />
            <Row label="Booked by" value={job.schedulingMethod.replace(/_/g, " ")} />
            <Row label="Source" value={job.source.replace(/_/g, " ")} />
            <Row
              label="Requested completion date"
              value={
                job.completeByDate ? (
                  <span className="flex flex-wrap items-baseline gap-2">
                    <span>{job.completeByDate}</span>
                    <DeadlineNote risk={risk} completeByDate={job.completeByDate} />
                  </span>
                ) : job.requestedAsap ? (
                  "As soon as possible — no date given"
                ) : null
              }
            />
          </dl>
        </section>

        {officeFacts && websiteEntryWhy && (
          <WebsiteEntry jobId={job.id} why={websiteEntryWhy} open={!["completed", "cancelled"].includes(job.lifecycleStatus)} checked={when(officeFacts.websiteCheckedAt)} />
        )}

        {office && officeFacts && (
          <AppointmentControls
            jobId={job.id}
            product={product}
            options={office}
            existingStart={job.appointmentStart?.toISOString() ?? null}
            initialDays={availability?.status === "ok" ? availability.days : null}
            deadline={deadlineLookup ? toNotice(deadlineLookup.deadline) : null}
            deadlineOverdue={
              deadlineLookup ? isDeadlinePast(deadlineLookup.deadline, new Date()) : false
            }
            reinvite={canReinvite(officeFacts)}
            notice={cancellationNotice?.decision ?? null}
            existingLabel={when(job.appointmentStart)}
          />
        )}

        {(access || accessEditable) && (
          <>
            {access && <AccessCard access={access} viewer="office" />}
            <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
              <h2 className="text-sm font-extrabold text-navy-900">Access controls</h2>
              {job.lifecycleStatus === "awaiting_scheduling" && (
                <p className="mt-1 text-sm text-navy-700">
                  Access is arranged and no appointment is fixed yet. Use the appointment controls above to book a time; nobody has been invited.
                </p>
              )}
              {access?.method === "collect_keys" && access.collectionState === "requested" && (
                <ConfirmCollection
                  jobId={job.id}
                  requestedStart={toLondonLocalInput(access.collectionWindowStart)}
                  requestedEnd={toLondonLocalInput(access.collectionWindowEnd)}
                />
              )}
              {access?.method === "collect_keys" && (
                <KeysButtons jobId={job.id} collected={Boolean(access.keysCollectedAt)} returned={Boolean(access.keysReturnedAt)} />
              )}
              {accessEditable && (
                <SetAccess
                  jobId={job.id}
                  waitingOnTenant={job.lifecycleStatus === "tenant_outreach" || job.lifecycleStatus === "awaiting_tenant"}
                  hasAccess={Boolean(access)}
                  occupancy={access?.occupancy ?? "unconfirmed"}
                  existing={accessInitialFromView(access)}
                />
              )}
            </section>
          </>
        )}

        {sight !== undefined && <EngineerSightNote sight={sight} assigned={job.assignedEngineerId !== null} />}

        {(includesGasSafetyRecord(job.productId) ||
          pendingDocuments.length > 0 ||
          returnedDocuments.length > 0 ||
          allCertificates.length > 0) && (
        <section id="certificate" className="mt-4 scroll-mt-20 rounded-2xl border-2 border-navy-200 bg-white p-5">
          <h2 className="text-sm font-extrabold text-navy-900">
            Gas safety record
          </h2>

          {!storage.ready && (
            <p
              role="alert"
              className="mt-2 rounded-xl border-2 border-flame-500 bg-flame-400/10 px-4 py-3 text-sm font-semibold text-navy-900"
            >
              Document storage is not available. {storage.requirement}
            </p>
          )}

          {includesGasSafetyRecord(job.productId) && status !== "cancelled" && pendingDocuments.length === 0 && (allCertificates.length === 0 || openReturn) && (
            <OfficeCertificate jobId={job.id} happened={canUploadCertificate(status)} state={recordState} sentBack={Boolean(openReturn)} engineerName={engineerName} />
          )}

          {pendingDocuments.length > 0 && (
            <div className="mt-3">
              <p className="text-xs font-bold uppercase tracking-wide text-flame-700">
                {pendingDocuments.length} waiting for review
              </p>
              <p className="mt-1 text-sm text-navy-700">
                Uploaded and not released. The agency cannot see these, and
                nobody has been emailed.
              </p>
              <div className="mt-3 grid gap-3">
                {pendingDocuments.map((doc) => (
                  <div key={doc.id}>
                    <ReleaseCertificate
                      jobId={job.id}
                      document={doc}
                      isCorrection={currentCertificate !== null}
                      recipients={recipients}
                      landlordDetails={
                        draftSummary?.documentId === doc.id
                          ? draftSummary.summary.landlordDetailsMissing
                            ? "known_missing"
                            : "ok"
                          : "unverified"
                      }
                    />
                    {draftSummary?.documentId === doc.id && <DraftSummaryNote summary={draftSummary.summary} filename={doc.filename} />}
                    <ReturnForCorrection jobId={job.id} documentId={doc.id} />
                  </div>
                ))}
              </div>
            </div>
          )}

          {returnedDocuments.length > 0 && (
            <div className="mt-4">
              <p className="text-xs font-bold uppercase tracking-wide text-navy-600">
                Returned for correction
              </p>
              {openReturn ? (
                <p
                  role="status"
                  className="mt-1 rounded-lg border-2 border-flame-500 bg-flame-400/10 px-3 py-2 text-sm font-semibold text-navy-900"
                >
                  With the engineer. Nothing is waiting for you until they
                  correct it, sign it again and resubmit; you will then review
                  the new record before anything is released.
                </p>
              ) : (
                <p className="mt-1 text-sm text-navy-700">
                  Each of these was sent back and has since been answered, or
                  replaced by a later record. They are kept as they were.
                </p>
              )}
              <ul className="mt-2 grid gap-3">
                {returnedDocuments.map((doc) => (
                  <li
                    key={doc.id}
                    className="rounded-xl border-2 border-navy-200 bg-white px-4 py-3"
                  >
                    <dl>
                      <Row
                        label="Returned"
                        value={`${when(doc.returnedAt)}${
                          doc.returnedByName ? ` by ${doc.returnedByName}` : ""
                        }`}
                      />
                      <Row
                        label="Why"
                        value={
                          <span className="whitespace-pre-wrap">{doc.reason}</span>
                        }
                      />
                      <Row
                        label="Original"
                        value={
                          <a
                            href={`/api/documents/${doc.id}`}
                            target="_blank"
                            rel="noopener"
                            className="font-bold text-flame-700 underline"
                          >
                            {doc.filename}
                          </a>
                        }
                      />
                    </dl>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {allCertificates.length > 0 && (
            <div className="mt-4">
              <p className="text-xs font-bold uppercase tracking-wide text-navy-600">
                Issued
              </p>
              <ul className="mt-2 grid gap-3">
                {allCertificates.map((cert) => (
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
                      <p className="text-xs font-bold uppercase tracking-wide text-navy-600">
                        {cert.status === "issued" ? "Current" : "Superseded"}
                      </p>
                    </div>
                    <dl className="mt-2">
                      <Row label="Inspection date" value={cert.inspectionDate} />
                      <Row label="Next due" value={cert.nextDueDate} />
                      <Row
                        label="Released"
                        value={`${when(cert.issuedAt)}${
                          cert.issuedByName ? ` by ${cert.issuedByName}` : ""
                        }`}
                      />
                      {cert.correctionReason && (
                        <Row label="Correction" value={cert.correctionReason} />
                      )}
                      {Array.isArray(cert.sentTo) && cert.sentTo.length > 0 && (
                        <Row
                          label="Sent to"
                          value={
                            <ul className="grid gap-0.5">
                              {(cert.sentTo as { address?: string; at?: string }[]).map(
                                (entry, index) => (
                                  <li key={index} className="break-all text-xs">
                                    {entry.address}
                                    {entry.at
                                      ? ` · ${new Date(entry.at).toLocaleString("en-GB", { timeZone: bookingConfig.timeZone, dateStyle: "medium", timeStyle: "short" })}`
                                      : ""}
                                  </li>
                                ),
                              )}
                            </ul>
                          }
                        />
                      )}
                      <Row
                        label="Document"
                        value={
                          cert.documentId ? (
                            <a
                              href={`/api/documents/${cert.documentId}`}
                              target="_blank"
                              rel="noopener"
                              className="font-bold text-flame-700 underline"
                            >
                              {cert.filename ?? "Open the PDF"}
                            </a>
                          ) : (
                            "No document"
                          )
                        }
                      />
                    </dl>

                    {cert.status === "issued" && (
                      <>
                        {renewalState === "outstanding" && (
                          <p
                            role="alert"
                            className="mt-3 rounded-lg border-2 border-flame-500 bg-flame-400/10 px-3 py-2 text-xs font-semibold text-navy-900"
                          >
                            This certificate is released, but the
                            property&rsquo;s next-due date has not moved. The
                            renewal write did not land. Press the button below —
                            it is safe, and it does nothing if the renewal
                            already matches.
                          </p>
                        )}
                        {/*
                          Unknown is said, not hidden. Reporting "nothing is
                          wrong" from a query that failed is the one answer that
                          would let a real failure sit unnoticed.
                        */}
                        {renewalState === "unavailable" && (
                          <p
                            role="status"
                            className="mt-3 rounded-lg border-2 border-navy-300 bg-navy-50 px-3 py-2 text-xs font-semibold text-navy-900"
                          >
                            We could not check whether this certificate&rsquo;s
                            renewal was recorded. That is not the same as it
                            being fine — reload, and if it persists the button
                            below is safe to press either way.
                          </p>
                        )}
                        <UpdateRenewal
                          jobId={job.id}
                          certificateId={cert.id}
                        />
                        <SendCertificate
                          jobId={job.id}
                          certificate={cert}
                          recipients={recipients}
                          states={sendStates(cert.id)}
                        />
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
        )}

        <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
          <h2 className="text-sm font-extrabold text-navy-900">Invoice</h2>

          {invoices.length === 0 && status !== "completed" && (
            <p className="mt-2 text-sm text-navy-700">
              An invoice is raised once the work is completed.
            </p>
          )}

          {invoices.length > 0 && (
            <ul className="mt-2 grid gap-2">
              {invoices.map((invoice) => (
                <li
                  key={invoice.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-navy-50 px-4 py-3"
                >
                  <span className="text-sm">
                    <Link
                      href={`/admin/invoices/${invoice.id}`}
                      className="font-bold text-navy-900 hover:underline"
                    >
                      {invoice.number ?? "Draft"}
                    </Link>
                    <span className="ml-3 inline-block text-navy-700">
                      {invoice.periodStart
                        ? `Monthly, ${monthLabel(invoice.periodStart)} (all jobs): ${formatPence(invoice.totalPence)}`
                        : formatPence(invoice.totalPence)}
                    </span>
                  </span>
                  <InvoiceStatusPill status={invoice.status} />
                </li>
              ))}
            </ul>
          )}

          {status === "completed" && liveInvoice === null && !monthlyBilling && (
            <RaiseInvoice jobId={job.id} />
          )}

          {liveInvoice === null && monthlyBilling && status !== "cancelled" && (
            <p data-testid="billed-monthly" className="mt-2 text-sm text-navy-800">
              Billed monthly to {monthlyBilling.organisationName}.{" "}
              {job.completedAt
                ? `It will be offered for a ${monthLabel(monthOfInstant(job.completedAt))} invoice. `
                : "It will be offered for the month it is completed. "}
              <Link href="/admin/invoices/monthly" className="font-bold underline">
                Monthly billing
              </Link>
            </p>
          )}

          {liveInvoice !== null && (
            <p className="mt-2 text-xs text-navy-600">
              {liveInvoice.periodStart
                ? "This job is on a monthly invoice. It cannot be billed again while that invoice stands."
                : "This job has a live invoice. Void it before raising another — which keeps its number and the reason it was withdrawn."}
            </p>
          )}

          {(status === "completed" || invoices.length > 0) && invoiceAddresses.get(job.id) && (
            <div className="mt-3 border-t border-navy-100 pt-3">
              <h3 className="text-xs font-bold uppercase tracking-wide text-navy-600">Service address on invoices</h3>
              <ServiceAddress
                billing={monthlyBilling || liveInvoice?.periodStart ? "monthly" : "single"}
                {...invoiceAddresses.get(job.id)!}
              />
            </div>
          )}

          <JobBillingHold jobId={job.id} held={jobHold ? { reason: jobHold.reason } : null} />
        </section>

        <AgencyNotices jobId={job.id} offers={agencyNotices} />
        <JobMessages notifications={notifications} jobReference={job.reference}>
          {/* Only where a tenant still has something to choose. The action refuses the rest anyway. */}
          {!access && officeFacts?.appointmentSource === "own" && job.tenancyId && ["tenant_outreach", "awaiting_tenant", "scheduled"].includes(status) && <ResendInvitation jobId={job.id} />}
        </JobMessages>
        </div>

        <div className="min-w-0">
        <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
          <h2 className="text-sm font-extrabold text-navy-900">Customer</h2>
          <dl className="mt-2">
            <Row label="Name" value={customer?.name} />
            <Row label="Company" value={customer?.company} />
            <Row label="Type" value={customer?.type.replace(/_/g, " ")} />
            <Row label="Email" value={customer?.email} />
            <Row
              label="Phone"
              value={
                customer?.phone ? (
                  <a className="underline" href={`tel:${customer.phone}`}>
                    {customer.phone}
                  </a>
                ) : null
              }
            />
            <Row label="Agency" value={organisationName ?? "None — private work"} />
            {job.billingCustomerId && job.billingCustomerId !== job.customerId && (
              <Row label="Invoice goes to" value={billedToName ?? "—"} />
            )}
          </dl>
        </section>

        <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
          <h2 className="text-sm font-extrabold text-navy-900">Property</h2>
          <dl className="mt-2">
            <Row
              label="Address"
              value={
                property
                  ? [property.houseOrName, property.street, property.town]
                      .filter(Boolean)
                      .join(", ")
                  : null
              }
            />
            <Row label="Postcode" value={property?.postcode} />
            <Row label="Access notes" value={property?.accessNotes} />
            <Row
              label="Tenant"
              value={
                tenancy
                  ? [
                      [tenancy.name, tenancy.phone].filter(Boolean).join(" — "),
                      tenancy.endedOn
                        ? `(moved out ${tenancy.endedOn}; the agency has not given this job to the new tenant)`
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" ")
                  : "Not applicable"
              }
            />
          </dl>
        </section>

        <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
          <h2 className="text-sm font-extrabold text-navy-900">Price</h2>
          <dl className="mt-2">
            <Row label="Total charged" value={money(job.priceTotalPence)} />
            <Row
              label="Appliances"
              value={
                job.applianceCount === null
                  ? "Not priced by appliance"
                  : String(job.applianceCount)
              }
            />
            {/*
              Read from the frozen snapshot, never re-resolved. What this job cost
              is what it cost, whatever the price list says today.
            */}
            <Row
              label="Rate applied"
              value={
                priceSnapshot
                  ? `${money(priceSnapshot.unitPricePence)} (${priceSnapshot.source})`
                  : "Snapshot unreadable"
              }
            />
            <Row
              label="List price then"
              value={priceSnapshot ? money(priceSnapshot.listPricePence) : null}
            />
            <Row
              label="Extra appliance charge"
              value={priceSnapshot ? money(priceSnapshot.extraChargePence) : null}
            />
          </dl>
        </section>

        <JobTimeline entries={timeline} timeZone={bookingConfig.timeZone} />

        <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
          <h2 className="text-sm font-extrabold text-navy-900">Record</h2>
          <dl className="mt-2">
            <Row label="Calendar event" value={job.calendarEventId} />
            <Row
              label="Calendar sync"
              value={job.calendarSyncState.replace(/_/g, " ")}
            />
            <Row label="Recorded" value={when(job.createdAt)} />
          </dl>
        </section>
        </div>
        </div></div>
      </main>
    </>
  );
}
