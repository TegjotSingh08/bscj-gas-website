"use client";

import { useActionState } from "react";

import { markTestAction, restoreTestAction, type MarkState } from "./actions";

function Problem({ state }: { state: MarkState }) {
  return state.error ? <p role="alert" className="mt-2 text-sm font-semibold text-flame-700">{state.error}</p> : null;
}

/** Closed until somebody opens it, and it needs a reason, so one stray press marks nothing. */
export function MarkAsTest({ eventId, reference }: { eventId: string; reference: string }) {
  const [state, action, pending] = useActionState<MarkState, FormData>(markTestAction, {});
  const id = `reason-${reference}`;
  return (
    <details className="mt-3 text-sm">
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold">This was a test<span className="sr-only">: {reference}</span></summary>
      <form action={action} className="ops-inset p-4">
        <input type="hidden" name="eventId" value={eventId} />
        <label htmlFor={id} className="block font-semibold">How you know it was a test</label>
        <input id={id} name="reason" type="text" required minLength={3} maxLength={200} defaultValue={state.reason} autoComplete="off" className="mt-1 min-h-11 w-full min-w-0 rounded-xl border px-3 text-base" />
        <p className="ops-muted mt-2 text-xs leading-relaxed">It moves to “Marked as tests” and cannot be added as a job until it is restored. The calendar entry is not changed.</p>
        <button type="submit" disabled={pending} className="ops-button mt-3">{pending ? "Marking…" : "Mark as a test"}</button>
        <Problem state={state} />
      </form>
    </details>
  );
}

export function RestoreBooking({ eventId, reference }: { eventId: string; reference: string }) {
  const [state, action, pending] = useActionState<MarkState, FormData>(restoreTestAction, {});
  return (
    <form action={action} className="mt-3">
      <input type="hidden" name="eventId" value={eventId} />
      <button type="submit" disabled={pending} className="ops-button">{pending ? "Restoring…" : "Not a test, restore it"}<span className="sr-only"> {reference}</span></button>
      <Problem state={state} />
    </form>
  );
}
