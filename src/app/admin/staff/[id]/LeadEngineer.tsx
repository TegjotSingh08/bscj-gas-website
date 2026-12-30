"use client";

import { useActionState } from "react";

import { setLeadEngineerAction, type EngineerAccessState } from "./actions";

/** Whether this engineer sees everybody's work. Says exactly what that opens and what it does not. */
export function LeadEngineer({ userId, lead }: { userId: string; lead: boolean }) {
  const [state, action, pending] = useActionState<EngineerAccessState, FormData>(setLeadEngineerAction, {});
  return (
    <section aria-labelledby="lead-engineer" className="ops-panel mt-8 p-4">
      <h2 id="lead-engineer" className="text-lg font-extrabold">Lead engineer</h2>
      <p className="mt-1 text-sm">{lead ? "They are a lead engineer." : "They see only the jobs given to them."}</p>
      <p className="ops-muted mt-2 text-sm leading-relaxed">
        A lead engineer can see every visit with its names and phone numbers, bookings from the website, every certificate and
        the renewals. They can check a finished certificate and release it, which emails it to the customer or the agency. They
        cannot see prices, invoices, payments or email addresses, and can only record work on their own jobs.
      </p>
      <form action={action} className="mt-4">
        <input type="hidden" name="userId" value={userId} />
        <input type="hidden" name="lead" value={lead ? "false" : "true"} />
        <button type="submit" disabled={pending} className="ops-button">
          {pending ? "Saving…" : lead ? "Stop being a lead engineer" : "Make them a lead engineer"}
        </button>
      </form>
      <p role="status" aria-live="polite" className="mt-3 text-sm font-semibold">{state.message ?? ""}</p>
      {state.error && <p role="alert" className="mt-1 text-sm font-semibold text-red-800">{state.error}</p>}
    </section>
  );
}
