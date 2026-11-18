"use client";

import { useActionState } from "react";

import { recordKeysEngineerAction, type WorkState } from "./actions";

/** One large button: keys collected, then keys returned. Nothing is shown as saved until the server says so. */
export function EngineerKeys({
  jobId,
  collected,
  returned,
}: {
  jobId: string;
  collected: boolean;
  returned: boolean;
}) {
  const [state, action, pending] = useActionState<WorkState, FormData>(recordKeysEngineerAction, {});
  if (returned) return null;
  return (
    <form action={action} className="mt-3">
      <input type="hidden" name="jobId" value={jobId} />
      <input type="hidden" name="event" value={collected ? "returned" : "collected"} />
      <button
        type="submit"
        disabled={pending}
        className="min-h-14 w-full rounded-2xl bg-navy-900 px-6 py-4 text-base font-extrabold text-white hover:bg-navy-800 disabled:opacity-60"
      >
        {pending ? "Saving…" : collected ? "Keys returned" : "Keys collected"}
      </button>
      {state.message && <p role="status" className="mt-2 text-sm font-semibold text-navy-900">{state.message}</p>}
      {state.error && <p role="alert" className="mt-2 text-sm font-semibold text-flame-700">{state.error}</p>}
    </form>
  );
}
