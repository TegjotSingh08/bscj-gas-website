"use client";

import { useActionState, useState } from "react";

import {
  queueCertificateEmailAction,
  releaseCertificateAction,
  updateRenewalAction,
  requeueCertificateEmailAction,
  returnCertificateAction,
  type ReleaseActionState,
} from "./actions";
import {
  MAX_CERTIFICATE_NUMBER,
  MAX_RETURN_REASON,
} from "@/lib/documents/release";
import type {
  JobCertificate,
  PendingDocument,
  RecipientAddress,
} from "@/lib/documents/certificates";
import { defaultRecipient } from "@/lib/documents/release";
import { CopiesSent, CopyTo } from "../CopyTo";

/**
 * Reading a certificate, releasing it, and deciding who is told.
 *
 * Three deliberate frictions, and each is the point rather than an
 * oversight:
 *
 * 1. **The document has to be opened before the form will submit.** Not a
 *    real guarantee — nobody can be made to read — but "released" is a
 *    person's assertion that they looked, and a form that can be completed
 *    without the PDF ever being opened invites exactly that.
 * 2. **The number and both dates are typed.** They are read off the PDF.
 *    Nothing is prefilled, because a prefilled figure is one nobody checks,
 *    and no numbering scheme or renewal calculation exists here to prefill
 *    from.
 * 3. **The addresses are shown, not the roles.** "Email the agency" is not
 *    something anybody can check; `lettings@example.com` is.
 */

const field =
  "mt-1 w-full rounded-xl border-2 border-navy-200 bg-white px-3 py-2 text-sm font-semibold text-navy-900 focus:border-flame-500";

function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label
        htmlFor={id}
        className="block text-xs font-bold uppercase tracking-wide text-navy-600"
      >
        {label}
      </label>
      {children}
      {hint && !error && <p className="mt-1 text-xs text-navy-600">{hint}</p>}
      {error && (
        <p role="alert" className="mt-1 text-xs font-bold text-flame-700">
          {error}
        </p>
      )}
    </div>
  );
}

