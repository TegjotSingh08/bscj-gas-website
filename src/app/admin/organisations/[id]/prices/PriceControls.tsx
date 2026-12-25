"use client";

import { useActionState, type ReactNode } from "react";

import { activateAction, deleteDraftAction, setCommitmentAction, setLastDayAction, stopNowAction, type PricesState } from "./actions";

type Ids = { organisationId: string; agreementId: string };
type Action = (previous: PricesState, form: FormData) => Promise<PricesState>;

function Reply({ state }: { state: PricesState }) {
  return (
    <>
      {state.message && <p role="status" className="mt-2 text-sm font-semibold">{state.message}</p>}
      {state.error && <p role="alert" className="mt-2 text-sm font-semibold text-flame-700">{state.error}</p>}
    </>
  );
}

function ConfirmForm({ ids, action: run, version, confirm, button, primary }: { ids: Ids; action: Action; version?: string; confirm?: ReactNode; button: string; primary?: boolean }) {
  const [state, action, pending] = useActionState<PricesState, FormData>(run, {});
  return (
    <form action={action}>
      <input type="hidden" name="organisationId" value={ids.organisationId} />
      <input type="hidden" name="agreementId" value={ids.agreementId} />
      {version && <input type="hidden" name="version" value={version} />}
      {confirm && (
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" name="checked" value="yes" required className="shrink-0" />
          <span>{confirm}</span>
        </label>
      )}
      <button type="submit" disabled={pending} className="ops-button mt-2" data-variant={primary ? "primary" : undefined}>{pending ? "Working…" : button}</button>
      <Reply state={state} />
    </form>
  );
}

export function Activate({ version, ...ids }: Ids & { version: string }) {
  return <ConfirmForm ids={ids} action={activateAction} version={version} confirm="I have checked these prices with the agency's agreement." button="Make these prices active" primary />;
}

export function DeleteDraft(ids: Ids) {
  return <ConfirmForm ids={ids} action={deleteDraftAction} confirm={undefined} button="Delete this draft" />;
}

export function StopNow({ started, ...ids }: Ids & { started: boolean }) {
  return (
    <ConfirmForm
      ids={ids}
      action={stopNowAction}
      confirm={started ? "Stop these prices now. New jobs from this moment pay the list price unless another agreement applies." : "Cancel this agreement before it starts."}
      button={started ? "Stop now" : "Cancel agreement"}
    />
  );
}

export function LastDay({ min, max, ...ids }: Ids & { min: string; max?: string }) {
  const [state, action, pending] = useActionState<PricesState, FormData>(setLastDayAction, {});
  return (
    <form action={action}>
      <input type="hidden" name="organisationId" value={ids.organisationId} />
      <input type="hidden" name="agreementId" value={ids.agreementId} />
      <label htmlFor="lastDay" className="block text-sm font-bold">Last day these prices apply</label>
      <div className="mt-1 flex flex-wrap gap-2">
        <input id="lastDay" name="lastDay" type="date" min={min} max={max} required className="min-h-11 min-w-0 rounded-xl border px-3 text-base" />
        <button type="submit" disabled={pending} className="ops-button">{pending ? "Saving…" : "Set last day"}</button>
      </div>
      <Reply state={state} />
    </form>
  );
}

export function Commitment({ organisationId, months }: { organisationId: string; months: { value: string; label: string }[] }) {
  const [state, action, pending] = useActionState<PricesState, FormData>(setCommitmentAction, {});
  const error = state.errors?.jobs;
  return (
    <form action={action} noValidate className="mt-3">
      <input type="hidden" name="organisationId" value={organisationId} />
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="month" className="block text-sm font-bold">Month</label>
          <select id="month" name="month" className="mt-1 min-h-11 rounded-xl border px-3 text-base">
            {months.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="jobs" className="block text-sm font-bold">Jobs committed</label>
          <input id="jobs" name="jobs" type="text" inputMode="numeric" autoComplete="off" aria-invalid={error ? true : undefined} aria-describedby={error ? "jobs-error" : undefined} className="mt-1 min-h-11 w-32 rounded-xl border px-3 text-base" />
        </div>
        <button type="submit" disabled={pending} className="ops-button">{pending ? "Saving…" : "Save commitment"}</button>
      </div>
      {error && <p id="jobs-error" className="mt-1 text-sm font-semibold text-flame-700">{error}</p>}
      <Reply state={state} />
    </form>
  );
}
