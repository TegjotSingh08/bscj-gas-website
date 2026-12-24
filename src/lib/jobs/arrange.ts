/**
 * What still has to happen before BSCJ can turn up. Pure.
 *
 * One answer per job, in words, with whose move it is. The office opened each
 * job in turn to find this out; the facts were all recorded, just nowhere
 * together. It decides nothing and changes nothing: every action it names is
 * an existing control on the job's own page.
 *
 * No chasing schedule is invented here. "Waiting on the tenant" says how long
 * it has been and leaves the judgement to a person.
 */

export const CONTACT_OUTCOMES = {
  no_answer: "Rang, no answer",
  left_message: "Left a message",
  will_reply: "Spoke to them, they will confirm a time",
  wrong_details: "Contact details are wrong",
} as const;
export type ContactOutcome = keyof typeof CONTACT_OUTCOMES;

export function isContactOutcome(value: unknown): value is ContactOutcome {
  return typeof value === "string" && Object.hasOwn(CONTACT_OUTCOMES, value);
}

export type ArrangeFacts = {
  lifecycleStatus: string;
  hasAppointment: boolean;
  /** Null when no arrangement is recorded: the tenant is being asked. */
  accessMethod: string | null;
  collectionState: string | null;
  keysCollected: boolean;
  keysReturned: boolean;
  hasTenancy: boolean;
  tenancyEnded: boolean;
  tenantEmail: boolean;
  tenantPhone: boolean;
  /** The newest invitation to the tenant, if any was queued. */
  invitation: "none" | "pending" | "sent" | "failed";
  lastContact: ContactOutcome | null;
};

export type ArrangeStep = {
  code:
    | "ask_agency_tenant_left"
    | "ask_agency_no_access"
    | "ask_agency_details"
    | "phone_tenant"
    | "invitation_failed"
    | "invitation_waiting"
    | "waiting_on_tenant"
    | "confirm_collection"
    | "book_visit"
    | "return_keys";
  /** Whose move it is. */
  owner: "office" | "tenant";
  title: string;
  next: string;
};

const WAITING = ["draft", "tenant_outreach", "awaiting_tenant"];
const FINISHED = ["completed", "cancelled"];

export function arrangeStep(f: ArrangeFacts): ArrangeStep | null {
  if (f.accessMethod === "collect_keys" && f.keysCollected && !f.keysReturned && FINISHED.includes(f.lifecycleStatus)) {
    return { code: "return_keys", owner: "office", title: "Keys still to be returned", next: "The job is closed and the keys are recorded as collected. Return them, then record it on the job." };
  }
  if (FINISHED.includes(f.lifecycleStatus)) return null;

  if (f.accessMethod === "collect_keys" && f.collectionState === "requested" && !f.keysCollected) {
    return { code: "confirm_collection", owner: "office", title: "Key collection to confirm", next: f.hasAppointment ? "The visit is booked. Confirm when the keys will be collected." : "Agree a collection time with the key holder, then book the visit." };
  }
  if (f.hasAppointment) return null;

  if (f.lifecycleStatus === "awaiting_scheduling") {
    return { code: "book_visit", owner: "office", title: "Access arranged, visit to book", next: "Book a time from the appointment controls. No tenant is being asked." };
  }
  if (!WAITING.includes(f.lifecycleStatus)) return null;

  if (f.hasTenancy && f.tenancyEnded) {
    return { code: "ask_agency_tenant_left", owner: "office", title: "The tenant has moved out", next: "Ask the agency who lives there now, or how to get in. Nothing goes to the new tenant until they say." };
  }
  if (!f.hasTenancy) {
    return { code: "ask_agency_no_access", owner: "office", title: "No tenant and no access recorded", next: "Ask the agency how to get in, then record it under access controls." };
  }
  if (f.lastContact === "wrong_details" || (!f.tenantEmail && !f.tenantPhone)) {
    return { code: "ask_agency_details", owner: "office", title: "Tenant’s contact details needed", next: "Ask the agency for a working number or email address. They can correct it in their portal." };
  }
  if (f.invitation === "failed") {
    return { code: "invitation_failed", owner: "office", title: "Invitation could not be delivered", next: f.tenantPhone ? "Phone the tenant, or correct the address and send the link again." : "Ask the agency for a phone number, or correct the address and send the link again." };
  }
  if (!f.tenantEmail || f.invitation === "none") {
    return { code: "phone_tenant", owner: "office", title: "Phone the tenant", next: f.tenantEmail ? "No invitation has been queued. Phone them, or send the link from the job." : "There is no email address, so no booking link was sent. Phone them and book the time they agree." };
  }
  if (f.invitation === "pending") {
    return { code: "invitation_waiting", owner: "office", title: "Invitation not sent yet", next: "It is queued. If it stays here, open Reconciliation to see why." };
  }
  return { code: "waiting_on_tenant", owner: "tenant", title: "Waiting for the tenant to choose", next: "They have their link. Phone them if you need it sooner." };
}
