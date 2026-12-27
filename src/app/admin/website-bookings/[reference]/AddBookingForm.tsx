"use client";

import Link from "next/link";
import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import type { RawAnswers } from "@/lib/ops/website-booking-answers";
import { addWebsiteBookingAction, type AddState } from "../actions";

const INPUT = "mt-1 min-h-11 w-full min-w-0 rounded-xl border px-3 text-base";

/**
 * Check, then confirm. The answers stay on the page between the two, and the
 * server checks everything both times.
 *
 * The form is sent from `onSubmit` so that React does not clear what was typed
 * when the server answers with a correction. `action` is still set: without
 * it, a press before the page has loaded would put the address in the URL.
 */
export function AddBookingForm({
  reference,
  version,
  initial,
  past,
  latest,
  finished,
  usualEngineerKey,
  engineers,
  notRecorded,
}: {
  reference: string;
  version: string;
  initial: Pick<RawAnswers, "houseOrName" | "street" | "town" | "postcode">;
  /** The appointment time has passed. It changes what is asked, never what is chosen. */
  past: boolean;
  latest: string;
  /** Starting points only, shown once somebody says the visit went ahead. Both can be changed. */
  finished: string;
  usualEngineerKey: string | null;
  engineers: { id: string; name: string }[];
  notRecorded: string;
}) {
  const [state, dispatch, pending] = useActionState<AddState, FormData>(addWebsiteBookingAction, {});
  const [visit, setVisit] = useState("");
  const [changing, setChanging] = useState<AddState | null>(null);
  const { result } = state;
  const ready = result?.status === "ready" && changing !== state ? result.reviewed : null;
  const errors = result?.status === "invalid" ? result.errors : {};

  const confirmation = useRef<HTMLHeadingElement>(null);
  const problem = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ready) confirmation.current?.focus();
    else if (result?.status === "invalid" || result?.status === "refused") problem.current?.focus();
  }, [ready, result]);

  const send = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    startTransition(() => dispatch(form));
  };
  const fixed = (
    <>
      <input type="hidden" name="reference" value={reference} />
      <input type="hidden" name="version" value={version} />
    </>
  );
  const when = (value: Date) => new Date(value).toLocaleString("en-GB", { timeZone: "Europe/London", dateStyle: "full", timeStyle: "short" });

  return (
    <>
      {(result?.status === "refused" || result?.status === "invalid") && (
        <div ref={problem} tabIndex={-1} role="alert" className="ops-inset mb-4 px-4 py-3 text-sm leading-relaxed">
          {result.status === "invalid" ? (
            <p className="font-semibold">Nothing has been added. Check the answers marked below.</p>
          ) : (
            <>
              <p className="font-semibold">Not added. {result.reason}</p>
              <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
                {result.jobId && <Link href={`/admin/jobs/${result.jobId}`} className="ops-link inline-flex min-h-11 items-center">Open the job</Link>}
                <a href={`/admin/website-bookings/${encodeURIComponent(reference)}`} className="ops-link inline-flex min-h-11 items-center">Load this page again</a>
              </p>
            </>
          )}
        </div>
      )}

      {ready && state.answers && (
        <form action={dispatch} onSubmit={send}>
          {fixed}
          <input type="hidden" name="step" value="add" />
          {Object.entries(state.answers).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
          <h3 ref={confirmation} tabIndex={-1} className="text-base font-extrabold">Add this one booking?</h3>
          <dl className="mt-3 grid gap-3 text-sm">
            <div><dt className="ops-muted text-xs font-semibold">Property</dt><dd className="[overflow-wrap:anywhere]">{ready.address}</dd></div>
            <div><dt className="ops-muted text-xs font-semibold">Visit</dt><dd>{ready.finishedAt ? `It went ahead and finished ${when(ready.finishedAt)}` : "Not happened yet"}</dd></div>
            {ready.finishedAt && <div><dt className="ops-muted text-xs font-semibold">Who attended</dt><dd>{ready.engineerName ?? "Not recorded here"}</dd></div>}
          </dl>
          {ready.notes.map((note) => <p key={note} className="ops-inset mt-3 px-4 py-3 text-sm font-semibold leading-relaxed">{note}</p>)}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="submit" disabled={pending} className="ops-button" data-variant="primary">{pending ? "Adding…" : "Yes, add this booking"}</button>
            <button type="button" disabled={pending} onClick={() => setChanging(state)} className="ops-button">Change the answers</button>
          </div>
        </form>
      )}

      <form action={dispatch} onSubmit={send} hidden={ready !== null} noValidate>
        {fixed}
        <input type="hidden" name="step" value="check" />
        <fieldset>
          <legend className="text-base font-extrabold">Is the address split correctly?</legend>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <Text name="houseOrName" label="House number or name" initial={initial.houseOrName} error={errors.houseOrName} maxLength={60} />
            <Text name="street" label="Street" initial={initial.street} error={errors.street} maxLength={120} />
            <Text name="town" label="Town (if known)" initial={initial.town} error={errors.town} maxLength={60} />
            <Text name="postcode" label="Postcode" initial={initial.postcode} error={errors.postcode} maxLength={10} />
          </div>
        </fieldset>

        <fieldset className="mt-6" aria-describedby={errors.visit ? "visit-error" : undefined}>
          <legend className="text-base font-extrabold">Has the visit happened?</legend>
          <div className="mt-2 grid gap-1">
            {[["not_yet", "Not happened yet"], ["completed", "It went ahead"]].map(([value, label]) => (
              <label key={value} className="flex min-h-11 items-center gap-3 text-sm font-semibold">
                <input type="radio" name="visit" value={value} checked={visit === value} onChange={() => setVisit(value!)} /> {label}
              </label>
            ))}
          </div>
          <Problem id="visit-error">{errors.visit}</Problem>
        </fieldset>

        {visit === "not_yet" && past && (
          <div className="ops-inset mt-3 px-4 py-3">
            <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
              <input type="checkbox" name="stillToHappen" value="yes" aria-describedby={errors.stillToHappen ? "still-error" : undefined} aria-invalid={Boolean(errors.stillToHappen)} />
              The appointment time has passed, and I confirm this visit has not happened
            </label>
            <Problem id="still-error">{errors.stillToHappen}</Problem>
          </div>
        )}

        {visit === "completed" && (
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="finishedAt" className="block text-sm font-semibold">When it finished (UK time)</label>
              <input id="finishedAt" name="finishedAt" type="datetime-local" max={latest} defaultValue={finished} className={INPUT} aria-invalid={Boolean(errors.finishedAt)} aria-describedby={errors.finishedAt ? "finishedAt-hint finishedAt-error" : "finishedAt-hint"} />
              <p id="finishedAt-hint" className="ops-muted mt-1 text-xs leading-relaxed">Filled in from the appointment. Change it if the visit finished at another time.</p>
              <Problem id="finishedAt-error">{errors.finishedAt}</Problem>
            </div>
            <div>
              <label htmlFor="engineerId" className="block text-sm font-semibold">Who attended</label>
              <select id="engineerId" name="engineerId" defaultValue={usualEngineerKey ?? ""} className={INPUT} aria-invalid={Boolean(errors.engineerId)} aria-describedby={errors.engineerId ? "engineerId-hint engineerId-error" : "engineerId-hint"}>
                <option value="" disabled>Choose</option>
                {engineers.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                <option value={notRecorded}>Not recorded here</option>
              </select>
              <p id="engineerId-hint" className="ops-muted mt-1 text-xs leading-relaxed">An engineer cannot be put on a finished job later.</p>
              <Problem id="engineerId-error">{errors.engineerId}</Problem>
            </div>
          </div>
        )}

        <button type="submit" disabled={pending} className="ops-button mt-6" data-variant="primary">{pending ? "Checking…" : "Check before adding"}</button>
        <p className="ops-muted mt-2 text-xs">Nothing is saved until you confirm on the next step.</p>
      </form>
    </>
  );
}

function Text({ name, label, initial, error, maxLength }: { name: string; label: string; initial: string; error?: string; maxLength: number }) {
  return (
    <div className="min-w-0">
      <label htmlFor={name} className="block text-sm font-semibold">{label}</label>
      <input id={name} name={name} type="text" defaultValue={initial} maxLength={maxLength} autoComplete="off" className={INPUT} aria-invalid={Boolean(error)} aria-describedby={error ? `${name}-error` : undefined} />
      <Problem id={`${name}-error`}>{error}</Problem>
    </div>
  );
}

function Problem({ id, children }: { id: string; children: ReactNode }) {
  return children ? <p id={id} className="mt-1 text-sm font-semibold text-flame-700">{children}</p> : null;
}