export function ReleaseCertificate({
  jobId,
  document,
  isCorrection,
  recipients,
  landlordDetails = "ok",
}: {
  jobId: string;
  document: PendingDocument;
  isCorrection: boolean;
  /** Who it is emailed to on release, with the address each one resolves to now. */
  recipients: RecipientAddress[];
  /**
   * ok: nothing to say. known_missing: a generated record lacks them, so release is refused (return it).
   * unverified: an upload with no record behind it, so the reviewer must verify the PDF.
   */
  landlordDetails?: "ok" | "known_missing" | "unverified";
}) {
  const [state, action, pending] = useActionState<ReleaseActionState, FormData>(
    releaseCertificateAction,
    {},
  );
  const [opened, setOpened] = useState(false);
  const errors = state.errors ?? {};
  const first = defaultRecipient(recipients);

  return (
    <div className="rounded-xl border-2 border-navy-200 bg-navy-50 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-bold text-navy-900">{document.filename}</p>
        <p className="text-xs text-navy-600">
          {(document.sizeBytes / 1024).toFixed(0)} KB · uploaded by{" "}
          {document.uploadedByName ?? "an engineer"} ·{" "}
          {document.uploadedAt.toLocaleString("en-GB", {
            dateStyle: "medium",
            timeStyle: "short",
          })}
        </p>
      </div>

      <a
        href={`/api/documents/${document.id}`}
        target="_blank"
        rel="noopener"
        onClick={() => setOpened(true)}
        className="mt-3 inline-block rounded-xl bg-flame-500 px-5 py-2.5 text-sm font-extrabold text-navy-900 hover:bg-flame-400"
      >
        Open the PDF to review it
      </a>

      <form action={action} className="mt-4 grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="jobId" value={jobId} />
        <input type="hidden" name="documentId" value={document.id} />

        <Field
          id={`certificateNumber-${document.id}`}
          label="Certificate number"
          hint="Exactly as printed on the PDF."
          error={errors.certificateNumber}
        >
          <input
            id={`certificateNumber-${document.id}`}
            name="certificateNumber"
            type="text"
            required
            maxLength={MAX_CERTIFICATE_NUMBER}
            className={field}
          />
        </Field>

        <Field
          id={`inspectionDate-${document.id}`}
          label="Inspection date"
          hint="The day the inspection was carried out."
          error={errors.inspectionDate}
        >
          <input
            id={`inspectionDate-${document.id}`}
            name="inspectionDate"
            type="date"
            required
            className={field}
          />
        </Field>

        <Field
          id={`nextDueDate-${document.id}`}
          label="Next due date"
          hint="Read it off the PDF. Nothing here calculates it."
          error={errors.nextDueDate}
        >
          <input
            id={`nextDueDate-${document.id}`}
            name="nextDueDate"
            type="date"
            required
            className={field}
          />
        </Field>

        {landlordDetails === "known_missing" && (
          <p role="note" className="rounded-xl border border-flame-500 bg-flame-400/10 p-3 text-sm text-navy-900 sm:col-span-2">
            <strong>This record is missing the landlord&apos;s name or address, so it cannot be released.</strong> Use “Something is wrong — send it back to
            the engineer” below. The corrected record will carry them; a tick-box cannot override a known gap.
          </p>
        )}
        {landlordDetails === "unverified" && (
          <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-flame-500 bg-flame-400/10 p-3 text-sm text-navy-900 sm:col-span-2">
            <input type="checkbox" name="landlordDetailsConfirmed" value="yes" className="mt-1" />
            <span>
              <strong>This document was not generated from a record.</strong> I have checked that the PDF shows the landlord&apos;s name and
              address, or an explicitly identified agent&apos;s. The inspected property&apos;s address is not a substitute.
            </span>
          </label>
        )}

        {isCorrection && (
          <Field
            id={`correctionReason-${document.id}`}
            label="What is being corrected"
            hint="This job already has an issued certificate. The existing one is kept and marked superseded."
            error={errors.correctionReason}
          >
            <input
              id={`correctionReason-${document.id}`}
              name="correctionReason"
              type="text"
              required
              maxLength={500}
              className={field}
            />
          </Field>
        )}

        <fieldset className="sm:col-span-2">
          <legend className="text-xs font-bold uppercase tracking-wide text-navy-600">Email it on release to</legend>
          {recipients.length === 0 && <p className="mt-1 text-sm text-navy-700">Nobody is on file, so nothing is emailed.</p>}
          {recipients.map((r) => (
            <label key={r.recipient} className="mt-1 flex min-h-11 items-center gap-3 text-sm">
              <input type="checkbox" name="recipients" value={r.recipient} defaultChecked={r.recipient === first} disabled={r.address === null} className="h-5 w-5 shrink-0" />
              <span className="min-w-0 [overflow-wrap:anywhere]">
                <span className="font-bold text-navy-900">{r.label}</span>{" "}
                {r.address ?? <strong className="text-flame-700">No email address on file, so it cannot be sent.</strong>}
              </span>
            </label>
          ))}
          <CopyTo id={`copy-${document.id}`} />
        </fieldset>

        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={pending || !opened}
            className="w-full rounded-xl bg-navy-900 px-5 py-3 text-sm font-extrabold text-white hover:bg-navy-800 disabled:opacity-50 sm:w-auto"
          >
            {pending
              ? "Releasing…"
              : isCorrection
                ? "Release as a correction"
                : "Release this certificate"}
          </button>
          {!opened && (
            <p className="mt-2 text-xs font-semibold text-navy-700">
              Open the PDF first. Releasing says you have read it.
            </p>
          )}
          <p className="mt-2 text-xs text-navy-600">
            Releasing issues it and emails the PDF straight away to whoever is
            ticked. Untick them to release it without an email. It goes from
            the system, so it will not be in your own Sent folder.
          </p>
        </div>
      </form>

      {state.message && (
        <p role="status" className="mt-3 text-sm font-bold text-navy-900">
          {state.message}
        </p>
      )}
      {state.error && (
        <p role="alert" className="mt-3 text-sm font-bold text-flame-700">
          {state.error}
        </p>
      )}
    </div>
  );
}

/** One recipient's delivery state, as the outbox records it. */
export type RecipientState = {
  id: string;
  recipient: string;
  /** The address that was approved, frozen when it was queued. */
  approvedAddress: string | null;
  state: string;
  attempts: number;
  lastError: string | null;
  sentAt: Date | null;
};

