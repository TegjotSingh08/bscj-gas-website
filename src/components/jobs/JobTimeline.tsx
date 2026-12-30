import { CONTACT_OUTCOMES, isContactOutcome } from "@/lib/jobs/arrange";
import type { TimelineEntry } from "@/lib/jobs/queries";

/**
 * What has happened to a job.
 *
 * The answer to "why is this job like this", which until now could only be
 * got by reading the `activity` table by hand. A status with no account of
 * how it got there is a status somebody works around.
 *
 * Two rules:
 *
 * - **Unknown kinds are shown, not hidden.** A timeline that silently drops
 *   what it does not recognise is a timeline with gaps nobody can see. An
 *   unrecognised kind is printed as it is stored, which is ugly and honest.
 * - **The detail is never rendered raw.** `detail` is structured context and
 *   may carry an internal id; only the few fields that mean something to a
 *   reader are picked out.
 */

/** What each recorded kind is called in front of a person. */
export const KIND_LABELS: Readonly<Record<string, string>> = {
  "job.created": "Job recorded",
  "job.note": "Note added",
  "remedial.payer_agreed": "Further work: payer’s agreement recorded",
  "job.engineer_assigned": "Engineer allocated",
  "job.engineer_unassigned": "Engineer taken off",
  "job.started": "Engineer on site",
  "job.completed": "Work recorded as done",
  "appointment.scheduled": "Appointment booked",
  "appointment.rescheduled": "Appointment moved",
  "appointment.matched_to_website": "Appointment changed to match the website calendar",
  "website_booking.checked": "Website calendar entry checked",
  "certificate.uploaded": "Gas safety record sent to the office",
  "certificate.released": "Certificate released",
  "certificate.corrected": "Corrected certificate released",
  "certificate.email_queued": "Certificate email approved",
  "certificate.email_reapproved": "Certificate email approved again",
  "certificate.returned": "Gas safety record returned for correction",
  "appointment.cancelled": "Appointment cancelled",
  "job.cancelled": "Job cancelled",
  "appointment.deadline_exception": "Booked after the requested date",
  "invitation.resent": "Tenant sent their link again",
  "compliance.recorded": "Compliance record updated",
  "compliance.established": "Renewal date set from the certificate",
  "compliance.position_kept": "Newer renewal date kept",
  "job.access_updated": "Access details updated",
  "job.appointment_cancelled": "Appointment cancelled",
  "job.tenant_reassigned": "Job given to the current tenant",
  "invoice.drafted": "Invoice drafted",
  "invoice.edited": "Invoice draft edited",
  "invoice.discarded": "Invoice draft discarded",
  "invoice.issued": "Invoice issued",
  "invoice.auto_issued": "Invoice issued automatically",
  "invoice.email_queued": "Invoice email queued",
  "invoice.email_reapproved": "Invoice email approved again",
  "invoice.paid": "Invoice marked paid",
  "invoice.paid_by_card": "Invoice paid by card",
  "invoice.refund_recorded": "Refund recorded",
  "invoice.voided": "Invoice voided",
  "access.collection_confirmed": "Key collection confirmed",
  "access.updated": "Access details updated",
  "notification.retried": "Message sent again",
  "tenant.contact_logged": "Contact with the tenant recorded",
  "tenant.message_prepared": "Message to the tenant prepared, not sent",
  "tenant_request.accepted": "Landlord’s request accepted",
  "tenancy.contact_updated": "Tenant’s contact details corrected",
  "remedial.recorded": "Further work recorded by the engineer",
  "remedial.estimated": "Further work: estimate set",
  "remedial.asked": "Further work: agency asked",
  "remedial.asked_again": "Further work: asked again at a new estimate",
  "remedial.approved": "Further work approved",
  "remedial.declined": "Further work declined",
  "remedial.done": "Further work marked as done",
  "remedial.withdrawn": "Further work withdrawn",
};

/** Who did it, from the stored actor string. */
function actorLabel(actor: string, actorName: string | null): string {
  if (actor === "system") return "Automatically";
  if (actor === "tenant") return "The tenant";
  if (actor === "customer") return "The customer";
  if (actor.startsWith("user:")) return actorName ?? "A member of staff";
  return actor;
}

