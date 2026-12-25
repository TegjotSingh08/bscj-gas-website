"use client";

import { useActionState } from "react";

import type { EngineerFit } from "@/lib/scheduling/engineer-fit";
import { websiteEntryAction, type WebsiteEntryState } from "./website-entry-actions";

const when = (value: Date | null) => (value ? new Date(value).toLocaleString("en-GB", { timeZone: "Europe/London", dateStyle: "full", timeStyle: "short" }) : "no time given");
const at = (value: Date | null) => (value ? new Date(value).toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" }) : "no time given");

const DONE = {
  time: "This job now has the time in the website calendar. Nobody was sent a message.",
  cancel: "This job is cancelled here. Nobody was sent a message and no refund was made.",
  agree: "Recorded that the entry has been checked. Nothing on the job changed.",
} as const;

/**
 * An appointment this office can read and not change. It says why, and gives
 * the one thing that helps: look at the calendar again, see what differs, and
 * choose whether to bring this job into line.
 */
export function WebsiteEntry({ jobId, why, open, checked }: { jobId: string; why: string; /** False once the job is finished or cancelled, when there is nothing left to move. */ open: boolean; /** When a person last agreed the entry, in words. */ checked: string | null }) {
  const [state, action, pending] = useActionState<WebsiteEntryState, FormData>(websiteEntryAction, {});
  const { result } = state;
  const shown = result?.status === "checked" ? result : null;
  const c = shown?.comparison;

  /* Cancelling closes the job. What was done has to stay on screen after the page redraws around it. */
  if (!open && result?.status !== "applied") return null;
  if (!open) {
    return (
      <p role="status" className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5 text-sm font-semibold text-navy-900">
        {result?.status === "applied" && DONE[result.act]}
      </p>
    );
  }

  return (
    <section aria-labelledby="website-entry" className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
      <h2 id="website-entry" className="text-sm font-extrabold text-navy-900">Booked in the website calendar</h2>
      <p className="mt-1 text-sm leading-relaxed text-navy-700">{why}</p>
      <p className="mt-2 text-sm leading-relaxed text-navy-700">
        You can still allocate an engineer, record the visit, and deal with the certificate and the invoice here. {checked ? `Last agreed with the calendar: ${checked}.` : "It has not been checked against the calendar yet."}
      </p>

      <form action={action} className="mt-3">
        <input type="hidden" name="jobId" value={jobId} />
        <input type="hidden" name="step" value="check" />
        <button type="submit" disabled={pending} className="ops-button">{pending ? "Working…" : "Check the website calendar"}</button>
        <p className="mt-2 text-xs text-navy-700">This only reads. Nothing changes until you confirm.</p>
      </form>

      <div aria-live="polite">
        {result?.status === "applied" && (
          <p role="status" className="ops-inset mt-3 px-4 py-3 text-sm font-semibold">
            {DONE[result.act]}
            {result.engineer && (result.engineer.stays ? ` ${result.engineer.name} is still on it. Tell them the new time.` : ` ${result.engineer.name} was taken off it. Tell them, then allocate an engineer above.`)}
          </p>
        )}
        {result?.status === "could_not_check" && <p role="alert" className="ops-inset mt-3 px-4 py-3 text-sm leading-relaxed"><strong>Could not check.</strong> {result.reason}</p>}
        {result?.status === "refused" && <p role="alert" className="ops-inset mt-3 px-4 py-3 text-sm font-semibold leading-relaxed">{result.reason}</p>}

        {shown && c && (
          <div className="ops-inset mt-3 px-4 py-3 text-sm leading-relaxed">
            <h3 className="font-extrabold">What the calendar says now</h3>
            {c.entry === "gone" && (
              <p className="mt-2">The entry is not in the website calendar this office reads. That does not prove the customer cancelled: it may have been deleted or moved to another calendar. Speak to the customer. Nothing here has been changed, and nothing will be changed for you.</p>
            )}
            {c.entry === "cancelled" && <p className="mt-2">The entry has been cancelled or deleted in the website calendar. This job is still open here.</p>}
            {c.entry === "live" && !c.time && !c.otherDetails && c.needsPerson.length === 0 && <p className="mt-2">The entry is still there, and its time, service and price match this job.</p>}
            {c.time && (
              <dl className="mt-2 grid gap-2">
                <div><dt className="text-xs font-semibold">Time on this job</dt><dd>{when(c.time.here.start)} to {at(c.time.here.end)}</dd></div>
                <div><dt className="text-xs font-semibold">Time in the website calendar</dt><dd className="font-semibold">{when(c.time.there.start)} to {at(c.time.there.end)}</dd></div>
              </dl>
            )}
            {c.otherDetails && <p className="mt-2">Other details on the entry have been edited since it was last agreed, such as the customer, address or notes. They are not copied here. Open the entry in the website calendar and compare it with this job.</p>}
            {c.needsPerson.length > 0 && (
              <div className="mt-2">
                <p className="font-semibold">This needs a person. It cannot be applied here:</p>
                <ul className="mt-1 list-disc pl-5">{c.needsPerson.map((item) => <li key={item}>{item}</li>)}</ul>
              </div>
            )}
            {c.blocked && <p className="mt-2">It cannot be brought into line here. {c.blocked}</p>}

            {c.act && c.version && (
              <form action={action} className="mt-3 border-t border-navy-200 pt-3">
                <input type="hidden" name="jobId" value={jobId} />
                <input type="hidden" name="step" value="apply" />
                <input type="hidden" name="act" value={c.act} />
                <input type="hidden" name="version" value={c.version} />
                <input type="hidden" name="seen" value={shown.seen} />
                {c.act === "time" && <p>This changes the time on this job only. The calendar is not changed and nobody is sent a message.</p>}
                {c.act === "time" && shown.engineer && <EngineerNote fit={shown.engineer} />}
                {c.act === "cancel" && <p>Speak to the customer first. This cancels the whole job here and cannot be undone. Nobody is sent a message and no money is refunded.{shown.engineerAssigned ? " The engineer is taken off the job, so tell them yourself." : ""}</p>}
                {c.act === "agree" && <p>Nothing on this job needs to change. You can record that you have seen the entry as it is now.</p>}
                <button type="submit" disabled={pending} className="ops-button mt-3" data-variant="primary">
                  {pending ? "Saving…" : { time: "Use the calendar’s time on this job", cancel: "Cancel this job here", agree: "Record that I checked it" }[c.act]}
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/** What the checks found, before anything changes. Passing them is not the engineer's agreement, and it does not say so. */
function EngineerNote({ fit }: { fit: EngineerFit }) {
  return fit.stays ? (
    <p className="mt-2">
      <strong>{fit.name} stays on the job.</strong> The hours, both calendars and their other jobs show nothing against the new time. They have not been asked, so tell them yourself.
    </p>
  ) : (
    <div className="mt-2">
      <p><strong>{fit.name} comes off the job,</strong> and it will need an engineer again. Tell them yourself.</p>
      <ul className="mt-1 list-disc pl-5">{fit.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
    </div>
  );
}
