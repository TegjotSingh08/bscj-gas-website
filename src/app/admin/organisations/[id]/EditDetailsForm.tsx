"use client";

import { useActionState } from "react";

import { updateOrganisationDetailsAction, type ActionState } from "../actions";
import { Field, fieldClass, submitClass } from "../form-parts";

type Details = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  legalName: string | null;
  companyNumber: string | null;
  billingLine1: string | null;
  billingLine2: string | null;
  billingTown: string | null;
  billingPostcode: string | null;
  notes: string | null;
};

/**
 * Office-only editing of an agency's contact and billing details. The action repeats every rule, and nothing here
 * is reachable from the agency portal.
 */
export function EditDetailsForm({ organisation }: { organisation: Details }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(updateOrganisationDetailsAction, {});
  const saved = state.message?.startsWith("Saved.");
  /** What the person typed, if a submission was refused; otherwise what is on file. */
  const v = (name: keyof Details) => state.values?.[name] ?? organisation[name] ?? "";

  return (
    <form action={action} className="mt-3">
      <input type="hidden" name="organisationId" value={organisation.id} />
      {state.message && (
        <p
          role={saved ? "status" : "alert"}
          className="mb-4 rounded-xl border-2 border-navy-200 bg-navy-50 px-4 py-3 text-sm font-semibold text-navy-900"
        >
          {state.message}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field name="name" label="Agency name" required defaultValue={v("name")} error={state.errors?.name} />
        <Field name="email" label="Contact email" type="email" required defaultValue={v("email")} error={state.errors?.email} />
        <Field name="phone" label="Phone" defaultValue={v("phone")} error={state.errors?.phone} />
        <Field name="legalName" label="Legal entity" defaultValue={v("legalName")} error={state.errors?.legalName} />
        <Field name="companyNumber" label="Company number" defaultValue={v("companyNumber")} error={state.errors?.companyNumber} />
        <Field name="billingLine1" label="Billing address line 1" defaultValue={v("billingLine1")} />
        <Field name="billingLine2" label="Billing address line 2" defaultValue={v("billingLine2")} />
        <Field name="billingTown" label="Town" defaultValue={v("billingTown")} />
        <Field name="billingPostcode" label="Postcode" defaultValue={v("billingPostcode")} />
      </div>
      <div className="mt-4">
        <label htmlFor="notes" className="block text-sm font-bold text-navy-900">
          Internal notes
        </label>
        <textarea id="notes" name="notes" rows={3} defaultValue={v("notes")} className={fieldClass} />
        <p className="mt-1 text-xs text-navy-600">Never shown to the agency.</p>
      </div>
      <button type="submit" disabled={pending} className={submitClass}>
        {pending ? "Saving…" : "Save details"}
      </button>
    </form>
  );
}
