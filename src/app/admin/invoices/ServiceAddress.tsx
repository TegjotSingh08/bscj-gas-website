"use client";

import { useActionState } from "react";

import { addressesDiffer, type AddressCorrection } from "@/lib/invoices/service-address";
import { setInvoiceAddressAction, type ActionState } from "./actions";

/**
 * Which address an invoice will print for one job, and the way to correct it.
 *
 * Correcting it changes neither the job's property nor what was booked, and never an issued invoice.
 */

const field =
  "mt-1 w-full rounded-xl border-2 border-navy-200 bg-white px-3 py-2 text-sm font-semibold text-navy-900 focus:border-flame-500";
const button =
  "min-h-11 rounded-xl border-2 border-navy-200 px-4 text-sm font-bold text-navy-900 hover:border-flame-500 disabled:opacity-60";

export function ServiceAddress({
  jobId,
  reference,
  booked,
  record,
  correction,
  billing,
}: {
  jobId: string;
  reference: string;
  booked: string | null;
  record: string | null;
  correction: AddressCorrection | null;
  /** Which address prints without a correction: a monthly invoice uses the booked one, a single-job one the record. */
  billing: "monthly" | "single";
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(setInvoiceAddressAction, {});
  const printing = correction?.address ?? (billing === "monthly" ? booked : record);
  const source = correction
    ? `office correction: ${correction.reason}`
    : billing === "monthly"
      ? "as saved on the job at booking"
      : "the property record as it is now";
  const differ = !correction && booked !== null && record !== null && addressesDiffer(booked, record);
  const id = `address-${jobId}`;

  return (
    <div data-testid="service-address" className="mt-2 text-sm text-navy-800">
      {differ && (
        <div role="note" className="rounded-xl border-2 border-flame-500 bg-flame-400/10 p-3">
          <p className="font-extrabold text-navy-900">Check the address: the two records differ</p>
          <p className="mt-1 break-words">Saved at booking: {booked}</p>
          <p className="break-words">Property record now: {record}</p>
        </div>
      )}
      <details className="mt-1">
        <summary className="min-h-11 cursor-pointer py-2 font-bold text-navy-900">
          {correction ? "Address corrected" : "Correct the address"}
        </summary>
        <p className="break-words">
          Will print: <strong>{printing ?? "no complete address"}</strong> ({source}).
        </p>
        <form action={action} className="mt-2">
          <input type="hidden" name="jobId" value={jobId} />
          {record && addressesDiffer(record, printing) && (
            <button type="submit" name="mode" value="record" disabled={pending} className={`${button} mr-2`}>
              Print the property record
            </button>
          )}
          {correction && (
            <button type="submit" name="mode" value="clear" disabled={pending} className={button}>
              Remove the correction
            </button>
          )}
        </form>
        <form action={action} className="mt-3">
          <input type="hidden" name="jobId" value={jobId} />
          <input type="hidden" name="mode" value="typed" />
          <label htmlFor={`${id}-address`} className="block text-xs font-bold uppercase tracking-wide text-navy-600">
            Address to print for {reference}
          </label>
          <textarea
            key={printing ?? ""}
            id={`${id}-address`}
            name="address"
            rows={2}
            maxLength={220}
            defaultValue={printing ?? ""}
            className={field}
          />
          {state.errors?.address && <p role="alert" className="mt-1 text-xs font-bold text-flame-700">{state.errors.address}</p>}
          <label htmlFor={`${id}-reason`} className="mt-2 block text-xs font-bold uppercase tracking-wide text-navy-600">
            Why it is wrong
          </label>
          <input id={`${id}-reason`} name="reason" maxLength={300} className={field} />
          {state.errors?.reason && <p role="alert" className="mt-1 text-xs font-bold text-flame-700">{state.errors.reason}</p>}
          <button type="submit" disabled={pending} className={`${button} mt-2`}>
            {pending ? "Saving…" : "Save corrected address"}
          </button>
        </form>
        <p className="mt-2 text-xs text-navy-600">
          This does not move the job to another property or change what was booked. An issued invoice is never changed.
        </p>
      </details>
      {state.error && (
        <p role="alert" className="mt-2 rounded-xl border-2 border-flame-500 bg-flame-400/10 px-3 py-2 font-semibold text-navy-900">
          {state.error}
        </p>
      )}
      {state.message && <p role="status" className="mt-2 font-semibold text-navy-900">{state.message}</p>}
    </div>
  );
}
