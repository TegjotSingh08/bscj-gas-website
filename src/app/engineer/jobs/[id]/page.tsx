import { randomUUID } from "node:crypto";

import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { requireEngineer } from "@/lib/auth/session";
import { getAssignedJob } from "@/lib/jobs/engineer-queries";
import { bookingConfig } from "@/lib/booking/config";
import { productFor } from "@/lib/booking/products";
import { StatusPill } from "@/components/jobs/JobLabels";
import {
  canComplete,
  canStart,
  completeRefusal,
  startRefusal,
} from "@/lib/jobs/work";
import type { JobLifecycleStatus } from "@/lib/jobs/lifecycle";
import { EngineerHeader } from "../../EngineerHeader";
import { CompleteWork, StartWork } from "../../WorkControls";
import { FurtherWork } from "../../FurtherWork";
import { engineerRemedials } from "@/lib/jobs/remedial-actions";
import { EngineerKeys } from "../../EngineerKeys";
import { AccessCard } from "@/components/access/AccessCard";
import { getJobAccess } from "@/lib/access/service";
import { CertificateHandoff } from "../../CertificateHandoff";
import {
  listJobCertificates,
  latestOpenReturn,
  listPendingDocuments,
} from "@/lib/documents/certificates";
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

  /*
    Out of scope, not assigned to this engineer, and non-existent are the
    same answer, decided in the query. Distinguishing them turns an id into a
    probe for whose jobs are whose.
  */
  const job = await getAssignedJob(scope, id);
  if (!job) notFound();

  const timeZone = bookingConfig.timeZone;
  const status = job.lifecycleStatus as JobLifecycleStatus;
  const furtherWork = await engineerRemedials(scope, job.id);
  const facts = {
    lifecycleStatus: status,
    assignedEngineerId: job.assignedEngineerId,
    hasAppointment: job.appointmentStart !== null,
    hasOpenRemedial: furtherWork?.hasOpen ?? false,
  };

  const address = [job.houseOrName, job.street, job.town]
    .filter(Boolean)
    .join(", ");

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
      <EngineerHeader userName={user.name} back />
      <main className="mx-auto max-w-2xl px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-extrabold text-navy-900">
            {job.reference}
          </h1>
          <StatusPill status={status} />
        </div>

        <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
          <p className="text-xs font-bold uppercase tracking-wide text-navy-600">
            Where
          </p>
          <p className="mt-1 text-lg font-bold text-navy-900">{address}</p>
          <p className="text-xl font-extrabold tracking-wide text-navy-900">
            {job.postcode}
          </p>

          {job.accessNotes && (
            <div className="mt-4 rounded-xl bg-flame-400/15 px-4 py-3">
              <p className="text-xs font-bold uppercase tracking-wide text-navy-700">
                Access
              </p>
              <p className="mt-1 text-base text-navy-900">{job.accessNotes}</p>
            </div>
          )}

          {job.detailsClosed && (
            <p className="mt-4 text-sm text-navy-700">
              {returned
                ? "The names this record needs are filled in on its form. Phone numbers and access details are not shown again for a correction. Ask the office if you need to speak to somebody."
                : "This job is closed, so names, numbers and access notes are no longer shown. Ask the office if you need them."}
            </p>
          )}

          <div className="mt-4 grid gap-2">
            {job.tenantEndedOn && !job.detailsClosed && (
              <p
                role="note"
                className="rounded-xl border-2 border-flame-500 bg-white px-4 py-3 text-sm font-semibold text-navy-900"
              >
                The tenant on this job has moved out since it was booked, so
                their number is not shown. Check who will be there with the
                office before you go.
              </p>
            )}
            {job.tenantPhone && !job.tenantEndedOn && (
              <a
                href={`tel:${job.tenantPhone}`}
                className="block rounded-xl border-2 border-navy-300 px-4 py-3 text-center text-base font-bold text-navy-900 hover:border-flame-500"
              >
                Ring {job.tenantName ?? "the tenant"} · {job.tenantPhone}
              </a>
            )}
            {job.customerPhone && (
              <a
                href={`tel:${job.customerPhone}`}
                className="block rounded-xl border-2 border-navy-300 px-4 py-3 text-center text-base font-bold text-navy-900 hover:border-flame-500"
              >
                Ring {job.customerName ?? "the customer"} · {job.customerPhone}
              </a>
            )}
          </div>
        </section>

        {access && (
          <>
            <AccessCard access={access} viewer="engineer" />
            {access.method === "collect_keys" && (
              <EngineerKeys jobId={job.id} collected={Boolean(access.keysCollectedAt)} returned={Boolean(access.keysReturnedAt)} />
            )}
          </>
        )}

        <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
          <p className="text-xs font-bold uppercase tracking-wide text-navy-600">
            What and when
          </p>
          <p className="mt-1 text-base font-bold text-navy-900">
            {productFor(job.productId).name}
          </p>
          <p className="mt-1 text-sm text-navy-800">
            {when(job.appointmentStart)}
            {job.durationMinutes ? ` · ${job.durationMinutes} minutes` : ""}
          </p>
          {job.workStartedAt && (
            <p className="mt-1 text-sm text-navy-700">
              Started {when(job.workStartedAt)}
            </p>
          )}
          {job.completedAt && (
            <p className="mt-1 text-sm text-navy-700">
              Finished {when(job.completedAt)}
            </p>
          )}
        </section>

        <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
          {startable ? (
            <StartWork jobId={job.id} />
          ) : completable ? (
            <CompleteWork jobId={job.id} />
          ) : (
            <p className="text-sm font-semibold text-navy-800">
              {status === "completed"
                ? "This job is done."
                : ((status === "remedial_required" ? completeRefusal(facts, user.id) : null) ??
                  startRefusal(facts, user.id) ??
                  completeRefusal(facts, user.id) ??
                  "There is nothing to do on this job right now.")}
            </p>
          )}
        </section>

        {furtherWork === null ? (
          <p role="status" className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5 text-sm font-semibold text-navy-900">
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
          />
        )}

        {job.completionNotes && (
          <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
            <p className="text-xs font-bold uppercase tracking-wide text-navy-600">
              What was recorded
            </p>
            <p className="mt-1 whitespace-pre-wrap text-sm text-navy-900">
              {job.completionNotes}
            </p>
          </section>
        )}
      </main>
    </>
  );
}
