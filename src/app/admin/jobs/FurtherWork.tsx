"use client";

import { useActionState, useState } from "react";

import { Badge, CouldNotRead, OpsPanel, type Tone } from "@/components/ops/ui";
import { PAYER_BASES, type PayerBasis } from "@/lib/invoices/further-work-model";
import { formatPence, penceToPounds } from "@/lib/invoices/model";
import { MAX_ANSWERED_BY, MAX_REASON, OFFICE_LABELS, type RemedialState } from "@/lib/jobs/remedial";
import type { RemedialItem } from "@/lib/jobs/remedial-actions";
import { officeRemedialAction, type RemedialFormState } from "./remedial-actions";

const TONES: Readonly<Record<RemedialState, Tone>> = {
  to_price: "warn",
  to_ask: "warn",
  awaiting: "info",
  approved: "warn",
  declined: "neutral",
  withdrawn: "neutral",
  done: "good",
  done_on_visit: "good",
};

/**
 * What the engineer found, and what has been agreed about it. An approval here
 * is only an approval: no visit is booked, and nothing reaches a draft invoice
 * until the work is marked as done.
 */
export function FurtherWork({
  jobId,
  items,
  isAgency,
  finished,
  today,
  timeZone,
}: {
  jobId: string;
  /** Null when they could not be read, which is never shown as none. */
  items: RemedialItem[] | null;
  isAgency: boolean;
  finished: boolean;
  today: string;
  timeZone: string;
}) {
  if (items !== null && items.length === 0) return null;
  return (
    <OpsPanel title="Further work found" id="further-work" className="mt-4">
      {items === null ? (
        <CouldNotRead what="Further work on this job" />
      ) : (
        <>
          <p className="text-sm leading-relaxed">
            {isAgency
              ? "The agency answers in its portal. Nothing is emailed by itself: use “Tell the agency” on this page, or ring them if it is urgent."
              : "This is a private customer. Ring them, then record their answer here."}{" "}
            Approving something does not book a visit. Once approved work is marked as done, it goes on this job’s
            draft invoice at the approved amount, for the office to check.
            {isAgency && " An agency’s approval lets the work go ahead. It does not show that a landlord agreed to pay."}
          </p>
          <ul className="ops-rule mt-3">
            {items.map((item) => (
              <li key={item.id} className="py-4">
                <Item jobId={jobId} item={item} isAgency={isAgency} finished={finished} today={today} timeZone={timeZone} />
              </li>
            ))}
          </ul>
        </>
      )}
    </OpsPanel>
  );
}

