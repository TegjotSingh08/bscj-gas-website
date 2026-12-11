"use client";

import { useActionState } from "react";

import { resumeCollectionAction, type BillingState } from "../billing/actions";

/** Deliberate, confirmed, and kept apart from voiding: see `resumeCollectionAction`. */
export function ResumeCollection({ invoiceId }: { invoiceId: string }) {
  const [state, action, pending] = useActionState<BillingState, FormData>(resumeCollectionAction, {});
  return (
    <form action={action} className="mt-3 grid gap-2">
      <input type="hidden" name="invoiceId" value={invoiceId} />
      <label className="flex items-start gap-2 text-sm font-bold text-navy-900">
        <input type="checkbox" name="confirm" value="yes" className="mt-0.5 h-5 w-5 flex-none" />
        <span>The remaining balance is still payable. Resume the pay link, Checkout and reminders.</span>
      </label>
      <p className="text-xs text-navy-600">
        An invoice with payment history cannot be voided here, so a refund or lost dispute that changes what is owed
        needs a separate, supported process that has not been built. This button changes no invoice and no payment.
      </p>
      <div>
        <button type="submit" disabled={pending} className="rounded-xl border-2 border-navy-300 px-4 py-2 text-sm font-bold text-navy-900 hover:border-flame-500">
          Resume collection
        </button>
      </div>
      {state.message && <p role="status" className="text-sm font-bold text-navy-900">{state.message}</p>}
      {state.error && <p role="alert" className="text-sm font-bold text-flame-700">{state.error}</p>}
    </form>
  );
}
