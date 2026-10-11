"use client";

import { useActionState, useState } from "react";

import {
  placeHoldAction,
  releaseHoldAction,
  type BillingState,
} from "../billing/actions";

/**
 * A hold on this one job: automatic invoicing and reminders for it stop until
 * somebody releases it. It does not stop a person invoicing it by hand.
 */
export function JobBillingHold({
  jobId,
  held,
}: {
  jobId: string;
  held: { reason: string } | null;
}) {
  const [placed, place, placing] = useActionState<BillingState, FormData>(placeHoldAction, {});
  const [released, release, releasing] = useActionState<BillingState, FormData>(releaseHoldAction, {});
  const [reason, setReason] = useState("");

  if (held) {
    return (
      <form action={release} className="mt-3 rounded-xl border-2 border-flame-500 bg-flame-400/10 px-4 py-3 text-sm">
        <input type="hidden" name="subjectType" value="job" />
        <input type="hidden" name="subjectId" value={jobId} />
        <input type="hidden" name="source" value="admin" />
        <p className="font-bold text-navy-900">Billing hold: {held.reason}</p>
        <p className="mt-1 text-xs text-navy-700">Automatic invoicing and reminders are stopped for this job.</p>
        <button type="submit" disabled={releasing} className="mt-2 rounded-lg border-2 border-navy-300 bg-white px-3 py-1 text-xs font-bold text-navy-900">
          Release the hold
        </button>
        {released.error && <p role="alert" className="mt-1 text-xs font-bold text-flame-600">{released.error}</p>}
      </form>
    );
  }

  return (
    <details className="mt-3 rounded-xl border-2 border-navy-200 px-4 py-3">
      <summary className="cursor-pointer text-sm font-bold text-navy-900">Hold billing for this job</summary>
      <form action={place} className="mt-2 grid gap-2">
        <input type="hidden" name="subjectType" value="job" />
        <input type="hidden" name="subjectId" value={jobId} />
        <label className="block text-xs font-bold uppercase tracking-wide text-navy-600" htmlFor={`hold-${jobId}`}>Why</label>
        <input
          id={`hold-${jobId}`}
          name="reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className="w-full rounded-xl border-2 border-navy-200 px-3 py-2 text-sm"
        />
        <p className="text-xs text-navy-600">
          For a disputed charge or a change of scope. Stops automatic invoicing and reminders; nothing is cancelled.
        </p>
        <div>
          <button type="submit" disabled={placing} className="rounded-xl border-2 border-navy-300 px-4 py-2 text-sm font-bold text-navy-900">
            Place hold
          </button>
        </div>
        {placed.message && <p role="status" className="text-sm font-bold text-navy-900">{placed.message}</p>}
        {placed.error && <p role="alert" className="text-sm font-bold text-flame-600">{placed.error}</p>}
      </form>
    </details>
  );
}
