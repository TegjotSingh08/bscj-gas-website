"use client";

import { useActionState, useState } from "react";

import { ENGINEER_LABELS, MAX_FOUND, MAX_NOTES, type RemedialState } from "@/lib/jobs/remedial";
import type { WorkState } from "./actions";
import { recordRemedialAction } from "./remedial-actions";

/**
 * Further work found on the visit. The engineer says what was found and whether
 * it was dealt with; pricing it and asking about it are the office's.
 *
 * `itemId` is made by the server each time the page is rendered and becomes the
 * record's id, so two taps make one record. It changes once one is saved, which
 * is also what empties the form.
 */
export function FurtherWork({
  jobId,
  itemId,
  items,
  canRecord,
  mayDoOnVisit,
}: {
  jobId: string;
  itemId: string;
  items: { id: string; number: number; description: string; notes: string | null; state: RemedialState }[];
  canRecord: boolean;
  mayDoOnVisit: boolean;
}) {
  const [state, action, pending] = useActionState<WorkState, FormData>(recordRemedialAction, {});

  return (
    <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5" aria-labelledby="further-work">
      <h2 id="further-work" className="text-base font-extrabold text-navy-900">Further work found</h2>
      {items.length > 0 && (
        <ul className="mt-3 grid gap-3">
          {items.map((item) => (
            <li key={item.id} className="rounded-xl bg-navy-50 px-4 py-3 text-sm text-navy-900">
              <p className="font-bold [overflow-wrap:anywhere]">{item.number}. {item.description}</p>
              {item.notes && <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{item.notes}</p>}
              <p className="mt-1 font-semibold text-navy-700">{ENGINEER_LABELS[item.state]}</p>
            </li>
          ))}
        </ul>
      )}
      {canRecord && (
        <>
          <p className="mt-3 rounded-xl border-2 border-flame-500 px-4 py-3 text-sm font-semibold text-navy-900">
            This only records work for the office. It does not replace any warning notice or gas safety procedure you must follow.
          </p>
          <RecordForm key={itemId} jobId={jobId} itemId={itemId} mayDoOnVisit={mayDoOnVisit} action={action} pending={pending} />
        </>
      )}
      {state.message && <p role="status" className="mt-3 text-sm font-bold text-navy-900">{state.message}</p>}
      {state.error && <p role="alert" className="mt-3 text-sm font-bold text-flame-700">{state.error}</p>}
    </section>
  );
}

function RecordForm({ jobId, itemId, mayDoOnVisit, action, pending }: { jobId: string; itemId: string; mayDoOnVisit: boolean; action: (form: FormData) => void; pending: boolean }) {
  // Held here so a refused save does not lose what was typed.
  const [description, setDescription] = useState("");
  const [notes, setNotes] = useState("");
  const [outcome, setOutcome] = useState(mayDoOnVisit ? "" : "further_work");
  const field = "mt-1 w-full rounded-xl border-2 border-navy-200 bg-white px-3 py-2 text-base text-navy-900 focus:border-flame-500";
  const choice = "flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border-2 border-navy-200 px-4 py-3 text-base text-navy-900";

  return (
    <form action={action} className="mt-4">
      <input type="hidden" name="jobId" value={jobId} />
      <input type="hidden" name="itemId" value={itemId} />
      <label htmlFor="found" className="block text-sm font-bold text-navy-900">What needs doing?</label>
      <input id="found" name="description" required maxLength={MAX_FOUND} value={description} onChange={(e) => setDescription(e.target.value)} aria-describedby="found-hint" className={`${field} min-h-12`} />
      <p id="found-hint" className="mt-1 text-xs text-navy-600">Short and plain. The customer or agency may read this.</p>

      <label htmlFor="found-notes" className="mt-3 block text-sm font-bold text-navy-900">
        Notes for the office <span className="font-normal text-navy-600">(optional)</span>
      </label>
      <textarea id="found-notes" name="notes" rows={3} maxLength={MAX_NOTES} value={notes} onChange={(e) => setNotes(e.target.value)} className={field} />

      {mayDoOnVisit ? (
        <fieldset className="mt-3 grid gap-2">
          <legend className="text-sm font-bold text-navy-900">Has it been done?</legend>
          <label className={choice}>
            <input type="radio" name="outcome" value="further_work" required checked={outcome === "further_work"} onChange={() => setOutcome("further_work")} className="mt-1 h-5 w-5" />
            <span className="font-bold">Needs further work</span>
          </label>
          <label className={choice}>
            <input type="radio" name="outcome" value="done_on_visit" required checked={outcome === "done_on_visit"} onChange={() => setOutcome("done_on_visit")} className="mt-1 h-5 w-5" />
            <span>
              <span className="font-bold">Done on this visit</span>
              <span className="mt-0.5 block text-sm">Only for work within the amount this agency allows without asking. If you do not know the amount, ring the office before you start.</span>
            </span>
          </label>
        </fieldset>
      ) : (
        <input type="hidden" name="outcome" value="further_work" />
      )}

      <button type="submit" disabled={pending} className="mt-3 min-h-12 w-full rounded-2xl border-2 border-navy-900 bg-white px-6 py-4 text-base font-extrabold text-navy-900 hover:bg-navy-50 disabled:opacity-60">
        {pending ? "Saving…" : mayDoOnVisit ? "Record this" : "Record: needs further work"}
      </button>
    </form>
  );
}
