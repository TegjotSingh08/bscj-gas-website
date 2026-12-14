import { business } from "@/lib/business";

/**
 * What a tenant is texted.
 *
 * Short, identifiable as BSCJ, and **never anything sensitive**: no key-safe code, no access note, no price, no landlord.
 * The secure link is the only way in, and the message says plainly that replies are not read — a one-way sender ID
 * cannot receive them, so the number to call is in the message itself.
 */
const NO_REPLY = `Replies are not read. Call or WhatsApp ${business.phoneDisplay}.`;

/** ASCII only on purpose: one non-GSM character (an ellipsis, a curly quote) turns a 160-character segment into 70 and doubles the cost. */
function short(address: string): string {
  return address.length > 40 ? `${address.slice(0, 37).trimEnd()}...` : address;
}

export function renderInvitationSms(facts: { address: string; link: string; expiresOn: string }): string {
  return `${business.name}: choose a time for your gas safety visit at ${short(facts.address)}. ${facts.link} (link expires ${facts.expiresOn}). ${NO_REPLY}`;
}

export function renderConfirmationSms(facts: { address: string; when: string }): string {
  return `${business.name}: your gas safety visit at ${short(facts.address)} is booked for ${facts.when}. To change it call or WhatsApp ${business.phoneDisplay}. Replies are not read.`;
}
