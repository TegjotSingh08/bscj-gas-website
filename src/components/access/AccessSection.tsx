"use client";

import { useState } from "react";

import type { AccessInitial } from "@/lib/access/form";
import type { AccessMethod, Occupancy } from "@/lib/access/model";

/**
 * "How will we get in?" — shown only with the questions the answer needs.
 *
 * Three questions are kept apart on purpose:
 *  1. *How do we get in?* (the method) — decides which fields appear.
 *  2. *Is anyone living there?* (occupancy) — a statement the agency makes. A
 *     missing tenant on file is **not** an answer, and nothing is pre-selected
 *     from it.
 *  3. *Has the occupier agreed to us entering without them?* — asked only when
 *     the property is not declared vacant and the method does not involve
 *     speaking to a person.
 *
 * The server re-checks everything; this only decides what to show.
 */

const fieldClass =
  "mt-1 block w-full rounded-xl border-2 border-navy-200 px-4 py-3 text-base text-navy-900 focus:border-flame-500 focus:outline-none";

/**
 * What BSCJ will do with the contact details on file. The booking link goes by
 * email only, so it is not promised to a tenant who has no address.
 */
export function arrangeWithTenant(tenant: { name: string | null; email: string | null } | null): string {
  const who = tenant?.name?.trim() || "the tenant on file";
  return tenant?.email?.trim()
    ? `BSCJ emails ${who} a private link to choose a time. You do not need to arrange it.`
    : `BSCJ contacts ${who} directly to agree a time. There is no email address on file, so no booking link is sent.`;
}

export type AccessChoice = "tenant" | AccessMethod | "";

const OPTIONS: { value: AccessMethod; title: string; hint: string }[] = [
  { value: "arrange_with_person", title: "Arrange with a person", hint: "A named occupier, contact or key holder who will let us in." },
  { value: "collect_keys", title: "Collect keys", hint: "From you, a landlord or another holder. We return them afterwards." },
  { value: "key_safe", title: "Key safe at the property", hint: "We use a code. It is stored encrypted and shown only to BSCJ's office and the assigned engineer." },
  { value: "keys_held_by_bscj", title: "BSCJ already holds the keys", hint: "We already have a set for this property." },
];

function Err({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="mt-1 text-xs font-semibold text-flame-700">
      {message}
    </p>
  );
}

function Text({
  name,
  label,
  hint,
  error,
  type = "text",
  value,
  onChange,
  inputMode,
  autoComplete,
  area,
}: {
  name: string;
  label: string;
  hint?: string;
  error?: string;
  type?: string;
  value: string;
  onChange: (name: string, value: string) => void;
  inputMode?: "text" | "tel" | "numeric";
  autoComplete?: string;
  area?: boolean;
}) {
  /*
    Controlled, deliberately. After a refused submit React resets an uncontrolled
    form, which would wipe everything the person typed; a controlled value is
    restored from state instead.
  */
  return (
    <div className="mt-4">
      <label htmlFor={name} className="block text-sm font-bold text-navy-900">
        {label}
      </label>
      {area ? (
        <textarea id={name} name={name} rows={2} value={value} onChange={(e) => onChange(name, e.target.value)} className={fieldClass} aria-invalid={Boolean(error)} />
      ) : (
        <input
          id={name}
          name={name}
          type={type}
          value={value}
          onChange={(e) => onChange(name, e.target.value)}
          inputMode={inputMode}
          autoComplete={autoComplete ?? "off"}
          className={fieldClass}
          aria-invalid={Boolean(error)}
        />
      )}
      {hint && <p className="mt-1 text-xs text-navy-600">{hint}</p>}
      <Err message={error} />
    </div>
  );
}

