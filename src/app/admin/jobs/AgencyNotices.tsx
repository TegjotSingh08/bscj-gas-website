"use client";

import { useActionState } from "react";

import type { NoticeOffer } from "@/lib/agency-notices/service";
import { sendAgencyNoticeAction, type AgencyNoticeState } from "./agency-notice-actions";

/**
 * What the agency could be emailed about this job, each opened and read before it can be sent.
 * Nothing here goes by itself.
 */
export function AgencyNotices({ jobId, offers }: { jobId: string; offers: NoticeOffer[] | null }) {
  if (offers === null) {
    return (
      <section className="ops-panel mt-4 p-5" aria-labelledby="tell-agency">
        <h2 id="tell-agency" className="text-base font-extrabold">Tell the agency</h2>
        <p role="alert" className="mt-2 text-sm">Whether the agency needs telling anything could not be read just now. Reload the page to try again.</p>
      </section>
    );
  }
  if (offers.length === 0) return null;
  return (
    <section className="ops-panel mt-4 p-5" aria-labelledby="tell-agency">
      <h2 id="tell-agency" className="text-base font-extrabold">Tell the agency</h2>
      <p className="ops-muted mt-1 text-sm">Nothing is emailed unless you send it here.</p>
      <ul className="mt-3 grid gap-4">
        {offers.map((offer) => <Offer key={offer.reason} jobId={jobId} offer={offer} />)}
      </ul>
    </section>
  );
}

function Offer({ jobId, offer }: { jobId: string; offer: NoticeOffer }) {
  const [state, action, pending] = useActionState<AgencyNoticeState, FormData>(sendAgencyNoticeAction, {});
  return (
    <li className="text-sm" data-notice={offer.reason}>
      <p className="font-bold">{offer.title}</p>
      {state.message && <p role="status" className="mt-1 font-semibold">{state.message}</p>}
      {offer.email && offer.version ? (
        <details className="mt-1">
          <summary className="ops-link inline-flex min-h-11 cursor-pointer items-center">Read the {offer.reminder ? "reminder" : "email"} before sending</summary>
          <div className="ops-inset mt-2 p-4">
            <p className="[overflow-wrap:anywhere]"><strong>To:</strong> {offer.organisationName}, {offer.to}</p>
            <p className="mt-1 [overflow-wrap:anywhere]"><strong>Subject:</strong> {offer.email.subject}</p>
            <p className="mt-3 whitespace-pre-line [overflow-wrap:anywhere]">{offer.email.text}</p>
          </div>
          <form action={action} className="mt-3">
            <input type="hidden" name="jobId" value={jobId} />
            <input type="hidden" name="reason" value={offer.reason} />
            <input type="hidden" name="version" value={offer.version} />
            <button type="submit" disabled={pending} className="ops-button" data-variant="primary">{pending ? "Queueing…" : `Send this ${offer.reminder ? "reminder" : "email"}`}</button>
          </form>
        </details>
      ) : (
        <p className="ops-muted mt-1">{offer.why}</p>
      )}
      {offer.phone && <p className="ops-muted mt-1">Or ring {offer.organisationName}: <a href={`tel:${offer.phone.replace(/\s/g, "")}`} className="ops-link">{offer.phone}</a></p>}
      {state.error && <p role="alert" className="mt-2 font-semibold text-flame-700">{state.error}</p>}
    </li>
  );
}
