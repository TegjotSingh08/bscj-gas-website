"use client";

import { useActionState, useState } from "react";

import { AccessSection, type AccessChoice } from "@/components/access/AccessSection";
import type { AccessInitial } from "@/lib/access/form";
import type { Occupancy } from "@/lib/access/model";
import { changeAccessAction, type ChangeAccessState } from "../access-actions";

/**
 * Correct how BSCJ gets in. Pre-filled from what was submitted, except the key
 * safe's location and code, which an agency is never sent back: blank keeps them.
 */
export function ChangeAccess({
  jobId,
  occupancy,
  existing,
  waitingOnTenant,
}: {
  jobId: string;
  occupancy: Occupancy;
  existing: { choice: AccessChoice; initial: AccessInitial };
  waitingOnTenant: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<AccessChoice>(existing.choice);
  const [state, action, pending] = useActionState<ChangeAccessState, FormData>(changeAccessAction, {});

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-4 min-h-12 rounded-xl border-2 border-navy-300 px-5 text-sm font-bold text-navy-900">
        Correct the access details
      </button>
    );
  }
  return (
    <form action={action} className="mt-4">
      <input type="hidden" name="jobId" value={jobId} />
      <AccessSection choice={choice} onChoice={setChoice} tenant={null} declaredOccupancy={occupancy} errors={state.errors} initial={existing.initial} />
      {(waitingOnTenant || state.needsConfirmation) && (
        <label className="mt-3 flex min-h-11 cursor-pointer items-start gap-3 rounded-xl bg-flame-400/10 p-4 text-sm text-navy-900">
          <input type="checkbox" name="confirmSkipTenant" value="yes" className="mt-1" />
          <span>
            <strong>Withdraw the tenant&apos;s invitation.</strong> This job is waiting for the tenant to choose a time; BSCJ will fix the appointment instead.
          </span>
        </label>
      )}
      {state.needsConfirmation && <p role="alert" className="mt-2 text-sm font-semibold text-flame-600">{state.needsConfirmation}</p>}
      <div className="mt-3 flex gap-3">
        <button type="submit" disabled={pending || choice === ""} className="min-h-12 rounded-xl bg-navy-900 px-5 text-sm font-extrabold text-white disabled:opacity-50">
          {pending ? "Saving…" : "Save changes"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="min-h-12 rounded-xl border-2 border-navy-300 px-5 text-sm font-bold text-navy-900">
          Cancel
        </button>
      </div>
      {state.error && <p role="alert" className="mt-3 text-sm font-semibold text-flame-600">{state.error}</p>}
      {state.message && <p role="status" className="mt-3 text-sm font-semibold text-trust-600">{state.message}</p>}
    </form>
  );
}
