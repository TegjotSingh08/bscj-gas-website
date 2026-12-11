"use client";

import { useActionState, useState } from "react";

import type { BillingAutomation, CategorySettings } from "@/lib/billing/settings";
import {
  invoiceOlderJobsAction,
  placeHoldAction,
  releaseHoldAction,
  resolveAttentionAction,
  retryJobBillingAction,
  saveBillingAutomationAction,
  type BillingState,
} from "./actions";

const field =
  "mt-1 w-full rounded-xl border-2 border-navy-200 bg-white px-3 py-2 text-sm font-semibold text-navy-900 focus:border-flame-500";
const label = "block text-xs font-bold uppercase tracking-wide text-navy-600";

function Result({ state }: { state: BillingState }) {
  return (
    <>
      {state.message && (
        <p role="status" className="mt-2 text-sm font-bold text-navy-900">
          {state.message}
        </p>
      )}
      {state.error && (
        <p role="alert" className="mt-2 text-sm font-bold text-flame-700">
          {state.error}
        </p>
      )}
    </>
  );
}

function CategoryFields({
  category,
  title,
  settings,
}: {
  category: "direct" | "agency";
  title: string;
  settings: CategorySettings;
}) {
  return (
    <fieldset className="rounded-2xl border-2 border-navy-200 bg-white p-4">
      <legend className="px-1 text-sm font-extrabold text-navy-900">{title}</legend>
      <label className="flex items-start gap-3 text-sm font-bold text-navy-900">
        <input
          type="checkbox"
          name={`${category}.enabled`}
          defaultChecked={settings.enabled}
          className="mt-0.5 h-5 w-5 flex-none"
        />
        <span>
          Invoice automatically when a job is marked complete
          {settings.enabled && settings.enabledSince && (
            <span className="block text-xs font-normal text-navy-600">
              On since {new Date(settings.enabledSince).toLocaleString("en-GB", { timeZone: "Europe/London" })}. Only jobs completed after
              that are invoiced automatically.
            </span>
          )}
        </span>
      </label>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <label className={label} htmlFor={`${category}-terms`}>Payment terms (as printed)</label>
          <input id={`${category}-terms`} name={`${category}.paymentTerms`} defaultValue={settings.terms.paymentTerms ?? ""} className={field} />
        </div>
        <div>
          <label className={label} htmlFor={`${category}-days`}>Days from issue to due</label>
          <input id={`${category}-days`} name={`${category}.paymentDueDays`} inputMode="numeric" defaultValue={settings.terms.paymentDueDays ?? ""} className={field} />
        </div>
        <div className="sm:col-span-2">
          <label className={label} htmlFor={`${category}-instr`}>How to pay (as printed)</label>
          <textarea id={`${category}-instr`} name={`${category}.paymentInstructions`} rows={2} defaultValue={settings.terms.paymentInstructions ?? ""} className={field} />
        </div>
        <div className="sm:col-span-2">
          <label className={label} htmlFor={`${category}-rem`}>Reminders: days relative to the due date</label>
          <input
            id={`${category}-rem`}
            name={`${category}.reminders`}
            defaultValue={settings.reminderOffsetsDays.join(", ")}
            placeholder="empty = no reminders"
            className={field}
          />
          <p className="mt-1 text-xs text-navy-600">
            For example <code>7, 21</code> is a week and three weeks after the due date; a negative number is
            before it. Empty sends none. Only invoices issued after you set reminders are chased.
          </p>
        </div>
      </div>
      <p className="mt-2 text-xs text-navy-600">
        Left empty, these fall back to the business-wide terms on the Business details page, and to
        <strong> nothing</strong> if those are empty too — which stops issuing, as for a person.
      </p>
    </fieldset>
  );
}

export function AutomationForm({ automation }: { automation: BillingAutomation }) {
  const [state, action, pending] = useActionState<BillingState, FormData>(saveBillingAutomationAction, {});
  return (
    <form action={action} className="mt-3 grid gap-4">
      <CategoryFields category="direct" title="Direct bookings (customers who booked on the website)" settings={automation.direct} />
      <CategoryFields category="agency" title="Agency jobs (booked through a letting agent)" settings={automation.agency} />
      <label className="flex items-start gap-3 text-sm font-bold text-navy-900">
        <input type="checkbox" name="directUsePropertyAddress" defaultChecked={automation.directUsePropertyAddress} className="mt-0.5 h-5 w-5 flex-none" />
        <span>
          For direct bookings with no billing address, use the address they booked at.
          <span className="block text-xs font-normal text-navy-600">
            Off by default: a property address is otherwise never used as a billing address.
          </span>
        </span>
      </label>
      <div>
        <button type="submit" disabled={pending} className="rounded-xl bg-navy-900 px-5 py-3 text-sm font-extrabold text-white hover:bg-navy-800 disabled:opacity-60">
          {pending ? "Saving…" : "Save billing settings"}
        </button>
        <Result state={state} />
      </div>
    </form>
  );
}

