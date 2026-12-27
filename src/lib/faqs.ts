import {
  cancellationPolicy,
  cp12,
  inspectionScope,
  sameDayMessaging,
  serviceAreaCopy,
  serviceAreas,
  serviceRadiusMiles,
} from "./business";

export type Faq = { question: string; answer: string };

/**
 * Answers must stay within what docs/business-details.md confirms, plus the
 * legal facts of the Gas Safety (Installation and Use) Regulations 1998.
 * No guarantees, timescales or claims beyond that.
 */
export const faqs: Faq[] = [
  {
    question: "What is a CP12 gas safety certificate?",
    answer:
      "CP12 is the common name for a Landlord Gas Safety Record. It is the document a Gas Safe registered engineer issues after checking that the gas appliances, pipework and flues at a property are safe to use. It lists every appliance checked and whether each one passed.",
  },
  {
    question: "Do I legally need one?",
    answer:
      "If you let out a property, yes. Under the Gas Safety (Installation and Use) Regulations 1998, landlords must have every gas appliance and flue they are responsible for checked by a Gas Safe registered engineer every 12 months, and must give tenants a copy of the record. Homeowners are not legally required to have one, though many arrange an annual check for peace of mind or when selling.",
  },
  {
    question: "How much does it cost?",
    answer: `${cp12.priceTotalDisplay} covers ${cp12.includes}. Each additional appliance is ${cp12.extraApplianceDisplay}. There is no separate call-out fee, and you pay after the work is completed, so there is nothing to pay when you book. Repairs are not part of the inspection price — if anything needs putting right we will explain it and agree the cost with you separately.`,
  },
  {
    question: "How long does the appointment take?",
    answer: `Around ${cp12.durationMinutes} minutes for a standard property. It can take a little longer if there are extra appliances or if access to the boiler or meter is awkward.`,
  },
  {
    question: "When do I get the certificate?",
    answer: `${cp12.certificateDelivery}. You do not pay extra for the digital copy.`,
  },
  {
    question: "What happens if an appliance fails the check?",
    answer:
      "The engineer will explain exactly what the problem is and why it failed. If an appliance is unsafe it will be turned off with your permission, and you will be told what needs putting right. You are never left without an explanation of what was found.",
  },
  {
    question: "Do I still pay if something fails the inspection?",
    answer: `Yes. ${inspectionScope.chargeAppliesRegardless} ${inspectionScope.repairsExcluded} ${inspectionScope.remedialOffer} ${inspectionScope.noObligation}`,
  },
  {
    question: "Are repairs included in the £45?",
    answer: `No. ${inspectionScope.covers} ${inspectionScope.repairsExcluded} ${inspectionScope.separateInvoice} Nothing extra is ever carried out without your agreement first.`,
  },
  {
    question: "Is there a call-out fee?",
    answer: `No — there is no separate CP12 call-out charge. ${cp12.priceTotalDisplay} covers ${cp12.includes}, and each additional appliance is ${cp12.extraApplianceDisplay}. You pay nothing upfront and nothing at all until the inspection has been carried out.`,
  },
  {
    question: "Can I get a same-day appointment?",
    answer: sameDayMessaging.long,
  },
  {
    question: "Which areas do you cover?",
    answer: `${serviceAreaCopy.headline} That is a ${serviceRadiusMiles} mile radius around Wolverhampton, which currently takes in ${serviceAreas.slice(0, -1).join(", ")} and ${serviceAreas[serviceAreas.length - 1]}. It is a straight-line service radius rather than a drive time, so ${serviceAreaCopy.postcodeNote.charAt(0).toLowerCase()}${serviceAreaCopy.postcodeNote.slice(1)} If you are outside it, get in touch — we may still be able to reach you.`,
  },
  {
    question: "Does someone need to be at the property?",
    answer:
      "Yes — someone aged 18 or over needs to let the engineer in and give access to the boiler, meter and every gas appliance being checked. If your tenant will be the one letting us in, tell them the time you booked. You can give us their name and number in case we need to reach them about the visit.",
  },
  {
    question: "What if I need to cancel or move my appointment?",
    answer: `${cancellationPolicy.cancelSummary} ${cancellationPolicy.noticeRequest} ${cancellationPolicy.rescheduleSummary} Because you booked online, you also have a statutory right to cancel within 14 days of booking — the Terms & Conditions explain how that works alongside an appointment that falls inside those 14 days.`,
  },
  {
    question: "How do I pay?",
    answer: `${cp12.payment}. You will not be asked for card details to make a booking.`,
  },
  {
    question: "Is a CP12 the same as a boiler service?",
    answer:
      "No. A CP12 is a safety check — it confirms your appliances are safe to use and produces the certificate a landlord needs. A boiler service is maintenance work to keep the boiler running efficiently, such as cleaning components. They are different jobs.",
  },
];
