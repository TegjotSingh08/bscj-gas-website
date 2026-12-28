"use client";

import { useActionState } from "react";

import { recordVisitFinishedAction, type AssignState } from "./actions";

/**
 * For a visit done on paper. The engineer usually finishes the job on their phone;
 * when they did not, the office records it here and the certificate form opens.
 */
export function FinishVisit({ jobId, finished, latest, engineerName }: { jobId: string; finished: string; latest: string; engineerName: string }) {
  const [state, action, pending] = useActionState<AssignState, FormData>(recordVisitFinishedAction, {});
  return (
    <details className="ops-inset mt-4 px-4 py-2">
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-bold">The visit has been done: record it as finished</summary>
      <form action={action} className="pb-3">
        <input type="hidden" name="jobId" value={jobId} />
        <p className="text-sm leading-relaxed">Use this when it was done on paper and {engineerName} has not pressed “Work is done” on their phone.</p>
        <label htmlFor="finishedAt" className="mt-3 block text-sm font-semibold">When it finished (UK time)</label>
        <input id="finishedAt" name="finishedAt" type="datetime-local" required max={latest} defaultValue={finished} className="mt-1 min-h-11 w-full min-w-0 rounded-xl border px-3 text-base" aria-describedby="finishedAt-hint" />
        <p id="finishedAt-hint" className="ops-muted mt-1 text-xs">Filled in from the appointment. Change it if it finished at another time.</p>
        <button type="submit" disabled={pending} className="ops-button mt-3" data-variant="primary">{pending ? "Saving…" : "Yes, it is finished"}</button>
        <p className="ops-muted mt-2 text-xs">This cannot be undone. The certificate and the invoice can be done afterwards.</p>
        {state.error && <p role="alert" className="mt-2 text-sm font-semibold text-flame-700">{state.error}</p>}
      </form>
    </details>
  );
}