export function AccessSection({
  choice,
  onChoice,
  tenant,
  declaredOccupancy,
  errors,
  initial,
  occupancyHref,
  step,
}: {
  choice: AccessChoice;
  onChoice: (choice: AccessChoice) => void;
  tenant: { name: string | null; phone: string | null; email: string | null } | null;
  declaredOccupancy: Occupancy;
  errors?: Record<string, string>;
  /** An existing arrangement being corrected: its non-secret answers come back pre-filled. */
  initial?: AccessInitial;
  /** Where the agency can declare occupancy. Offered, in a new tab, beside a refusal that needs it. */
  occupancyHref?: string;
  /** The portal booking form numbers its sections; the badge shows only when this is given. */
  step?: number;
}) {
  const hasTenant = Boolean(tenant?.phone || tenant?.email);
  const [occupancy, setOccupancy] = useState<Occupancy | "">(initial?.occupancy ?? (declaredOccupancy === "unconfirmed" ? "" : declaredOccupancy));
  const [confirmed, setConfirmed] = useState(initial?.occupierEntryConfirmed ?? false);
  const [values, setValues] = useState<Record<string, string>>({
    contactName: tenant?.name ?? "",
    contactPhone: tenant?.phone ?? "",
    ...(initial?.values ?? {}),
  });
  const keepHint = initial?.hasStoredSecret ? " Leave blank to keep what is saved." : "";
  const v = (name: string) => values[name] ?? "";
  const change = (name: string, value: string) => setValues((current) => ({ ...current, [name]: value }));
  const nonTenant = choice !== "tenant" && choice !== "";
  const needsEntryConfirmation =
    nonTenant && choice !== "arrange_with_person" && occupancy !== "vacant";

  return (
    <section className="rounded-2xl border-2 border-navy-200 bg-white p-5" aria-labelledby="access-heading">
      <h2 id="access-heading" className="flex items-center gap-3 text-lg font-extrabold tracking-tight text-navy-900">
        {step !== undefined && (
          <span aria-hidden className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy-900 text-sm font-extrabold text-white">
            {step}
          </span>
        )}
        How will we get in?
      </h2>

      <fieldset className="mt-3 space-y-2">
        <legend className="sr-only">How we get in</legend>
        {hasTenant && (
          <label className={choice === "tenant" ? "flex cursor-pointer items-start gap-3 rounded-xl border-2 border-flame-500 bg-flame-400/5 p-4" : "flex cursor-pointer items-start gap-3 rounded-xl border-2 border-navy-200 p-4"}>
            <input type="radio" form="access-ui-only" name="access-choice-ui" value="tenant" checked={choice === "tenant"} onChange={() => onChoice("tenant")} className="mt-1" />
            <span>
              <span className="block text-sm font-bold text-navy-900">Contact the tenant to arrange a time</span>
              <span className="block text-xs text-navy-600">{arrangeWithTenant(tenant)}</span>
            </span>
          </label>
        )}
        {OPTIONS.map((option) => (
          <label
            key={option.value}
            className={choice === option.value ? "flex cursor-pointer items-start gap-3 rounded-xl border-2 border-flame-500 bg-flame-400/5 p-4" : "flex cursor-pointer items-start gap-3 rounded-xl border-2 border-navy-200 p-4"}
          >
            <input type="radio" form="access-ui-only" name="access-choice-ui" value={option.value} checked={choice === option.value} onChange={() => onChoice(option.value)} className="mt-1" />
            <span>
              <span className="block text-sm font-bold text-navy-900">{option.title}</span>
              <span className="block text-xs text-navy-600">{option.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {/* What is submitted comes from state, not from the DOM: a refused submit resets the form's inputs. */}
      <input type="hidden" name="accessChoice" value={choice} />
      <input type="hidden" name="occupancy" value={nonTenant ? occupancy : ""} />
      <input type="hidden" name="occupierEntryConfirmed" value={nonTenant && confirmed ? "yes" : ""} />
      <Err message={errors?.accessChoice ?? errors?.method} />

      {nonTenant && (
        <div className="mt-5 border-t-2 border-navy-100 pt-4">
          <fieldset>
            <legend className="text-sm font-bold text-navy-900">Is anyone living at the property?</legend>
            <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
              {(
                [
                  ["occupied", "Occupied"],
                  ["vacant", "Vacant"],
                  ["unconfirmed", "Not sure"],
                ] as const
              ).map(([value, label]) => (
                <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-navy-900">
                  <input type="radio" form="access-ui-only" name="access-occupancy-ui" value={value} checked={occupancy === value} onChange={() => setOccupancy(value)} />
                  {label}
                </label>
              ))}
            </div>
            <p className="mt-1 text-xs text-navy-600">
              Having no tenant on file does not mean the property is vacant, so we ask.
              {hasTenant && " A tenant is on file here: if they have moved out, say so on the property page first."}
            </p>
          </fieldset>
          <Err message={errors?.occupancy} />
          {errors?.occupancy && occupancyHref && (
            <a
              href={occupancyHref}
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-flex min-h-11 items-center text-sm font-bold text-navy-900 underline"
            >
              Open the property page in a new tab (what you have entered here is kept)
            </a>
          )}

          {needsEntryConfirmation && (
            <div className="mt-4 rounded-xl bg-navy-50 p-4">
              <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm text-navy-900">
                <input type="checkbox" form="access-ui-only" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-1" />
                <span>
                  <strong>The occupier has agreed to, or been given notice of, our entering without them.</strong>
                  <span className="block text-xs text-navy-600">We never assume permission to enter an occupied or unconfirmed property.</span>
                </span>
              </label>
              <Err message={errors?.occupierEntryConfirmed} />
            </div>
          )}

          {choice === "arrange_with_person" && (
            <>
              <Text value={v("contactName")} onChange={change} name="contactName" label="Who should we arrange it with?" error={errors?.contactName} />
              <Text value={v("contactPhone")} onChange={change} name="contactPhone" label="Their phone number" type="tel" inputMode="tel" autoComplete="tel" error={errors?.contactPhone} />
            </>
          )}

          {choice === "collect_keys" && (
            <>
              <Text value={v("collectionAddress")} onChange={change} name="collectionAddress" label="Where are the keys collected from?" area error={errors?.collectionAddress} />
              <Text value={v("contactName")} onChange={change} name="contactName" label="Key holder's name" hint="Optional" error={errors?.contactName} />
              <Text value={v("contactPhone")} onChange={change} name="contactPhone" label="Key holder's phone number" type="tel" inputMode="tel" autoComplete="tel" error={errors?.contactPhone} />
              <Text value={v("keyReference")} onChange={change} name="keyReference" label="Key reference or tag" hint="Optional. Whatever identifies the set." error={errors?.keyReference} />
              <Text value={v("collectionHours")} onChange={change} name="collectionHours" label="Opening hours" hint="For example “Mon–Fri 9–5”. Give these, or a window below." error={errors?.collectionHours} />
              <div className="mt-4 rounded-xl bg-navy-50 p-4">
                <p className="text-sm font-bold text-navy-900">A time you would like for collection <span className="font-normal text-navy-600">— optional</span></p>
                <p className="mt-1 text-xs text-navy-600">This is a request. BSCJ confirms a collection time; it is not booked until we do, and it is separate from the inspection appointment.</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Text value={v("collectionFrom")} onChange={change} name="collectionFrom" label="From" type="datetime-local" error={errors?.collectionWindowStart} />
                  <Text value={v("collectionTo")} onChange={change} name="collectionTo" label="To" type="datetime-local" error={errors?.collectionWindowEnd} />
                </div>
              </div>
              <Text value={v("returnInstructions")} onChange={change} name="returnInstructions" label="Where should the keys be returned?" area error={errors?.returnInstructions} />
            </>
          )}

          {choice === "key_safe" && (
            <>
              <Text value={v("safeLocation")} onChange={change} name="safeLocation" label="Where is the key safe?" hint={`For example “grey box on the wall by the meter”.${keepHint}`} error={errors?.safeLocation} />
              <Text value={v("safeCode")} onChange={change} name="safeCode" label="Key safe code" autoComplete="off" error={errors?.safeCode} hint={`Stored encrypted. It is never put in an email, the calendar or a certificate.${keepHint}`} />
              <Text value={v("safeInstructions")} onChange={change} name="safeInstructions" label="Anything about getting in?" area hint="Optional. For example an alarm, a second door or a dog." error={errors?.safeInstructions} />
            </>
          )}

          {choice === "keys_held_by_bscj" && (
            <Text value={v("keyReference")} onChange={change} name="keyReference" label="Which keys?" hint="Optional. A reference or description if BSCJ holds more than one set." />
          )}

          <Text
            name="accessHours"
            value={v("accessHours")}
            onChange={change}
            label="When can we attend?"
            area
            hint={
              choice === "arrange_with_person"
                ? "Optional. Any times that do or do not suit."
                : "Optional. For example “any weekday 9–4”. BSCJ plans the visit within this and your date above; it does not book until we confirm."
            }
          />
          <Text value={v("accessNotes")} onChange={change} name="accessNotes" label="Anything else about access?" area hint="Optional." />
        </div>
      )}
    </section>
  );
}