/**
 * The one or two fields from `detail` worth showing.
 *
 * Deliberately a short allow-list rather than a dump of the object: the
 * detail is context for an engineer reading the code, and it can contain
 * internal ids that mean nothing on screen and should not be on one.
 */
function detailLine(entry: TimelineEntry, timeZone: string): string | null {
  const detail = entry.detail;
  if (typeof detail !== "object" || detail === null) return null;
  const d = detail as Record<string, unknown>;

  const at = (value: unknown) =>
    typeof value === "string" && !Number.isNaN(Date.parse(value))
      ? new Date(value).toLocaleString("en-GB", {
          timeZone,
          dateStyle: "medium",
          timeStyle: "short",
        })
      : null;

  if (entry.kind === "appointment.scheduled" || entry.kind === "appointment.rescheduled" || entry.kind === "appointment.matched_to_website") {
    const start = at(d.start);
    const previous = at(d.previousStart);
    const why = Array.isArray(d.engineerReasons) ? d.engineerReasons.filter((reason) => typeof reason === "string").join(" ") : "";
    const off = entry.kind === "appointment.matched_to_website" && d.engineerUnassigned === true ? `. Engineer taken off: ${why}` : "";
    if (start && previous) return `Moved from ${previous} to ${start}${off}`;
    if (start) return start;
  }

  if (entry.kind === "tenant.contact_logged" && isContactOutcome(d.outcome)) {
    return CONTACT_OUTCOMES[d.outcome];
  }

  if (entry.kind === "job.created" && d.raisedBy === "office" && typeof d.askedBy === "string") {
    return `Requested by the office. ${d.askedBy} at the agency asked for it on ${d.askedOn}.`;
  }

  // Added by the office from the public website's calendar, not by the booking itself.
  if (d.source === "website_calendar") {
    if (entry.kind === "job.created") {
      const booked = at(d.bookedAt);
      return `Added from the website calendar.${booked ? ` The customer booked it on ${booked}.` : ""}`;
    }
    const finished = at(d.completedAt);
    if (entry.kind === "job.completed" && finished) return `Finished ${finished}, as the office gave it when adding the booking.`;
  }

  if (entry.kind.startsWith("remedial.") && typeof d.item === "number") {
    if (entry.kind === "remedial.payer_agreed" && typeof d.pence === "number") return `Item ${d.item}, £${(d.pence / 100).toFixed(2)}, agreed by ${d.givenBy}. Evidence: ${d.evidence}`;
    const amount = typeof d.estimatePence === "number" ? `, £${(d.estimatePence / 100).toFixed(2)}` : "";
    const onVisit = d.doneOnVisit === true ? ", done on the visit" : "";
    return `Item ${d.item}${amount}${onVisit}`;
  }

  if (entry.kind === "job.completed" && d.noteRecorded === true) {
    return "An account of the visit was recorded on the job.";
  }

  if (
    (entry.kind === "appointment.cancelled" ||
      entry.kind === "job.cancelled" ||
      entry.kind === "certificate.returned") &&
    typeof d.reason === "string" &&
    d.reason.trim() !== ""
  ) {
    return d.reason;
  }

  if (typeof d.note === "string" && d.note.trim() !== "") return d.note;

  return null;
}

export function JobTimeline({
  entries,
  timeZone,
}: {
  entries: TimelineEntry[];
  timeZone: string;
}) {
  return (
    <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
      <h2 className="text-sm font-extrabold text-navy-900">History</h2>

      {entries.length === 0 ? (
        <p className="mt-2 text-sm text-navy-700">
          Nothing has been recorded against this job yet.
        </p>
      ) : (
        <ol className="mt-3 grid gap-3">
          {entries.map((entry) => {
            const line = detailLine(entry, timeZone);
            return (
              <li
                key={entry.id}
                className="border-l-4 border-navy-100 pl-3 text-sm"
              >
                <p className="font-bold text-navy-900">
                  {KIND_LABELS[entry.kind] ?? entry.kind}
                </p>
                <p className="text-xs text-navy-600">
                  {entry.createdAt.toLocaleString("en-GB", {
                    timeZone,
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}{" "}
                  · {actorLabel(entry.actor, entry.actorName)}
                </p>
                {line && <p className="mt-0.5 text-navy-800">{line}</p>}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
