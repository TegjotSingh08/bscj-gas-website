"use client";

import { useActionState, useState } from "react";

import { AccessSection, type AccessChoice } from "@/components/access/AccessSection";
import type { AccessInitial } from "@/lib/access/form";
import type { Occupancy } from "@/lib/access/model";
import {
  confirmCollectionAction,
  recordKeysAction,
  updateJobAccessAction,
  type AccessState,
} from "./access-actions";

/**
 * The office's access controls on a job: confirm a requested key collection,
 * record keys collected and returned, and set or change how we get in.
 *
 * Nothing is promised by the system: a requested collection window stays a
 * request until "Confirm collection" is pressed here, and it is separate from the
 * inspection appointment above.
 */

const button =
  "min-h-11 rounded-xl bg-navy-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-navy-800 disabled:opacity-60";
const secondary =
  "min-h-11 rounded-xl border-2 border-navy-300 px-5 py-2.5 text-sm font-bold text-navy-900 hover:border-navy-600 disabled:opacity-60";
const input =
  "mt-1 block w-full rounded-xl border-2 border-navy-200 px-4 py-3 text-base text-navy-900 focus:border-flame-500 focus:outline-none";

function Result({ state }: { state: AccessState }) {
  if (state.message) return <p role="status" className="mt-3 rounded-xl bg-trust-50 p-3 text-sm font-semibold text-navy-900">{state.message}</p>;
  if (state.error) return <p role="alert" className="mt-3 rounded-xl bg-flame-400/10 p-3 text-sm font-semibold text-navy-900">{state.error}</p>;
  return null;
}

export function KeysButtons({
  jobId,
  collected,
  returned,
}: {
  jobId: string;
  collected: boolean;
  returned: boolean;
}) {
  const [state, action, pending] = useActionState<AccessState, FormData>(recordKeysAction, {});
  if (returned) return null;
  const event = collected ? "returned" : "collected";
  return (
    <form action={action} className="mt-3">
      <input type="hidden" name="jobId" value={jobId} />
      <input type="hidden" name="event" value={event} />
      <button type="submit" disabled={pending} className={button}>
        {pending ? "Saving…" : collected ? "Keys returned" : "Keys collected"}
      </button>
      <Result state={state} />
    </form>
  );
}

export function ConfirmCollection({
  jobId,
  requestedStart,
  requestedEnd,
}: {
  jobId: string;
  requestedStart: string | null;
  requestedEnd: string | null;
}) {
  const [state, action, pending] = useActionState<AccessState, FormData>(confirmCollectionAction, {});
  return (
    <form action={action} className="mt-3 rounded-xl bg-navy-50 p-4">
      <input type="hidden" name="jobId" value={jobId} />
      <p className="text-sm font-bold text-navy-900">Confirm the collection</p>
      <p className="text-xs text-navy-600">
        Leave the window empty to confirm what was asked for, or set the time actually agreed with the holder. This does not book the inspection.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="mt-3 block text-sm font-bold text-navy-900">
          From
          <input type="datetime-local" name="collectionFrom" defaultValue={requestedStart ?? ""} className={input} />
        </label>
        <label className="mt-3 block text-sm font-bold text-navy-900">
          To
          <input type="datetime-local" name="collectionTo" defaultValue={requestedEnd ?? ""} className={input} />
        </label>
      </div>
      <label className="mt-3 block text-sm font-bold text-navy-900">
        Note for the agency <span className="font-normal text-navy-600">— optional</span>
        <input name="collectionNote" className={input} />
      </label>
      <button type="submit" disabled={pending} className={`${button} mt-3`}>
        {pending ? "Saving…" : "Confirm collection"}
      </button>
      <Result state={state} />
    </form>
  );
}

export function SetAccess({
  jobId,
  waitingOnTenant,
  hasAccess,
  occupancy,
  existing,
}: {
  jobId: string;
  waitingOnTenant: boolean;
  hasAccess: boolean;
  occupancy: Occupancy;
  existing?: { choice: AccessChoice; initial: AccessInitial } | null;
}) {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<AccessChoice>(existing?.choice ?? "");
  const [state, action, pending] = useActionState<AccessState, FormData>(updateJobAccessAction, {});

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${secondary} mt-3`}>
        {hasAccess ? "Change how we get in" : "Arrange access without the tenant"}
      </button>
    );
  }
  return (
    <form action={action} className="mt-3">
      <input type="hidden" name="jobId" value={jobId} />
      <AccessSection choice={choice} onChoice={setChoice} tenant={null} declaredOccupancy={occupancy} errors={state.errors} initial={existing?.initial} />
      {(waitingOnTenant || state.needsConfirmation) && (
        <label className="mt-3 flex min-h-11 cursor-pointer items-start gap-3 rounded-xl bg-flame-400/10 p-4 text-sm text-navy-900">
          <input type="checkbox" name="confirmSkipTenant" value="yes" className="mt-1" />
          <span>
            <strong>Withdraw the tenant&apos;s invitation.</strong> This job is waiting for the tenant to choose a time. Saving access means BSCJ
            fixes the appointment instead; the tenant&apos;s pending message is cancelled and their link stops working.
          </span>
        </label>
      )}
      {state.needsConfirmation && <p role="alert" className="mt-2 text-sm font-semibold text-flame-600">{state.needsConfirmation}</p>}
      <div className="mt-3 flex gap-3">
        <button type="submit" disabled={pending || choice === ""} className={button}>
          {pending ? "Saving…" : "Save access"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={secondary}>
          Cancel
        </button>
      </div>
      <Result state={state} />
    </form>
  );
}
