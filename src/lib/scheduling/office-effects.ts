import type { JobLifecycleStatus } from "@/lib/jobs/lifecycle";

/**
 * What BSCJ may do to a job's appointment, and what each choice does.
 *
 * Pure, and the single source for both the screen's preview and the server's
 * refusals — so the page can never promise an effect the server will not
 * carry out, and a button can never be offered for something the server would
 * refuse. Four distinct acts, deliberately kept apart:
 *
 * - **book** — a job with no appointment yet (the tenant cannot or did not
 *   self-book, or there is no tenant email);
 * - **move** — change the time of an existing appointment;
 * - **cancel the appointment** — the job stays alive and goes back to waiting
 *   for a time;
 * - **cancel the whole job** — the work will not happen. Terminal.
 *
 * Nothing here touches work already under way: once the visit has started the
 * job is the engineer's, and nothing in this module offers to change it.
 */

export type OfficeAction = "book" | "move" | "cancel_appointment" | "cancel_job";

/**
 * Whose calendar the appointment is in. `external`: the website's, which this
 * office only reads. `external_unknown`: it came from the website and which
 * calendar holds it was not kept. Neither may be changed from here.
 */
export type AppointmentSource = "own" | "external" | "external_unknown";

/** Why nothing here changes an appointment that is not this office's, and what to do instead. */
export function externalRefusal(source: AppointmentSource | undefined): string | null {
  if (!source || source === "own") return null;
  const where =
    source === "external"
      ? "The customer’s booking is in the website’s calendar. This office can read that calendar but cannot change it."
      : "This booking came from the website, and which calendar holds it was not recorded. This office cannot change it safely.";
  return `${where} Speak to the customer, change the entry in the website calendar, then press “Check the website calendar” on this job.`;
}

export type OfficeJobFacts = {
  lifecycleStatus: JobLifecycleStatus;
  hasAppointment: boolean;
  engineerAssigned: boolean;
  hasTenant: boolean;
  tenantHasEmail: boolean;
  /** The tenant this job was raised for has moved out and nobody was given it. */
  tenantReplaced: boolean;
  /** An issued, sent or paid invoice exists for the job. */
  liveInvoice: boolean;
  /** A tenant invitation is already waiting to be sent. */
  invitationPending: boolean;
  /** Access was arranged without a tenant (vacant, keys, key safe): no tenant is involved. */
  accessArranged?: boolean;
  /** Left out means booked here. The server always sets it. */
  appointmentSource?: AppointmentSource;
};

export type OfficeOption =
  | { allowed: true; effects: string[] }
  | { allowed: false; reason: string };

const UNSCHEDULED: JobLifecycleStatus[] = ["tenant_outreach", "awaiting_tenant", "awaiting_scheduling"];
const SCHEDULED: JobLifecycleStatus[] = ["scheduled", "engineer_assigned"];

function inProgress(status: JobLifecycleStatus): string | null {
  if (status === "in_progress") {
    return "The visit has started. It is the engineer's now, and nothing here changes it.";
  }
  if (status === "remedial_required") {
    return "The visit has been attended and a follow-up is needed. That is not changed from here.";
  }
  if (status === "completed" || status === "cancelled") {
    return status === "completed" ? "This job is finished." : "This job is already cancelled.";
  }
  return null;
}

function messagingEffect(facts: OfficeJobFacts): string {
  if (facts.accessArranged) {
    return "Access is arranged without a tenant, so nobody is emailed about the time. The agency sees the confirmed appointment on the job page; tell the key holder or contact yourself if they need to know.";
  }
  if (!facts.hasTenant) {
    return "There is no tenant on file, so no confirmation can be sent. Tell whoever is giving access.";
  }
  if (!facts.tenantHasEmail) {
    return "There is no email address for the tenant, so no confirmation will go out. Tell them by phone — the confirmation stays queued, named as waiting for an address.";
  }
  return "A confirmation of the new time is queued for the tenant (sent at the next outbox run).";
}

