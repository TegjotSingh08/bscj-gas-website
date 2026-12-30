import { randomUUID } from "node:crypto";

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { requireEngineer } from "@/lib/auth/session";
import { getAssignedJob } from "@/lib/jobs/engineer-queries";
import { bookingConfig } from "@/lib/booking/config";
import { productFor } from "@/lib/booking/products";
import {
  canComplete,
  canStart,
  completeRefusal,
  startRefusal,
} from "@/lib/jobs/work";
import type { JobLifecycleStatus } from "@/lib/jobs/lifecycle";
import { EngineerNav } from "../../EngineerNav";
import { addressOf, mapsLink, Whose } from "../../Visits";
import { StatusBadge } from "@/components/ops/StatusBadge";
import { OpsHeader, OpsPanel } from "@/components/ops/ui";
import { engineerView } from "@/lib/engineers/lead";
import { CompleteWork, StartWork } from "../../WorkControls";
import { FurtherWork } from "../../FurtherWork";
import { engineerRemedials } from "@/lib/jobs/remedial-actions";
import { EngineerKeys } from "../../EngineerKeys";
import { AccessCard } from "@/components/access/AccessCard";
import { getJobAccess } from "@/lib/access/service";
import { CertificateHandoff } from "../../CertificateHandoff";
import {
  certificateRecipientAddresses,
  listJobCertificates,
  latestOpenReturn,
  listPendingDocuments,
} from "@/lib/documents/certificates";
import { defaultRecipient } from "@/lib/documents/release";
import { certificateEmailNotes, recordDetailsFor, type RecordDetails } from "@/lib/documents/release-and-send";
import { storageStatus } from "@/lib/storage/documents";
import { draftSummaryFor } from "@/lib/documents/certificate-drafts";
import { includesGasSafetyRecord } from "@/lib/booking/products";

