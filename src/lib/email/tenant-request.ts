import { business } from "@/lib/business";
import { formatLongDate, isoDateInZone, timeLabelInZone } from "@/lib/booking/time";
import type { RenderedEmail } from "./booking-confirmation";
import { escapeHtml } from "./escape";
import { button, detailPanel, heading, LEGAL_LINE, note, paragraph, shell } from "./theme";

/**
 * The messages around a private landlord's request. None of them goes to the
 * tenant, whose own messages are in `tenant-scheduling.ts` and never show a price.
 */

const HELP = `Questions? Call or WhatsApp ${business.phoneDisplay} and quote the reference.`;

type Panel = { label: string; value: string }[];

function build(input: { subject: string; preheader: string; title: string; before: string[]; panel: Panel; after: string[]; reference: string; action?: { label: string; href: string } }): RenderedEmail {
  const body = [
    heading(escapeHtml(input.title)),
    ...input.before.map((line) => paragraph(escapeHtml(line))),
    detailPanel(input.panel.map(({ label, value }) => ({ label, value: escapeHtml(value) }))),
    ...input.after.map((line) => paragraph(escapeHtml(line))),
    ...(input.action ? [button(input.action.label, escapeHtml(input.action.href))] : []),
  ].join("");
  const text = [
    input.title, "", ...input.before.flatMap((line) => [line, ""]),
    ...input.panel.map(({ label, value }) => `${label}: ${value}`), "",
    ...input.after.flatMap((line) => [line, ""]),
    ...(input.action ? [`${input.action.label}: ${input.action.href}`, ""] : []),
    `Reference ${input.reference}. ${HELP}`, "", LEGAL_LINE,
  ].join("\n");
  return { subject: input.subject, preheader: input.preheader, html: shell({ preheader: escapeHtml(input.preheader), body, footer: note(`Reference ${escapeHtml(input.reference)}. ${HELP}`) }), text };
}

/** To the office. No names, address or contact details: they are one sign-in away. */
export function renderRequestReceivedEmail(facts: { reference: string; productName: string; link: string | null }): RenderedEmail {
  return build({
    subject: `Request to check: ${facts.reference}`,
    preheader: "A landlord has asked us to arrange a time with their tenant.",
    title: "A landlord’s request needs checking",
    before: ["A landlord has asked us to arrange a time with their tenant. The tenant has not been contacted. That happens when you accept the request."],
    panel: [{ label: "Reference", value: facts.reference }, { label: "Service", value: facts.productName }],
    after: [],
    reference: facts.reference,
    action: facts.link ? { label: "Open the request", href: facts.link } : undefined,
  });
}

type LandlordFacts = { reference: string; address: string; postcode: string; productName: string; totalDisplay: string };
const landlordPanel = (facts: LandlordFacts): Panel => [
  { label: "Property", value: `${facts.address}, ${facts.postcode}` },
  { label: "Service", value: facts.productName },
  { label: "Total", value: facts.totalDisplay },
];

export function renderRequestAcceptedEmail(facts: LandlordFacts): RenderedEmail {
  return build({
    subject: `We are contacting your tenant: ${facts.reference}`,
    preheader: "This is not a confirmed appointment yet.",
    title: "Awaiting tenant booking",
    before: ["We have checked your request and are contacting your tenant so that they can choose a time.", "This is not a confirmed appointment yet. We will email you when a time is booked."],
    panel: landlordPanel(facts),
    after: ["The price is for you to pay, not your tenant. We do not show it to them. We cannot make your tenant choose a time or be at home, so we will tell you if we cannot reach them."],
    reference: facts.reference,
  });
}

export function renderLandlordAppointmentEmail(facts: LandlordFacts & { appointmentStart: Date; timeZone: string }): RenderedEmail {
  const when = `${formatLongDate(isoDateInZone(facts.appointmentStart, facts.timeZone), facts.timeZone)} at ${timeLabelInZone(facts.appointmentStart, facts.timeZone)}`;
  return build({
    subject: `Appointment booked for ${when}`,
    preheader: `${facts.productName} at ${facts.address}.`,
    title: "An appointment is booked",
    before: ["A time has been booked with your tenant for the visit you asked for."],
    panel: [{ label: "When", value: when }, ...landlordPanel(facts)],
    after: ["Someone aged 18 or over needs to be there to let the engineer in. If the time does not work for you, call us."],
    reference: facts.reference,
  });
}