export function RetryButton({ jobId }: { jobId: string }) {
  const [state, action, pending] = useActionState<BillingState, FormData>(retryJobBillingAction, {});
  return (
    <form action={action} className="inline">
      <input type="hidden" name="jobId" value={jobId} />
      <button type="submit" disabled={pending} className="rounded-lg border-2 border-navy-300 px-3 py-1 text-xs font-bold text-navy-900 hover:border-flame-500">
        {pending ? "Trying…" : "Try again now"}
      </button>
      <Result state={state} />
    </form>
  );
}

export function ResolveButton({ id }: { id: string }) {
  const [state, action, pending] = useActionState<BillingState, FormData>(resolveAttentionAction, {});
  return (
    <form action={action} className="inline">
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending} className="rounded-lg border-2 border-navy-300 px-3 py-1 text-xs font-bold text-navy-900 hover:border-flame-500">
        Mark as dealt with
      </button>
      <Result state={state} />
    </form>
  );
}

export function OlderJobsForm({
  jobs,
}: {
  jobs: { id: string; reference: string; completedOn: string; category: string; price: string; payer: string }[];
}) {
  const [state, action, pending] = useActionState<BillingState, FormData>(invoiceOlderJobsAction, {});
  const [confirm, setConfirm] = useState("");
  if (jobs.length === 0) {
    return <p className="mt-2 text-sm text-navy-700">No earlier completed jobs are waiting for an invoice.</p>;
  }
  return (
    <form action={action} className="mt-3">
      <ul className="grid gap-2">
        {jobs.map((job) => (
          <li key={job.id}>
            <label className="flex items-start gap-3 rounded-xl border-2 border-navy-200 bg-white px-3 py-2 text-sm">
              <input type="checkbox" name="jobId" value={job.id} className="mt-0.5 h-5 w-5 flex-none" />
              <span>
                <strong className="text-navy-900">{job.reference}</strong> · {job.price} · {job.payer} ·
                completed {job.completedOn} · {job.category}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <label className="mt-3 block text-sm font-bold text-navy-900">
        Type INVOICE to confirm
        <input name="confirm" autoComplete="off" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={field} />
      </label>
      <button type="submit" disabled={pending} className="mt-3 rounded-xl bg-navy-900 px-5 py-3 text-sm font-extrabold text-white hover:bg-navy-800 disabled:opacity-60">
        {pending ? "Invoicing…" : "Invoice the selected jobs"}
      </button>
      <Result state={state} />
    </form>
  );
}

export function PlaceHoldForm({ organisations }: { organisations: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState<BillingState, FormData>(placeHoldAction, {});
  const [reason, setReason] = useState("");
  return (
    <form action={action} className="mt-3 grid gap-3 sm:grid-cols-3">
      <input type="hidden" name="subjectType" value="organisation" />
      <div>
        <label className={label} htmlFor="hold-org">Hold an agency</label>
        <select id="hold-org" name="subjectId" className={field} defaultValue="">
          <option value="" disabled>Choose…</option>
          {organisations.map((o) => (
            <option key={o.id} value={o.id}>{o.name}</option>
          ))}
        </select>
      </div>
      <div className="sm:col-span-2">
        <label className={label} htmlFor="hold-reason">Why</label>
        <input id="hold-reason" name="reason" value={reason} onChange={(e) => setReason(e.target.value)} className={field} />
      </div>
      <div className="sm:col-span-3">
        <button type="submit" disabled={pending} className="rounded-xl border-2 border-navy-300 px-4 py-2 text-sm font-bold text-navy-900 hover:border-flame-500">
          Place hold
        </button>
        <Result state={state} />
      </div>
    </form>
  );
}

export function ReleaseHoldButton(props: { subjectType: string; subjectId: string; source: string }) {
  const [state, action, pending] = useActionState<BillingState, FormData>(releaseHoldAction, {});
  return (
    <form action={action} className="inline">
      <input type="hidden" name="subjectType" value={props.subjectType} />
      <input type="hidden" name="subjectId" value={props.subjectId} />
      <input type="hidden" name="source" value={props.source} />
      <button type="submit" disabled={pending} className="rounded-lg border-2 border-navy-300 px-3 py-1 text-xs font-bold text-navy-900 hover:border-flame-500">
        Release
      </button>
      <Result state={state} />
    </form>
  );
}
