"use client";

import Link from "next/link";
import { useActionState, useState } from "react";

import { acceptRequestAction, correctTenantAction, prepareMessageAction, type PrepareState, type RequestActionState } from "./contact-actions";

function Outcome({ state }: { state: { message?: string; error?: string } }) {
  if (state.error) return <p role="alert" className="mt-2 text-sm font-semibold text-flame-700">{state.error}</p>;
  return state.message ? <p role="status" className="mt-2 text-sm font-semibold">{state.message}</p> : null;
}

/** The office's check on a request made by somebody nobody has met. Pressing it is what contacts the tenant. */
export function AcceptRequest({ jobId, reference, tenantHasEmail, others }: { jobId: string; reference: string; tenantHasEmail: boolean; others: { id: string; reference: string }[] }) {
  const [state, action, pending] = useActionState<RequestActionState, FormData>(acceptRequestAction, {});
  return (
    <form action={action} className="mt-3">
      <input type="hidden" name="jobId" value={jobId} />
      {others.length > 0 && (
        <p className="mb-2 text-sm">Other open work at this address: {others.map((job, i) => <span key={job.id}>{i > 0 && ", "}<Link href={`/admin/jobs/${job.id}`} className="ops-link">{job.reference}</Link></span>)}. Check it is not the same visit.</p>
      )}
      <p className="ops-muted text-sm">{tenantHasEmail ? "Accepting queues the booking link for the tenant and an email telling the landlord." : "The tenant has no email address, so accepting only queues an email telling the landlord. You then contact the tenant yourself."}</p>
      <button type="submit" disabled={pending} className="ops-button mt-2">{pending ? "Accepting…" : tenantHasEmail ? "Accept and email the tenant" : "Accept the request"}<span className="sr-only"> {reference}</span></button>
      <Outcome state={state} />
    </form>
  );
}

/** A message to send by hand. Nothing here sends it, and copying it records nothing as sent. */
export function PrepareMessage({ jobId, reference }: { jobId: string; reference: string }) {
  const [state, action, pending] = useActionState<PrepareState, FormData>(prepareMessageAction, {});
  const [copied, setCopied] = useState(false);
  return (
    <form action={action} className="mt-3" onSubmit={() => setCopied(false)}>
      <input type="hidden" name="jobId" value={jobId} />
      <button type="submit" disabled={pending} className="ops-button">{pending ? "Preparing…" : state.text ? "Prepare a new one" : "Prepare a WhatsApp or text message"}<span className="sr-only"> for {reference}</span></button>
      {state.text && (
        <div className="mt-2">
          <label htmlFor={`message-${jobId}`} className="block text-sm font-semibold">Send this yourself from the BSCJ WhatsApp or phone{state.phone ? `, to ${state.phone}` : ""}. It has not been sent.</label>
          <textarea id={`message-${jobId}`} readOnly rows={8} value={state.text} className="mt-1 w-full rounded-xl border p-3 text-sm" />
          <button type="button" className="ops-button mt-1" onClick={() => navigator.clipboard.writeText(state.text!).then(() => setCopied(true), () => setCopied(false))}>Copy</button>
          {copied && <span role="status" className="ml-3 text-sm">Copied, not sent. Once you have sent it, record it below.</span>}
        </div>
      )}
      <Outcome state={{ error: state.error }} />
    </form>
  );
}

/** For a private landlord's tenant. An agency corrects its own in its portal. */
export function CorrectTenant({ jobId, tenant }: { jobId: string; tenant: { name: string; email: string; phone: string; seenAt: string } }) {
  const [state, action, pending] = useActionState<RequestActionState, FormData>(correctTenantAction, {});
  const box = "mt-1 min-h-11 w-full rounded-xl border px-3 text-sm";
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-sm font-semibold">Correct the tenant’s details</summary>
      <form action={action} className="mt-2 grid gap-3 sm:grid-cols-3" key={tenant.seenAt}>
        <input type="hidden" name="jobId" value={jobId} />
        <input type="hidden" name="seenAt" value={tenant.seenAt} />
        <label className="text-xs font-semibold">Name<input name="name" defaultValue={tenant.name} className={box} /></label>
        <label className="text-xs font-semibold">Email<input name="email" type="email" defaultValue={tenant.email} className={box} /></label>
        <label className="text-xs font-semibold">Mobile<input name="phone" type="tel" defaultValue={tenant.phone} className={box} /></label>
        <div className="sm:col-span-3"><button type="submit" disabled={pending} className="ops-button">{pending ? "Saving…" : "Save details"}</button><Outcome state={state} /></div>
      </form>
    </details>
  );
}