function Item({ jobId, item, isAgency, finished, today, timeZone }: { jobId: string; item: RemedialItem; isAgency: boolean; finished: boolean; today: string; timeZone: string }) {
  const [state, action, pending] = useActionState<RemedialFormState, FormData>(officeRemedialAction, {});
  const day = (value: Date) => value.toLocaleString("en-GB", { timeZone, dateStyle: "medium", timeStyle: "short" });
  const hidden = (step: string) => (
    <>
      <input type="hidden" name="jobId" value={jobId} />
      <input type="hidden" name="remedialId" value={item.id} />
      <input type="hidden" name="step" value={step} />
      <input type="hidden" name="shownPence" value={item.estimatedCostPence ?? ""} />
    </>
  );
  const button = (step: string, label: string, primary = false) => (
    <form action={action}>
      {hidden(step)}
      <button type="submit" disabled={pending} className="ops-button" data-variant={primary ? "primary" : undefined}>{label}</button>
    </form>
  );
  const answered = item.state === "approved" || item.state === "declined";
  const label = item.state === "to_ask" && !isAgency ? "Waiting for the customer" : OFFICE_LABELS[item.state];
  const priceable = item.state === "done_on_visit" || (!finished && ["to_price", "to_ask", "awaiting"].includes(item.state));
  const over = item.state === "done_on_visit" && item.estimatedCostPence !== null && item.estimatedCostPence > item.authorityPence;

  return (
    <div data-testid="further-work-item" data-state={item.state}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="min-w-0 text-sm font-extrabold [overflow-wrap:anywhere]">{item.number}. {item.description}</h3>
        <Badge tone={TONES[item.state]}>{label}</Badge>
      </div>
      {item.notes && <p className="mt-1 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{item.notes}</p>}
      <p className="ops-muted mt-1 text-xs">Recorded {day(item.createdAt)}{item.recordedByName ? ` by ${item.recordedByName}` : ""}</p>
      <p className="mt-2 text-sm">
        {item.state === "done_on_visit" ? "Amount" : "Estimate"}: <strong>{item.estimatedCostPence === null ? "not entered" : formatPence(item.estimatedCostPence)}</strong>
        {item.state === "done_on_visit" && <> (the agency allowed up to {formatPence(item.authorityPence)} without asking)</>}
      </p>
      {over && <p role="alert" className="mt-1 text-sm font-semibold text-flame-700">This is more than the agency allowed without asking. Speak to them about it.</p>}
      {item.answeredAt && (
        <p className="mt-1 text-sm">
          {item.state === "declined" ? "Declined" : "Approved"} {day(item.answeredAt)}, recorded by {item.answeredByName ?? "a user since removed"}
          {item.state === "withdrawn" && ". Later withdrawn"}
        </p>
      )}
      {item.declinedReason && <p className="mt-1 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">Reason: {item.declinedReason}</p>}
      {item.state === "done" || item.state === "done_on_visit" ? (
        <p className="mt-1 text-sm" data-testid="further-work-invoice">Invoice: {item.billing?.text ?? "could not be checked. Reload the page."}</p>
      ) : null}
      {!item.askedAgain && (item.state === "approved" || item.state === "done") && item.billing?.payer.kind === "unconfirmed" && (
        <PayerAgreement action={action} pending={pending} id={item.id} hidden={hidden("payer_agreed")} today={today} payerId={item.billing.payerId} payerName={item.billing.payer.payerName} amount={formatPence(item.estimatedCostPence ?? 0)} />
      )}
      {!item.askedAgain && item.state === "approved" && item.billing?.payer.kind === "agreed" && <p className="mt-1 text-sm">{item.billing.payer.payerName} is recorded as agreeing to pay.</p>}
      {item.askedAgain && <p className="mt-1 text-sm">Asked again as a later item below.</p>}

      {priceable && (
        <EstimateForm action={action} pending={pending} id={item.id} hidden={hidden("estimate")} current={item.estimatedCostPence} label={item.state === "done_on_visit" ? "Amount in pounds" : "Estimate in pounds"} button={item.estimatedCostPence === null ? "Save" : "Change"} />
      )}
      {!finished && item.state === "to_ask" && !isAgency && <CustomerAnswer action={action} pending={pending} id={item.id} hidden={hidden("customer_answer")} today={today} />}
      {!finished && (
        <div className="mt-3 flex flex-wrap gap-2">
          {item.state === "to_ask" && isAgency && button("ask", `Ask the agency about ${formatPence(item.estimatedCostPence ?? 0)}`, true)}
          {item.state === "approved" && button("done", "Mark as done", true)}
          {["to_price", "to_ask", "awaiting", "approved"].includes(item.state) && button("withdraw", "Withdraw")}
        </div>
      )}
      {!finished && answered && !item.askedAgain && (
        <details className="mt-3">
          <summary className="ops-link inline-flex min-h-11 cursor-pointer items-center text-sm">Ask again with a new estimate</summary>
          <p className="ops-muted text-sm">
            {item.state === "approved" ? "The approval at the old figure is withdrawn and a new item is added." : "This answer is kept and a new item is added."}
          </p>
          <EstimateForm action={action} pending={pending} id={`again-${item.id}`} hidden={hidden("ask_again")} current={null} label="New estimate in pounds" button={isAgency ? "Ask the agency again" : "Add at this estimate"} />
        </details>
      )}
      {state.message && <p role="status" className="mt-2 text-sm font-semibold">{state.message}</p>}
      {state.error && <p role="alert" className="mt-2 text-sm font-semibold text-flame-700">{state.error}</p>}
    </div>
  );
}

const inputClass = "min-h-11 w-full min-w-0 rounded-xl border px-3 text-sm";

function EstimateForm({ action, pending, id, hidden, current, label, button }: { action: (form: FormData) => void; pending: boolean; id: string; hidden: React.ReactNode; current: number | null; label: string; button: string }) {
  const [pounds, setPounds] = useState(current === null ? "" : penceToPounds(current));
  return (
    <form action={action} className="mt-3">
      {hidden}
      <label htmlFor={`pounds-${id}`} className="ops-muted block text-xs font-semibold">{label}</label>
      <div className="mt-1 flex flex-wrap gap-2">
        <input id={`pounds-${id}`} name="pounds" inputMode="decimal" required value={pounds} onChange={(e) => setPounds(e.target.value)} className={`${inputClass} max-w-40`} />
        <button type="submit" disabled={pending} className="ops-button">{button}</button>
      </div>
    </form>
  );
}

/** The approver is not the payer. Says so, and takes down what would settle it. */
function PayerAgreement({ action, pending, id, hidden, today, payerId, payerName, amount }: { action: (form: FormData) => void; pending: boolean; id: string; hidden: React.ReactNode; today: string; payerId: string; payerName: string; amount: string }) {
  const [basis, setBasis] = useState("");
  const [by, setBy] = useState("");
  const [on, setOn] = useState(today);
  const [evidence, setEvidence] = useState("");
  return (
    <div className="ops-inset mt-3 p-4" data-testid="payer-unconfirmed">
      <h4 className="text-sm font-bold">Who pays is not settled</h4>
      <p className="mt-1 text-sm">
        The invoice goes to {payerName}, who has not been recorded as agreeing to pay {amount}. This will not be charged until that is recorded.
        Settle it before the work is done if you can.
      </p>
      <details className="mt-2">
        <summary className="ops-link inline-flex min-h-11 cursor-pointer items-center text-sm">Record that {payerName} agreed</summary>
        <form action={action} className="mt-2 grid gap-3">
          {hidden}
          <input type="hidden" name="payerId" value={payerId} />
          <fieldset className="grid">
            <legend className="ops-muted text-xs font-semibold">What you were shown</legend>
            {(Object.keys(PAYER_BASES) as PayerBasis[]).map((value) => (
              <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                <input type="radio" name="basis" value={value} required checked={basis === value} onChange={() => setBasis(value)} />
                {PAYER_BASES[value]}
              </label>
            ))}
          </fieldset>
          <div>
            <label htmlFor={`payer-by-${id}`} className="ops-muted block text-xs font-semibold">Who agreed</label>
            <input id={`payer-by-${id}`} name="givenBy" required maxLength={80} value={by} onChange={(e) => setBy(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label htmlFor={`payer-on-${id}`} className="ops-muted block text-xs font-semibold">Day they agreed</label>
            <input id={`payer-on-${id}`} name="givenOn" type="date" required max={today} value={on} onChange={(e) => setOn(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label htmlFor={`payer-evidence-${id}`} className="ops-muted block text-xs font-semibold">Where the evidence is, such as “email of 3 January”</label>
            <input id={`payer-evidence-${id}`} name="evidence" required maxLength={200} value={evidence} onChange={(e) => setEvidence(e.target.value)} className={inputClass} />
          </div>
          <div><button type="submit" disabled={pending} className="ops-button">{pending ? "Saving…" : "Record the agreement"}</button></div>
        </form>
      </details>
    </div>
  );
}

function CustomerAnswer({ action, pending, id, hidden, today }: { action: (form: FormData) => void; pending: boolean; id: string; hidden: React.ReactNode; today: string }) {
  const [by, setBy] = useState("");
  const [on, setOn] = useState(today);
  const [decision, setDecision] = useState("");
  const [reason, setReason] = useState("");
  return (
    <form action={action} className="ops-inset mt-3 grid gap-3 p-4">
      {hidden}
      <h4 className="text-sm font-bold">Record the customer’s answer</h4>
      <div>
        <label htmlFor={`by-${id}`} className="ops-muted block text-xs font-semibold">Who gave it</label>
        <input id={`by-${id}`} name="answeredBy" required maxLength={MAX_ANSWERED_BY} value={by} onChange={(e) => setBy(e.target.value)} className={inputClass} />
      </div>
      <div>
        <label htmlFor={`on-${id}`} className="ops-muted block text-xs font-semibold">Day they answered</label>
        <input id={`on-${id}`} name="answeredOn" type="date" required max={today} value={on} onChange={(e) => setOn(e.target.value)} className={inputClass} />
      </div>
      <fieldset className="flex flex-wrap gap-x-6">
        <legend className="ops-muted text-xs font-semibold">Their answer to this estimate</legend>
        {(["approved", "declined"] as const).map((value) => (
          <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
            <input type="radio" name="decision" value={value} required checked={decision === value} onChange={() => setDecision(value)} />
            {value === "approved" ? "Approved" : "Declined"}
          </label>
        ))}
      </fieldset>
      {decision === "declined" && (
        <div>
          <label htmlFor={`reason-${id}`} className="ops-muted block text-xs font-semibold">Reason</label>
          <input id={`reason-${id}`} name="reason" required maxLength={MAX_REASON} value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass} />
        </div>
      )}
      <div><button type="submit" disabled={pending} className="ops-button">{pending ? "Saving…" : "Record their answer"}</button></div>
    </form>
  );
}
