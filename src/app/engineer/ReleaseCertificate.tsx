"use client";

import { useActionState, useState } from "react";

import { isoToUk } from "@/lib/documents/certificate-editor";
import { MAX_CERTIFICATE_NUMBER, MAX_CORRECTION_REASON } from "@/lib/documents/release";
import { releaseFromPhoneAction, type PhoneReleaseState } from "./release-actions";

const input = "mt-1 block min-h-12 w-full rounded-xl border-2 border-navy-200 bg-white px-3 text-base text-navy-900";

/**
 * Reading the finished PDF and issuing it, on a phone, for a lead engineer.
 *
 * The PDF has to be opened first, as it does in the office. A record made in the app
 * already holds its own number and dates, so they are shown, not typed.
 */
export function ReleaseCertificate({
  jobId,
  document,
  recorded,
  isCorrection,
  emailTo,
}: {
  jobId: string;
  document: { id: string; filename: string };
  /** From the signed record. Null for an uploaded PDF, whose details are typed. */
  recorded: { certificateNumber: string; inspectionDate: string; nextDueDate: string } | null;
  isCorrection: boolean;
  /** "the agency", "the customer", or null when there is no email address on file. Never the address. */
  emailTo: string | null;
}) {
  const [state, action, pending] = useActionState<PhoneReleaseState, FormData>(releaseFromPhoneAction, {});
  const [opened, setOpened] = useState(false);
  const errors = state.errors ?? {};
  const id = (name: string) => `${name}-${document.id}`;
  const problem = (name: string) => errors[name] && <span role="alert" className="mt-1 block font-bold text-flame-700">{errors[name]}</span>;

  return (
    <div className="mt-3 rounded-2xl border-2 border-flame-500 bg-white p-4">
      <h3 className="text-base font-extrabold text-navy-900">Check it and release it</h3>
      <p className="mt-1 text-sm text-navy-800">
        Read the finished certificate. If it is right, release it{emailTo ? ` and it is emailed to ${emailTo} straight away.` : "."}
      </p>
      {!emailTo && <p role="note" className="mt-2 text-sm font-semibold text-flame-700">There is no email address on file, so it will be issued but not emailed. The office can send it.</p>}

      <a href={`/api/documents/${document.id}`} target="_blank" rel="noopener" onClick={() => setOpened(true)} className="mt-3 flex min-h-12 items-center justify-center rounded-xl border-2 border-navy-900 px-4 text-base font-extrabold text-navy-900">
        {opened ? "Read the certificate again" : "1. Read the certificate"}
      </a>

      <form action={action} className="mt-3 grid gap-3 text-sm">
        <input type="hidden" name="jobId" value={jobId} />
        <input type="hidden" name="documentId" value={document.id} />
        {recorded ? (
          <dl className="grid grid-cols-2 gap-3 rounded-xl bg-navy-50 p-3">
            <div className="col-span-2 min-w-0"><dt className="text-xs text-navy-600">Certificate number</dt><dd className="font-bold [overflow-wrap:anywhere]">{recorded.certificateNumber}</dd></div>
            <div><dt className="text-xs text-navy-600">Inspected</dt><dd className="font-bold">{isoToUk(recorded.inspectionDate)}</dd></div>
            <div><dt className="text-xs text-navy-600">Next due</dt><dd className="font-bold">{isoToUk(recorded.nextDueDate)}</dd></div>
          </dl>
        ) : (
          <>
            <label htmlFor={id("number")} className="font-semibold">Certificate number, as printed<input id={id("number")} name="certificateNumber" required maxLength={MAX_CERTIFICATE_NUMBER} className={input} />{problem("certificateNumber")}</label>
            <label htmlFor={id("inspected")} className="font-semibold">Inspection date<input id={id("inspected")} name="inspectionDate" type="date" required className={input} />{problem("inspectionDate")}</label>
            <label htmlFor={id("due")} className="font-semibold">Next due date, as printed<input id={id("due")} name="nextDueDate" type="date" required className={input} />{problem("nextDueDate")}</label>
            <label className="flex min-h-12 items-start gap-3 rounded-xl border-2 border-navy-200 p-3">
              <input type="checkbox" name="landlordDetailsConfirmed" value="yes" className="mt-0.5 size-5 shrink-0" />
              <span>I have checked that the PDF shows the landlord’s name and address, or the agent’s.</span>
            </label>
          </>
        )}
        {isCorrection && (
          <label htmlFor={id("reason")} className="font-semibold">What is being corrected<input id={id("reason")} name="correctionReason" required maxLength={MAX_CORRECTION_REASON} className={input} />
            <span className="mt-1 block font-normal text-navy-700">A certificate was already issued for this job. It is kept and marked as replaced.</span>
            {problem("correctionReason")}
          </label>
        )}
        {recorded && Object.keys(errors).filter((key) => key !== "correctionReason").map((key) => <p key={key} role="alert" className="font-bold text-flame-700">{errors[key]}</p>)}
        <button type="submit" disabled={pending || !opened} className="min-h-14 rounded-xl bg-flame-500 px-4 text-base font-extrabold text-navy-900 disabled:opacity-50">
          {pending ? "Releasing…" : emailTo ? "2. Release and email it" : "2. Release it"}
        </button>
        {!opened && <p className="text-navy-700">Read the certificate first. Releasing says you have checked it.</p>}
        <p className="text-xs text-navy-700">If something is wrong, do not release it. Ask the office to send it back to you to correct.</p>
      </form>
      {state.message && <p role="status" className="mt-3 text-sm font-bold text-navy-900">{state.message}</p>}
      {state.error && <p role="alert" className="mt-3 text-sm font-bold text-flame-700">{state.error}</p>}
    </div>
  );
}
