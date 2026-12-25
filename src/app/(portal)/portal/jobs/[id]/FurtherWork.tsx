"use client";

import { useActionState, useState } from "react";

import { formatPence } from "@/lib/invoices/model";
import { AGENCY_LABELS, MAX_REASON } from "@/lib/jobs/remedial";
import type { AgencyRemedial } from "@/lib/jobs/remedial-actions";
import { fieldClass, primaryClass, secondaryClass } from "../../portfolio/form-parts";
import { answerFurtherWorkAction, type AnswerState } from "../remedial-actions";

/** What the visit found, and the agency's answer to it. */
export function FurtherWork({ jobId, items, finished, agencyPays }: { jobId: string; items: AgencyRemedial[]; finished: boolean; /** Null when it could not be read. */ agencyPays: boolean | null }) {
  return (
    <section aria-labelledby="further-work" className="mt-6 rounded-3xl bg-white p-5 shadow-card ring-1 ring-navy-900/5 sm:p-7">
      <h2 id="further-work" className="text-lg font-extrabold tracking-tight text-navy-900">Further work found</h2>
      <p className="mt-1 text-sm leading-relaxed text-navy-700">
        What the engineer recorded, and what you have agreed.{" "}
        {agencyPays === null
          ? "Your approval lets the work go ahead at that amount."
          : agencyPays
          ? "Once work you approved has been done, it is invoiced to your agency at the amount you approved."
          : "Your approval lets the work go ahead at that amount. The invoice for this job does not go to your agency, so please tell us who agreed to pay for it. We do not charge anybody for it until we have that."}
      </p>
      <ul className="mt-2 divide-y divide-navy-100">
        {items.map((item) => (
          <li key={item.id} className="py-4">
            <Item jobId={jobId} item={item} finished={finished} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Item({ jobId, item, finished }: { jobId: string; item: AgencyRemedial; finished: boolean }) {
  const [state, action, pending] = useActionState<AnswerState, FormData>(answerFurtherWorkAction, {});
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const day = (value: Date) => value.toLocaleDateString("en-GB", { timeZone: "Europe/London", dateStyle: "medium" });
  const amount = item.estimatedCostPence === null ? null : formatPence(item.estimatedCostPence);
  const hidden = (
    <>
      <input type="hidden" name="jobId" value={jobId} />
      <input type="hidden" name="remedialId" value={item.id} />
      <input type="hidden" name="shownPence" value={item.estimatedCostPence ?? ""} />
    </>
  );

  return (
    <div data-testid="further-work-item" data-state={item.state}>
      <p className="text-base font-bold text-navy-900 [overflow-wrap:anywhere]">{item.description}</p>
      <p className="mt-1 text-sm text-navy-800">
        {item.state === "done_on_visit" ? (
          <>Done on the visit, under the spend you allow without asking. Amount: <strong>{amount ?? "to be confirmed by BSCJ"}</strong></>
        ) : (
          <>Estimate: <strong>{amount}</strong></>
        )}
      </p>
      {item.state !== "done_on_visit" && <p className="mt-1 text-sm font-semibold text-navy-900">{AGENCY_LABELS[item.state]}</p>}
      {item.answeredAt && (
        <p className="mt-1 text-sm text-navy-700">
          {item.state === "declined" ? "Declined" : "Approved"} on {day(item.answeredAt)}{item.answeredByName ? ` by ${item.answeredByName}` : ""}
        </p>
      )}
      {item.declinedReason && <p className="mt-1 text-sm text-navy-700 [overflow-wrap:anywhere]">Reason: {item.declinedReason}</p>}

      {item.state === "awaiting" && !finished && (
        <div className="mt-3">
          <p className="text-sm text-navy-700">Approving agrees to this work at {amount}. BSCJ will be in touch to arrange it.</p>
          <div className="mt-3 flex flex-wrap gap-3">
            <form action={action}>
              {hidden}
              <input type="hidden" name="decision" value="approved" />
              <button type="submit" disabled={pending} className={primaryClass}>{pending ? "Saving…" : `Approve ${amount}`}</button>
            </form>
            {!declining && <button type="button" onClick={() => setDeclining(true)} className={secondaryClass}>Decline</button>}
          </div>
          {declining && (
            <form action={action} className="mt-4">
              {hidden}
              <input type="hidden" name="decision" value="declined" />
              <label htmlFor={`reason-${item.id}`} className="block text-sm font-bold text-navy-900">
                Reason for declining<span className="text-flame-700"> (required)</span>
              </label>
              <textarea id={`reason-${item.id}`} name="reason" required rows={2} maxLength={MAX_REASON} value={reason} onChange={(e) => setReason(e.target.value)} className={fieldClass} />
              <div className="mt-3 flex flex-wrap gap-3">
                <button type="submit" disabled={pending} className={secondaryClass}>{pending ? "Saving…" : "Decline this work"}</button>
                <button type="button" onClick={() => setDeclining(false)} className={secondaryClass}>Cancel</button>
              </div>
            </form>
          )}
        </div>
      )}
      {state.message && <p role="status" className="mt-3 text-sm font-semibold text-navy-900">{state.message}</p>}
      {state.error && <p role="alert" className="mt-3 text-sm font-semibold text-flame-700">{state.error}</p>}
    </div>
  );
}
