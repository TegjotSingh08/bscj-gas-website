"use client";

import { useActionState } from "react";

import {
  prepareMonthlyAction,
  removeMonthlyJobAction,
  saveMonthlyAddressAction,
  type ActionState,
} from "./actions";

/** The forms of monthly billing. None of them issues or sends anything. */

const field =
  "mt-1 w-full rounded-xl border-2 border-navy-200 bg-white px-3 py-2 text-sm font-semibold text-navy-900 focus:border-flame-500";

function Problem({ state }: { state: ActionState }) {
  if (!state.error) return null;
  return (
    <p role="alert" className="mt-2 rounded-xl border-2 border-flame-500 bg-flame-400/10 px-3 py-2 text-sm font-semibold text-navy-900">
      {state.error}
    </p>
  );
}

export function PrepareMonthly({
  organisationId,
  payerId,
  month,
  label,
}: {
  organisationId: string;
  payerId: string;
  month: string;
  label: string;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(prepareMonthlyAction, {});
  return (
    <form action={action} className="mt-3">
      <input type="hidden" name="organisationId" value={organisationId} />
      <input type="hidden" name="payerId" value={payerId} />
      <input type="hidden" name="month" value={month} />
      <button
        type="submit"
        disabled={pending}
        className="min-h-11 rounded-xl bg-flame-500 px-6 py-3 text-sm font-bold text-white hover:bg-flame-600 disabled:opacity-60"
      >
        {pending ? "Preparing…" : `Prepare the ${label} draft`}
      </button>
      <Problem state={state} />
    </form>
  );
}

export function RemoveMonthlyJob({ invoiceId, jobId, reference }: { invoiceId: string; jobId: string; reference: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(removeMonthlyJobAction, {});
  return (
    <form action={action}>
      <input type="hidden" name="invoiceId" value={invoiceId} />
      <input type="hidden" name="jobId" value={jobId} />
      <button
        type="submit"
        disabled={pending}
        className="min-h-11 text-sm font-bold text-flame-700 hover:underline disabled:opacity-60"
      >
        {pending ? "Removing…" : `Take ${reference} off`}
      </button>
      <Problem state={state} />
    </form>
  );
}

export function MonthlyAddress({ invoiceId, address, postcode }: { invoiceId: string; address: string; postcode: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveMonthlyAddressAction, {});
  return (
    <form action={action} className="mt-4 border-t border-navy-100 pt-4">
      <input type="hidden" name="invoiceId" value={invoiceId} />
      <label htmlFor="billingAddress" className="block text-xs font-bold uppercase tracking-wide text-navy-600">
        Agency billing address
      </label>
      <textarea id="billingAddress" name="billingAddress" rows={3} defaultValue={address} className={field} />
      {state.errors?.billingAddress && <p role="alert" className="mt-1 text-xs font-bold text-flame-700">{state.errors.billingAddress}</p>}
      <label htmlFor="billingPostcode" className="mt-3 block text-xs font-bold uppercase tracking-wide text-navy-600">
        Billing postcode
      </label>
      <input id="billingPostcode" name="billingPostcode" defaultValue={postcode} className={field} />
      {state.errors?.billingPostcode && <p role="alert" className="mt-1 text-xs font-bold text-flame-700">{state.errors.billingPostcode}</p>}
      <button
        type="submit"
        disabled={pending}
        className="mt-3 min-h-11 rounded-xl border-2 border-navy-200 px-5 text-sm font-bold text-navy-900 hover:border-flame-500 disabled:opacity-60"
      >
        {pending ? "Saving…" : "Save address"}
      </button>
      <Problem state={state} />
      {state.message && <p role="status" className="mt-2 text-sm font-semibold text-navy-900">{state.message}</p>}
    </form>
  );
}