export const metadata: Metadata = {
  title: "Job",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

/**
 * The job, on site.
 *
 * Everything an engineer needs at the property and nothing else: where it is,
 * how to get in, who to ring, and the one button the job is ready for.
 *
 * **No money appears here and none is loaded.** The query behind this page
 * selects no price column at all, which is stronger than leaving it out of
 * the markup: a value that is never read cannot be leaked by a later change
 * to what this renders.
 *
 * The controls are chosen by the same pure rules the write enforces, so a
 * button that is shown and an action that is permitted cannot drift apart —
 * and the action decides again anyway, from the row.
 */
export default async function EngineerJobPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireEngineer();
  const { user, scope } = session;
  const { id } = await params;
  const { lead, view } = await engineerView(session);

  /*
    Out of scope, not assigned to this engineer, and non-existent are the
    same answer, decided in the query. Distinguishing them turns an id into a
    probe for whose jobs are whose.
  */
  const job = await getAssignedJob(view, id, lead ? "always" : "while_needed");
  if (!job) notFound();

  // A lead engineer may look at anybody's visit. Working it, and writing its record, needs it to be theirs.
  const workable = scope.kind === "all" || job.assignedEngineerId === user.id;

  const timeZone = bookingConfig.timeZone;
  const status = job.lifecycleStatus as JobLifecycleStatus;
  const furtherWork = await engineerRemedials(view, job.id);
  const facts = {
    lifecycleStatus: status,
    assignedEngineerId: job.assignedEngineerId,
    hasAppointment: job.appointmentStart !== null,
    hasOpenRemedial: furtherWork?.hasOpen ?? false,
  };

  const address = addressOf(job);

  const when = (value: Date | null) =>
    value
      ? value.toLocaleString("en-GB", {
          timeZone,
          dateStyle: "full",
          timeStyle: "short",
        })
      : "—";

  // The assigned engineer's view of access, decided in the query: only for a job
  // currently assigned to them, and the key-safe details only while it is open.
  const access = await getJobAccess(job.id, user.role === "admin" ? { kind: "office" } : { kind: "engineer", userId: user.id });

  const startable = canStart(facts, user.id);
  const completable = canComplete(facts, user.id);
  /* Attended and not finished: when something found can still be written down. */
  const visitOpen = status === "in_progress" || status === "remedial_required";

  /*
    Only once the visit has started. Before that the handoff card is not
    rendered at all, so there is nothing to read and nothing to pay for.
  */
  const certificateStage =
    includesGasSafetyRecord(job.productId) &&
    (status === "in_progress" ||
      status === "remedial_required" ||
      status === "completed");

  const [pendingDocuments, releasedCertificates] = certificateStage
    ? await Promise.all([listPendingDocuments(job.id), listJobCertificates(job.id)])
    : [[], []];
  const storage = storageStatus();
  const emailNotes = releasedCertificates.length > 0 ? await certificateEmailNotes(job.id) : null;
  /* A lead may issue what is waiting. The address decides only whether one exists; it goes no further than this. */
  let release: { emailTo: string | null; details: Map<string, RecordDetails> } | null = null;
  if (lead && certificateStage) {
    const to = pendingDocuments.length > 0 ? defaultRecipient(await certificateRecipientAddresses(job.id)) : null;
    const details = new Map<string, RecordDetails>();
    for (const document of pendingDocuments) {
      const recorded = await recordDetailsFor(job.id, document.id);
      if (recorded) details.set(document.id, recorded);
    }
    release = { emailTo: to === "agent" ? "the agency" : to === "customer" ? "the customer" : null, details };
  }

  /*
    Whether a record is already part-written, so the button can say "Continue
    draft" rather than offering to start one over the top of it. The read is
    authorised against the job the same way every other draft call is; a null
    means it could not be read, and the button falls back to its plain wording
    rather than guessing.
  */
  const draft = certificateStage
    ? await draftSummaryFor(session, job.id)
    : null;
  /* The office's reason, while a record it sent back is still unanswered. */
  const returned = certificateStage ? await latestOpenReturn(job.id) : null;

  return (
    <>
      <EngineerNav user={user} lead={lead} current="jobs" />
      <main className="mx-auto max-w-6xl px-4 pb-10 pt-4 sm:px-6 lg:pt-6">
        <Link href="/engineer/jobs" className="ops-link inline-flex min-h-11 items-center text-sm">
          Back to jobs
        </Link>
        <OpsHeader
          title={<span className="block [text-wrap:wrap]">{address}</span>}
          intro={<span className="text-lg font-extrabold tracking-wide text-navy-900">{job.postcode}</span>}
        />
        <p className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <StatusBadge status={status} />
          <Whose job={job} userId={user.id} />
          <span className="ops-muted">{job.reference}</span>
        </p>

        <div className="ops-fit mt-5">
          <div className="ops-columns">
            <div className="grid content-start gap-4 [&>section]:mt-0">
              <OpsPanel title="The visit" id="visit">
                <p className="text-base font-bold">{productFor(job.productId).name}</p>
                <p className="mt-1 text-sm">
                  {when(job.appointmentStart)}
                  {job.durationMinutes ? ` · ${job.durationMinutes} minutes` : ""}
                </p>
                {job.workStartedAt && <p className="ops-muted mt-1 text-sm">Started {when(job.workStartedAt)}</p>}
                {job.completedAt && <p className="ops-muted mt-1 text-sm">Finished {when(job.completedAt)}</p>}

                {job.accessNotes && (
                  <p className="ops-inset mt-4 px-4 py-3 text-base">
                    <span className="ops-muted block text-xs font-bold">Access</span>
                    {job.accessNotes}
                  </p>
                )}

                {job.detailsClosed && (
                  <p className="ops-muted mt-4 text-sm">
                    {returned
                      ? "The names this record needs are filled in on its form. Phone numbers and access details are not shown again for a correction. Ask the office if you need to speak to somebody."
                      : "This job is closed, so names, numbers and access notes are no longer shown. Ask the office if you need them."}
                  </p>
                )}

                {!job.detailsClosed && (job.customerName || job.tenantName) && (
                  <dl className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                    {job.tenantName && (
                      <div className="min-w-0">
                        <dt className="ops-muted text-xs font-semibold">Tenant</dt>
                        <dd className="font-semibold [overflow-wrap:anywhere]">{job.tenantName}</dd>
                      </div>
                    )}
                    {job.customerName && (
                      <div className="min-w-0">
                        <dt className="ops-muted text-xs font-semibold">Customer</dt>
                        <dd className="font-semibold [overflow-wrap:anywhere]">{job.customerName}</dd>
                      </div>
                    )}
                  </dl>
                )}

                <div className="mt-4 grid gap-2">
                  <a href={mapsLink(`${address}, ${job.postcode}`)} target="_blank" rel="noopener noreferrer" className="ops-button">
                    Open in maps
                  </a>
                  {job.tenantEndedOn && !job.detailsClosed && (
                    <p role="note" className="rounded-xl border-2 border-flame-500 px-4 py-3 text-sm font-semibold">
                      The tenant on this job has moved out since it was booked, so
                      their number is not shown. Check who will be there with the
                      office before you go.
                    </p>
                  )}
                  {job.tenantPhone && !job.tenantEndedOn && (
                    <a href={`tel:${job.tenantPhone}`} className="ops-button">
                      Ring {job.tenantName ?? "the tenant"} · {job.tenantPhone}
                    </a>
                  )}
                  {job.customerPhone && (
                    <a href={`tel:${job.customerPhone}`} className="ops-button">
                      Ring {job.customerName ?? "the customer"} · {job.customerPhone}
                    </a>
                  )}
                </div>
              </OpsPanel>

              {access && (
                <div className="[&>section]:mt-0">
                  <AccessCard access={access} viewer="engineer" />
                  {access.method === "collect_keys" && (
                    <EngineerKeys jobId={job.id} collected={Boolean(access.keysCollectedAt)} returned={Boolean(access.keysReturnedAt)} />
                  )}
                </div>
              )}

              {/*
                Offered from the moment somebody is on site, and still there once
                the job is done — the paperwork routinely follows the visit by an
                hour. Not offered before: a certificate for a visit that has not
                started is a certificate for a visit that has not happened.
              */}
              {certificateStage && (
                <CertificateHandoff
                  jobId={job.id}
                  reference={job.reference}
                  pending={pendingDocuments}
                  released={releasedCertificates}
                  storageRequirement={storage.ready ? null : storage.requirement}
                  draft={draft}
                  returned={returned}
                  readOnly={!workable}
                  release={release}
                  emailNotes={emailNotes}
                />
              )}

              {job.completionNotes && (
                <OpsPanel title="What was recorded" id="recorded">
                  <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{job.completionNotes}</p>
                </OpsPanel>
              )}
            </div>

            <div className="grid content-start gap-4 [&>section]:mt-0">
              <section className="ops-panel p-4 sm:p-5" aria-label="The work">
                {startable ? (
                  <StartWork jobId={job.id} />
                ) : completable ? (
                  <CompleteWork jobId={job.id} />
                ) : (
                  <p className="text-sm font-semibold">
                    {status === "completed"
                      ? "This job is done."
                      : !workable
                        ? job.assignedEngineerId
                          ? `This visit is ${job.assignedTo ?? "another engineer"}’s, so you can read it but not record work on it.`
                          : "Nobody has been given this visit yet. The office does that."
                        : ((status === "remedial_required" ? completeRefusal(facts, user.id) : null) ??
                          startRefusal(facts, user.id) ??
                          completeRefusal(facts, user.id) ??
                          "There is nothing to do on this job right now.")}
                  </p>
                )}
              </section>

              {!certificateStage && includesGasSafetyRecord(job.productId) && status !== "cancelled" && workable && (
                <OpsPanel title="Gas safety record" id="record-later">
                  <p className="text-sm">Start the visit and the form opens here, with the addresses, dates and your details already filled in.</p>
                </OpsPanel>
              )}

              {furtherWork === null ? (
                <p role="status" className="ops-panel p-5 text-sm font-semibold">
                  Further work on this job could not be read just now. Reload the page, or ring the office.
                </p>
              ) : (
                (visitOpen || furtherWork.items.length > 0) && (
                  <FurtherWork
                    jobId={job.id}
                    itemId={randomUUID()}
                    items={furtherWork.items}
                    canRecord={visitOpen && job.assignedEngineerId === user.id}
                    mayDoOnVisit={furtherWork.mayDoOnVisit}
                  />
                )
              )}
            </div>
          </div>
        </div>
      </main>
    </>
  );
}
