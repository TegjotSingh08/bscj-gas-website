"use client";

import { useActionState, useState } from "react";

import {
  declareOccupancyAction,
  replaceTenancyAction,
  setComplianceAction,
  setTenantChannelAction,
  updatePropertyAction,
  updateTenantContactAction,
  type ActionState,
} from "../actions";
import { Field, Notice, fieldClass, primaryClass, secondaryClass } from "../form-parts";

/**
 * The editable parts of a property.
 *
 * Each form carries the property id in a hidden field. That id is untrusted —
 * the server uses it in a `WHERE` alongside the session's organisation, so one
 * belonging to another agency matches nothing and comes back as "Not found".
 */

export function EditPropertyForm({
  propertyId,
  property,
}: {
  propertyId: string;
  property: {
    houseOrName: string;
    street: string;
    town: string | null;
    postcode: string;
    accessNotes: string | null;
  };
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(
    updatePropertyAction,
    {},
  );
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={secondaryClass}>
        Edit address
      </button>
    );
  }

  return (
    <form action={action} className="mt-2">
      <input type="hidden" name="propertyId" value={propertyId} />
      {state.message && (
        <Notice tone={state.message === "Saved." ? "info" : "error"}>
          {state.message}
        </Notice>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          name="houseOrName"
          label="House number or name"
          required
          defaultValue={property.houseOrName}
          error={state.errors?.houseOrName}
        />
        <Field
          name="street"
          label="Street"
          required
          defaultValue={property.street}
          error={state.errors?.street}
        />
        <Field name="town" label="Town" defaultValue={property.town ?? ""} />
        <Field
          name="postcode"
          label="Postcode"
          required
          defaultValue={property.postcode}
          error={state.errors?.postcode}
        />
      </div>

      <div className="mt-4">
        <label htmlFor="accessNotes" className="block text-sm font-bold text-navy-900">
          Access notes
        </label>
        <textarea
          id="accessNotes"
          name="accessNotes"
          rows={2}
          defaultValue={property.accessNotes ?? ""}
          className={fieldClass}
        />
        <p className="mt-1 text-xs text-navy-700">
          <strong>Do not put a key-safe code or where keys are kept here.</strong> These notes appear in calendar entries and
          emails. When you book work, choose &ldquo;Key safe&rdquo; instead: it is stored encrypted and never emailed.
        </p>
      </div>

      <div className="mt-4 flex gap-3">
        <button type="submit" disabled={pending} className={primaryClass}>
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={secondaryClass}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/**
 * Correcting the current tenant's details — the same person, so the existing
 * values are filled in and the tenancy keeps its identity.
 *
 * Worded against "Change tenant" on purpose: this one is for a wrong email or a
 * new mobile; it does not close anything and does not move any work.
 */
export function TenantContactForm({
  propertyId,
  tenant,
}: {
  propertyId: string;
  tenant: {
    id: string;
    name: string | null;
    email: string | null;
    phone: string | null;
    startedOn: string | null;
    notes: string | null;
    /** What this form was drawn from; the write only lands if it is unchanged. */
    updatedAt: string;
  };
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(
    updateTenantContactAction,
    {},
  );
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={secondaryClass}>
        Correct this tenant&rsquo;s details
      </button>
    );
  }

  return (
    <form action={action} className="mt-2">
      <input type="hidden" name="propertyId" value={propertyId} />
      <input type="hidden" name="tenancyId" value={tenant.id} />
      <input type="hidden" name="expectedUpdatedAt" value={tenant.updatedAt} />
      {state.message && (
        <Notice tone={state.message.startsWith("Saved") || state.message === "Nothing was different." ? "info" : "error"}>
          {state.message}
        </Notice>
      )}

      <p className="mb-4 rounded-xl bg-navy-50 px-4 py-3 text-sm text-navy-700">
        For the <strong>same person</strong> — a wrong email, a new mobile. Work
        already booked for them, and messages still waiting for them, use the
        corrected details. If somebody <strong>different</strong> has moved in,
        use &ldquo;Change tenant&rdquo; instead.
      </p>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field name="tenantName" label="Name" defaultValue={tenant.name ?? ""} error={state.errors?.tenantName} />
        <Field
          name="tenantPhone"
          label="Mobile"
          hint="A mobile, so we can send a scheduling link."
          defaultValue={tenant.phone ?? ""}
          error={state.errors?.tenantPhone}
        />
        <Field
          name="tenantEmail"
          label="Email"
          type="email"
          defaultValue={tenant.email ?? ""}
          error={state.errors?.tenantEmail}
        />
        <Field
          name="tenancyStartedOn"
          label="Tenancy started"
          type="date"
          defaultValue={tenant.startedOn ?? ""}
          error={state.errors?.tenancyStartedOn}
        />
      </div>

      <div className="mt-4 flex gap-3">
        <button type="submit" disabled={pending} className={primaryClass}>
          {pending ? "Saving…" : "Save corrections"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={secondaryClass}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/**
 * Replacing the tenancy.
 *
 * Deliberately worded as a replacement rather than an edit, because that is
 * what it does: the current tenancy is closed and a new one starts. The
 * previous record is kept, so "who did we contact last year" stays answerable.
 */
export function TenancyForm({
  propertyId,
  hasCurrent,
}: {
  propertyId: string;
  hasCurrent: boolean;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(
    replaceTenancyAction,
    {},
  );
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={secondaryClass}>
        {hasCurrent ? "Change tenant (someone new has moved in)" : "Add tenant"}
      </button>
    );
  }

  return (
    <form action={action} className="mt-2">
      <input type="hidden" name="propertyId" value={propertyId} />
      {state.message && <Notice>{state.message}</Notice>}

      {hasCurrent && (
        <p className="mb-4 rounded-xl bg-navy-50 px-4 py-3 text-sm text-navy-700">
          Use this when a <strong>different person</strong> has moved in. The
          current tenancy is closed and kept in the history. Leave every field
          blank to record that the property is now empty. <strong>Work already
          booked stays with the previous tenant</strong> — they are not
          contacted about it from now on, and nothing is passed to the new
          tenant until you open each job and choose &ldquo;Use the current
          tenant for this job&rdquo;. To correct the same person&rsquo;s details,
          cancel and use &ldquo;Correct this tenant&rsquo;s details&rdquo;.
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field name="tenantName" label="Name" error={state.errors?.tenantName} />
        <Field
          name="tenantPhone"
          label="Mobile"
          hint="A mobile, so we can send a scheduling link."
          error={state.errors?.tenantPhone}
        />
        <Field
          name="tenantEmail"
          label="Email"
          type="email"
          error={state.errors?.tenantEmail}
        />
        <Field
          name="tenancyStartedOn"
          label="Tenancy started"
          type="date"
          error={state.errors?.tenancyStartedOn}
        />
      </div>

      <div className="mt-4 flex gap-3">
        <button type="submit" disabled={pending} className={primaryClass}>
          {pending ? "Saving…" : hasCurrent ? "Replace tenancy" : "Add tenant"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={secondaryClass}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function ComplianceForm({
  propertyId,
  dueDate,
}: {
  propertyId: string;
  dueDate: string | null;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(
    setComplianceAction,
    {},
  );
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={secondaryClass}>
        {dueDate ? "Update certificate date" : "Record certificate date"}
      </button>
    );
  }

  return (
    <form action={action} className="mt-2">
      <input type="hidden" name="propertyId" value={propertyId} />
      {state.message && <Notice>{state.message}</Notice>}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          name="certificateExpiry"
          label="Expires"
          type="date"
          required
          defaultValue={dueDate ?? ""}
          error={state.errors?.certificateExpiry}
        />
        <Field
          name="lastInspection"
          label="Last inspected"
          type="date"
          hint="Only if you have it."
          error={state.errors?.lastInspection}
        />
      </div>

      <div className="mt-4 flex gap-3">
        <button type="submit" disabled={pending} className={primaryClass}>
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={secondaryClass}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function OccupancyForm({
  propertyId,
  occupancy,
  hasTenant,
}: {
  propertyId: string;
  occupancy: "occupied" | "vacant" | "unconfirmed";
  hasTenant: boolean;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(declareOccupancyAction, {});
  const [choice, setChoice] = useState(occupancy);
  const [movedOut, setMovedOut] = useState(false);

  return (
    <form action={action} className="mt-3">
      <input type="hidden" name="propertyId" value={propertyId} />
      {/* Submitted from state: a refused submit resets a form's own inputs. */}
      <input type="hidden" name="occupancy" value={choice} />
      <input type="hidden" name="tenantMovedOut" value={choice === "vacant" && movedOut ? "yes" : ""} />
      {state.message && <Notice>{state.message}</Notice>}
      <fieldset>
        <legend className="sr-only">Occupancy</legend>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {(
            [
              ["occupied", "Occupied"],
              ["vacant", "Vacant"],
              ["unconfirmed", "Not confirmed"],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-navy-900">
              <input type="radio" form="occupancy-ui-only" name="occupancy-ui" value={value} checked={choice === value} onChange={() => setChoice(value)} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      {choice === "vacant" && hasTenant && (
        <label className="mt-3 flex min-h-11 cursor-pointer items-start gap-3 rounded-xl bg-navy-50 p-4 text-sm text-navy-900">
          <input type="checkbox" form="occupancy-ui-only" checked={movedOut} onChange={(e) => setMovedOut(e.target.checked)} className="mt-1" />
          <span>
            <strong>The tenant on file has moved out.</strong> Their tenancy is ended (kept in the history). Work already
            booked stays with them and is flagged; no appointment is changed.
          </span>
        </label>
      )}
      {state.errors?.occupancy && (
        <p role="alert" className="mt-2 text-xs font-semibold text-flame-700">
          {state.errors.occupancy}
        </p>
      )}
      <button type="submit" disabled={pending || choice === occupancy && !(choice === "vacant" && hasTenant)} className={`${secondaryClass} mt-3`}>
        {pending ? "Saving…" : "Save occupancy"}
      </button>
    </form>
  );
}


/**
 * How the tenant hears from us about scheduling.
 *
 * One choice, never "both": email (the default), text message, or "we contact them ourselves". Texts need the tenant's
 * agreement, confirmed here, and a UK mobile. Whether texts are actually switched on is BSCJ's decision; until they are,
 * a text choice makes messages wait with the reason shown to the office rather than going by email instead.
 */
export function TenantChannelForm({
  propertyId,
  tenant,
}: {
  propertyId: string;
  tenant: { id: string; channel: string; hasPermission: boolean };
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(setTenantChannelAction, {});
  const [channel, setChannel] = useState(tenant.channel);
  return (
    <form action={action} className="mt-4 border-t border-navy-100 pt-4">
      <input type="hidden" name="propertyId" value={propertyId} />
      <input type="hidden" name="tenancyId" value={tenant.id} />
      <fieldset>
        <legend className="text-sm font-bold text-navy-900">How should we contact this tenant about scheduling?</legend>
        {[
          ["email", "Email (default)"],
          ["sms", "Text message to their mobile"],
          ["office", "We contact them ourselves — send nothing automatically"],
        ].map(([value, label]) => (
          <label key={value} className="mt-2 flex min-h-11 items-center gap-3 text-sm text-navy-900">
            <input type="radio" name="channel" value={value} checked={channel === value} onChange={() => setChannel(value)} />
            {label}
          </label>
        ))}
      </fieldset>
      {channel === "sms" && (
        <label className="mt-2 flex items-start gap-3 text-sm text-navy-900">
          <input type="checkbox" name="smsPermission" value="yes" defaultChecked={tenant.hasPermission} className="mt-1" />
          <span>This tenant has agreed to receive text messages from BSCJ about this appointment. Replies to the text are not read.</span>
        </label>
      )}
      {state.message && <Notice tone={state.message === "Saved." ? "info" : "error"}>{state.message}</Notice>}
      <button type="submit" disabled={pending} className={`${secondaryClass} mt-3`}>
        {pending ? "Saving…" : "Save contact choice"}
      </button>
    </form>
  );
}