/** Failure reasons that mean "somebody changed something", not "try again". */
const REVOKED: Record<string, string> = {
  approved_address_changed:
    "The address on file changed after this was approved, so it was not sent there. Check the address below and send it again.",
  agency_deactivated: "That agency has been deactivated.",
  agency_no_longer_on_job: "That agency is no longer on this job.",
  customer_deactivated: "That customer has been deactivated.",
  attachment_too_large: "The PDF is too large to attach.",
  superseded_by_correction:
    "A correction was issued before this went out, so it was stood down. Send the current version.",
};

function StateLine({ state }: { state: RecipientState }) {
  if (state.state === "sent") {
    return (
      <span className="block text-xs font-bold text-trust-600">
        Accepted by the email provider
        {state.sentAt
          ? ` on ${state.sentAt.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}`
          : ""}
        . That is not proof it was delivered: if they cannot find it, ask them to check their junk folder.
      </span>
    );
  }
  if (state.state === "pending") {
    return (
      <span className="block text-xs font-bold text-navy-700">
        Queued{state.attempts > 0 ? ` · ${state.attempts} attempt${state.attempts === 1 ? "" : "s"} so far` : ""} — it is tried again on its own, about every 15 minutes.
      </span>
    );
  }
  const explanation = state.lastError ? REVOKED[state.lastError] : null;
  return (
    <span className="block text-xs font-bold text-flame-700">
      {state.state === "failed" ? "Not sent" : "Stood down"}
      {explanation ? ` — ${explanation}` : state.lastError ? ` — ${state.lastError.replace(/_/g, " ")}` : ""}
    </span>
  );
}

/**
 * Trying one recipient again.
 *
 * Reuses the same queue row and its key, so the provider still sees one
 * message — and re-approves whatever address is on file now, which is the
 * address shown immediately above the button.
 */
function RetryRecipient({
  jobId,
  certificateId,
  recipient,
}: {
  jobId: string;
  certificateId: string;
  recipient: string;
}) {
  const [state, action, pending] = useActionState<ReleaseActionState, FormData>(
    requeueCertificateEmailAction,
    {},
  );
  return (
    <form action={action} className="mt-2">
      <input type="hidden" name="certificateId" value={certificateId} />
      <input type="hidden" name="jobId" value={jobId} />
      <input type="hidden" name="recipient" value={recipient} />
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg border-2 border-navy-300 bg-white px-3 py-1.5 text-xs font-bold text-navy-900 hover:border-flame-500 disabled:opacity-60"
      >
        {pending ? "Sending…" : "Send again to the address above"}
      </button>
      {state.message && (
        <span role="status" className="ml-2 text-xs font-bold text-navy-900">
          {state.message}
        </span>
      )}
      {state.error && (
        <span role="alert" className="ml-2 text-xs font-bold text-flame-700">
          {state.error}
        </span>
      )}
    </form>
  );
}

/**
 * Moving the renewal from a certificate that is already released.
 *
 * The recovery control. Releasing writes the certificate and then the
 * compliance position, and the two cannot be one statement — the position has
 * to point at the certificate's id, which does not exist until the certificate
 * is written. So "released, but the renewal did not move" is reachable, and the
 * answer is a button rather than a developer.
 *
 * Idempotent: pressing it when the renewal already matches says so and changes
 * nothing. It is shown on every issued certificate rather than only after a
 * failure, because an administrator who sees a stale due date should not have
 * to reproduce the failure to find the fix.
 */