export function officeOption(action: OfficeAction, facts: OfficeJobFacts): OfficeOption {
  const stopped = inProgress(facts.lifecycleStatus);
  if (stopped) return { allowed: false, reason: stopped };

  const external = externalRefusal(facts.appointmentSource);
  if (external) return { allowed: false, reason: external };

  if (facts.tenantReplaced && action !== "cancel_job") {
    return {
      allowed: false,
      reason:
        "The tenant this job was raised for has moved out and the job has not been given to the new tenant. Ask the agency to do that from the job page first — an appointment should not be made for the wrong household.",
    };
  }

  if (action === "book") {
    if (!UNSCHEDULED.includes(facts.lifecycleStatus) || facts.hasAppointment) {
      return { allowed: false, reason: "This job already has an appointment. Use “Move” to change it." };
    }
    return {
      allowed: true,
      effects: [
        "The appointment is written to the shared calendar (retried automatically if the calendar is unavailable).",
        "The job becomes Scheduled. No engineer is allocated — allocate one afterwards.",
        "If the time is after the date the work is due, the agency and BSCJ are alerted, exactly as for a tenant's own booking.",
        messagingEffect(facts),
      ],
    };
  }

  if (action === "move") {
    if (!SCHEDULED.includes(facts.lifecycleStatus) || !facts.hasAppointment) {
      return { allowed: false, reason: "There is no appointment to move. Use “Book” instead." };
    }
    return {
      allowed: true,
      effects: [
        "The new time is written to the calendar first; the old calendar entry is removed once the new one is confirmed.",
        facts.engineerAssigned
          ? "The engineer is taken off the job — the diary is not moved silently. Allocate again when the new time is settled."
          : "No engineer is allocated, so nobody's diary changes.",
        "A confirmation that was queued for the old time but not yet sent is stood down. One already accepted by the email provider cannot be recalled.",
        messagingEffect(facts),
      ],
    };
  }

  if (action === "cancel_appointment") {
    if (!SCHEDULED.includes(facts.lifecycleStatus) || !facts.hasAppointment) {
      return { allowed: false, reason: "There is no appointment to cancel." };
    }
    return {
      allowed: true,
      effects: [
        facts.accessArranged
          ? "The job stays open and goes back to Access arranged, waiting for a time. It is not cancelled."
          : "The job stays open and goes back to waiting for a time (Awaiting tenant). It is not cancelled.",
        facts.engineerAssigned
          ? "The engineer is taken off the job."
          : "No engineer is allocated, so nobody's diary changes.",
        "The calendar entry is removed (retried automatically if the calendar is unavailable).",
        "Anything queued about the old time and not yet sent is stood down. Nobody is told about the cancellation itself unless you choose it below. The agency is never emailed about it: tell them yourself.",
      ],
    };
  }

  // cancel_job
  if (facts.liveInvoice) {
    return {
      allowed: false,
      reason: "An invoice has been issued for this job. Void it first, then cancel the job.",
    };
  }
  return {
    allowed: true,
    effects: [
      "The whole job ends. It cannot be reopened — a new job would have to be booked.",
      facts.hasAppointment
        ? "Its appointment is removed from the calendar (retried automatically if the calendar is unavailable)."
        : "It has no appointment, so the calendar is not touched.",
      facts.engineerAssigned
        ? "The engineer is taken off the job."
        : "No engineer is allocated.",
      facts.hasAppointment
        ? "Tenant links for the job stop working, and anything still queued for it is stood down. The agency is not emailed about the cancellation: tell them yourself. The person expecting the visit is told only if you choose it below."
        : "Tenant links for the job stop working, and anything still queued for it is stood down. Nothing is sent to anybody about the cancellation: tell the agency and the tenant yourself.",
      "The agency sees the job as Cancelled.",
    ],
  };
}

/** Every action at once, for the screen. */
export function officeOptions(facts: OfficeJobFacts): Record<OfficeAction, OfficeOption> {
  return {
    book: officeOption("book", facts),
    move: officeOption("move", facts),
    cancel_appointment: officeOption("cancel_appointment", facts),
    cancel_job: officeOption("cancel_job", facts),
  };
}

/** Whether a fresh booking link may be offered after cancelling an appointment. */
export function canReinvite(facts: OfficeJobFacts): { ok: boolean; reason?: string } {
  const external = externalRefusal(facts.appointmentSource);
  if (external) return { ok: false, reason: external };
  if (!facts.hasTenant) return { ok: false, reason: "There is no tenant on file." };
  if (!facts.tenantHasEmail) return { ok: false, reason: "The tenant has no email address on file." };
  if (facts.invitationPending) return { ok: false, reason: "An invitation is already queued." };
  return { ok: true };
}
