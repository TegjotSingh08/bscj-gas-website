/**
 * What still has to happen before BSCJ can turn up. Pure.
 *
 * One answer per job, in words, with whose move it is. The office opened each
 * job in turn to find this out; the facts were all recorded, just nowhere
 * together. It decides nothing and changes nothing: every action it names is
 * an existing control on the job's own page.
 *
 * Nothing is chased automatically. After `QUIET_DAYS` with no reply a job moves
 * to the office's own list, and what happens then is up to a person.
 */

/** Days without a reply before the office is asked to look. A working figure, for BSCJ to confirm. */
export const QUIET_DAYS = 3;

export const CONTACT_OUTCOMES = {
  sent_message: "Sent them a message",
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
  /** That contact came after the newest invitation, so it answers for one that failed. */
  contactSinceInvitation?: boolean;
  /** Whole days since the tenant was last contacted, by link or by a person. Left out where nobody has. */
  quietDays?: number;
  /** A private landlord's own request: there is no agency to ask. */
  privateRequest?: boolean;
};

export type ArrangeStep = {
  code:
    | "check_request"
    | "no_response"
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
  const them = f.privateRequest ? "the landlord" : "the agency";

  if (f.accessMethod === "collect_keys" && f.collectionState === "requested" && !f.keysCollected) {
    return { code: "confirm_collection", owner: "office", title: "Key collection to confirm", next: f.hasAppointment ? "The visit is booked. Confirm when the keys will be collected." : "Agree a collection time with the key holder, then book the visit." };
  }
  if (f.hasAppointment) return null;

  if (f.lifecycleStatus === "awaiting_scheduling") {
    return { code: "book_visit", owner: "office", title: "Access arranged, visit to book", next: "Book a time from the appointment controls. No tenant is being asked." };
  }
  if (!WAITING.includes(f.lifecycleStatus)) return null;

  if (f.privateRequest && f.lifecycleStatus === "draft") {
    return { code: "check_request", owner: "office", title: "New request to check", next: "Check that it looks genuine and is not already booked, then accept it. The tenant has not been contacted. If it is not genuine, cancel the job." };
  }

  if (f.hasTenancy && f.tenancyEnded) {
    return { code: "ask_agency_tenant_left", owner: "office", title: "The tenant has moved out", next: `Ask ${them} who lives there now, or how to get in. Nothing goes to the new tenant until they say.` };
  }
  if (!f.hasTenancy) {
    return { code: "ask_agency_no_access", owner: "office", title: "No tenant and no access recorded", next: `Ask ${them} how to get in, then record it under access controls.` };
  }
  if (f.lastContact === "wrong_details" || (!f.tenantEmail && !f.tenantPhone)) {
    return { code: "ask_agency_details", owner: "office", title: "Tenant’s contact details needed", next: `Ask ${them} for a working number or email address. ${f.privateRequest ? "Then correct it here." : "They can correct it in their portal."}` };
  }
  /* A person has just been in touch, so it is the tenant's move whatever happened to the email. */
  const spokenTo = (f.lastContact === "sent_message" || f.lastContact === "will_reply") && (f.quietDays ?? 0) < QUIET_DAYS;
  if (f.invitation === "failed" && !(spokenTo && f.contactSinceInvitation)) {
    return { code: "invitation_failed", owner: "office", title: "Invitation could not be delivered", next: f.tenantPhone ? "Phone the tenant, or correct the address and send the link again." : `Ask ${them} for a phone number, or correct the address and send the link again.` };
  }
  if (spokenTo && (!f.tenantEmail || f.invitation === "none" || f.invitation === "failed")) {
    return { code: "waiting_on_tenant", owner: "tenant", title: "Waiting for the tenant to reply", next: `${f.invitation === "failed" ? "The email could not be delivered, but you have been in touch since." : "You have been in touch."} Phone them if you need it sooner.` };
  }
  if (!f.tenantEmail || f.invitation === "none") {
    return { code: "phone_tenant", owner: "office", title: "Phone the tenant", next: f.tenantEmail ? "No invitation has been queued. Phone them, or send the link from the job." : "There is no email address, so no booking link was sent. Phone them and book the time they agree, or send them a message with a link." };
  }
  if (f.invitation === "pending") {
    return { code: "invitation_waiting", owner: "office", title: "Invitation not sent yet", next: "It is queued. If it stays here, open Reconciliation to see why." };
  }
  if ((f.quietDays ?? 0) >= QUIET_DAYS) {
    return { code: "no_response", owner: "office", title: "No reply yet", next: `It has been ${f.quietDays} days. ${f.tenantPhone ? "Phone or message the tenant." : `Send the link again, or ask ${them} for a phone number.`}` };
  }
  return { code: "waiting_on_tenant", owner: "tenant", title: "Waiting for the tenant to choose", next: "They have their link. Phone them if you need it sooner." };
}