export function UpdateRenewal({
  jobId,
  certificateId,
}: {
  jobId: string;
  certificateId: string;
}) {
  const [state, action, pending] = useActionState<ReleaseActionState, FormData>(
    updateRenewalAction,
    {},
  );

  return (
    <form action={action} className="mt-3">
      <input type="hidden" name="jobId" value={jobId} />
      <input type="hidden" name="certificateId" value={certificateId} />

      {state.error && (
        <p
          role="alert"
          className="mb-2 rounded-lg border-2 border-flame-500 bg-flame-400/10 px-3 py-2 text-xs font-semibold text-navy-900"
        >
          {state.error}
        </p>
      )}
      {state.message && (
        <p
          role="status"
          className="mb-2 rounded-lg border-2 border-navy-200 bg-navy-50 px-3 py-2 text-xs font-semibold text-navy-900"
        >
          {state.message}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="rounded-lg border-2 border-navy-300 bg-white px-3 py-1.5 text-xs font-bold text-navy-900 hover:border-navy-600 disabled:opacity-60"
      >
        {pending ? "Updating…" : "Update the renewal from this certificate"}
      </button>
      <span className="ml-2 text-xs text-navy-600">
        Safe to press at any time — it does nothing if the renewal already
        matches.
      </span>
    </form>
  );
}

/**
 * Sending a released certificate to somebody it has not gone to yet, with the
 * addresses in front of you. The usual send happens on release; this is for the rest,
 * so nothing is ticked.
 */
export function SendCertificate({
  jobId,
  certificate,
  recipients,
  states,
}: {
  jobId: string;
  certificate: JobCertificate;
  recipients: RecipientAddress[];
  /** What the outbox says about each recipient, for this version. */
  states: RecipientState[];
}) {
  const [state, action, pending] = useActionState<ReleaseActionState, FormData>(
    queueCertificateEmailAction,
    {},
  );

  const stateFor = (recipient: string) =>
    states.find((s) => s.recipient === recipient) ?? null;

  const choosable = recipients.filter(
    (r) => r.address !== null && stateFor(r.recipient) === null,
  );

  /*
    The queue form is a **sibling** of the recipient list, not its parent,
    and the checkboxes join it with the `form` attribute.

    That is not a stylistic choice. Each retry control is itself a form,
    and an HTML form cannot contain another — a browser drops the inner
    one, so the retry button silently became a submit button for the queue
    form and did nothing at all. This shape keeps both working.
  */
  const queueId = `queue-${certificate.id}`;

  return (
    <div className="mt-3">
      <p className="text-xs font-bold uppercase tracking-wide text-navy-600">
        Send this certificate · version {certificate.version}
      </p>
      <p className="mt-1 text-xs text-navy-600">
        The PDF is attached, so a recipient without an account gets the
        document itself.
      </p>

      <form id={queueId} action={action}>
        <input type="hidden" name="certificateId" value={certificate.id} />
        <input type="hidden" name="jobId" value={jobId} />
      </form>

      {recipients.length === 0 ? (
        <p className="mt-2 text-sm text-navy-700">
          This job has nobody on file to send to.
        </p>
      ) : (
        <>
          <ul className="mt-2 grid gap-2">
            {recipients.map((r) => {
              const sent = stateFor(r.recipient);
              const retryable =
                sent !== null && (sent.state === "failed" || sent.state === "cancelled");
              return (
                <li key={r.recipient}>
                  <div className="rounded-xl border-2 border-navy-200 bg-white px-4 py-3">
                    <label className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        form={queueId}
                        name="recipients"
                        value={r.recipient}
                        disabled={r.address === null || sent !== null}
                        className="mt-1 h-5 w-5"
                      />
                      <span className="text-sm">
                        <span className="block font-bold text-navy-900">
                          {r.label}
                        </span>
                        {/* The actual address, before anything is sent. */}
                        {r.address ? (
                          <span className="block break-all font-mono text-xs text-navy-700">
                            {r.address}
                          </span>
                        ) : (
                          <span className="block text-xs font-bold text-flame-700">
                            No email address on file — cannot be sent.
                          </span>
                        )}
                        {sent && <StateLine state={sent} />}
                        {sent?.approvedAddress &&
                          r.address &&
                          sent.approvedAddress !== r.address && (
                            <span className="block break-all text-xs font-bold text-flame-700">
                              Approved for {sent.approvedAddress}, which is no
                              longer the address on file.
                            </span>
                          )}
                      </span>
                    </label>
                    {retryable && r.address && (
                      <RetryRecipient
                        jobId={jobId}
                        certificateId={certificate.id}
                        recipient={r.recipient}
                      />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          {choosable.length > 0 && (
            <>
              <button
                type="submit"
                form={queueId}
                disabled={pending}
                className="mt-3 rounded-xl border-2 border-navy-300 bg-white px-5 py-2.5 text-sm font-bold text-navy-900 hover:border-flame-500 disabled:opacity-60"
              >
                {pending ? "Sending…" : "Send the email"}
              </button>
              <p className="mt-2 text-xs text-navy-600">
                It goes straight away, with the PDF attached. If it cannot go
                yet it is kept for the address above and tried again.
              </p>
            </>
          )}

          {state.message && (
            <p role="status" className="mt-2 text-sm font-bold text-navy-900">
              {state.message}
            </p>
          )}
          {state.error && (
            <p role="alert" className="mt-2 text-sm font-bold text-flame-700">
              {state.error}
            </p>
          )}
        </>
      )}
      <SendCopy jobId={jobId} certificateId={certificate.id} />
      <CopiesSent copies={states.filter((s) => s.recipient === "copy").map((s) => ({ id: s.id, address: s.approvedAddress, state: s.state, at: s.sentAt }))} />
    </div>
  );
}

/** A copy for somebody who is not on file, such as a second landlord. Its own form, so nothing else is sent with it. */
function SendCopy({ jobId, certificateId }: { jobId: string; certificateId: string }) {
  const [state, action, pending] = useActionState<ReleaseActionState, FormData>(queueCertificateEmailAction, {});
  return (
    <form action={action} className="mt-3 border-t-2 border-navy-200 pt-2">
      <input type="hidden" name="certificateId" value={certificateId} />
      <input type="hidden" name="jobId" value={jobId} />
      <CopyTo id={`copy-${certificateId}`} label="Send a copy to somebody else" />
      <button type="submit" disabled={pending} className="mt-2 min-h-11 rounded-xl border-2 border-navy-300 bg-white px-5 text-sm font-bold text-navy-900 hover:border-flame-500 disabled:opacity-60">
        {pending ? "Sending…" : "Send the copy"}
      </button>
      {state.message && <p role="status" className="mt-2 text-sm font-bold text-navy-900">{state.message}</p>}
      {state.error && <p role="alert" className="mt-2 text-sm font-bold text-flame-700">{state.error}</p>}
    </form>
  );
}

/**
 * Sending a record back instead of releasing it.
 *
 * Kept visibly apart from the release form and closed by default: releasing is
 * the usual outcome and this is the exception. It says plainly what it does
 * and what it does not — the original is kept, nothing is issued — because the
 * point of asking for a reason is that the engineer acts on it.
 */
export function ReturnForCorrection({
  jobId,
  documentId,
}: {
  jobId: string;
  documentId: string;
}) {
  const [state, action, pending] = useActionState<ReleaseActionState, FormData>(
    returnCertificateAction,
    {},
  );
  /* Controlled: React resets an uncontrolled form after a refused action too. */
  const [reason, setReason] = useState("");

  return (
    <details className="mt-3 rounded-xl border-2 border-navy-200 bg-white px-4 py-3">
      <summary className="cursor-pointer text-sm font-bold text-navy-900">
        Something is wrong — send it back to the engineer
      </summary>
      <form action={action} className="mt-3 grid gap-2">
        <input type="hidden" name="jobId" value={jobId} />
        <input type="hidden" name="documentId" value={documentId} />
        <label
          htmlFor={`returnReason-${documentId}`}
          className="block text-xs font-bold uppercase tracking-wide text-navy-600"
        >
          What needs correcting
        </label>
        <textarea
          id={`returnReason-${documentId}`}
          name="reason"
          required
          rows={3}
          minLength={3}
          maxLength={MAX_RETURN_REASON}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          className={field}
        />
        <p className="text-xs leading-relaxed text-navy-600">
          The engineer sees this when they open the job. This record is kept
          exactly as it is and is no longer waiting for review; nothing is
          issued and nobody is emailed. Their signatures are cleared, so they
          have to correct it, sign it again and resubmit — and you review the
          new one before anything is released.
        </p>
        <div>
          <button
            type="submit"
            disabled={pending}
            className="rounded-xl border-2 border-flame-500 bg-white px-4 py-2 text-sm font-extrabold text-navy-900 hover:bg-flame-400/10 disabled:opacity-60"
          >
            {pending ? "Returning…" : "Return for correction"}
          </button>
        </div>
        {state.message && (
          <p role="status" className="text-sm font-semibold text-navy-900">
            {state.message}
          </p>
        )}
        {state.error && (
          <p role="alert" className="text-sm font-semibold text-flame-700">
            {state.error}
          </p>
        )}
      </form>
    </details>
  );
}
