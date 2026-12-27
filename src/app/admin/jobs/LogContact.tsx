"use client";

import { useActionState } from "react";

import { CONTACT_OUTCOMES } from "@/lib/jobs/arrange";
import { logContactAction, type LogContactState } from "./contact-actions";

/** Records that somebody was in touch with the tenant, and when. It rings nobody and sends nothing. */
export function LogContact({ jobId, reference }: { jobId: string; reference: string }) {
  const [state, action, pending] = useActionState<LogContactState, FormData>(logContactAction, {});
  const field = `outcome-${jobId}`;
  return (
    <form action={action} className="mt-3">
      <input type="hidden" name="jobId" value={jobId} />
      <label htmlFor={field} className="ops-muted block text-xs font-semibold">
        Been in touch with the tenant? Mark it as contacted<span className="sr-only"> for {reference}</span>
      </label>
      <div className="mt-1 flex flex-wrap gap-2">
        <select id={field} name="outcome" defaultValue="" required className="min-h-11 min-w-0 max-w-full flex-1 rounded-xl border px-3 text-sm sm:max-w-xs">
          <option value="" disabled>Choose what happened</option>
          {Object.entries(CONTACT_OUTCOMES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <button type="submit" disabled={pending} className="ops-button">{pending ? "Saving…" : "Mark contacted"}</button>
      </div>
      {state.message && <p role="status" className="mt-2 text-sm font-semibold">{state.message}</p>}
      {state.error && <p role="alert" className="mt-2 text-sm font-semibold text-flame-700">{state.error}</p>}
    </form>
  );
}
