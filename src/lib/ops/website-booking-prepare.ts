/**
 * One website booking, made ready for a person to review. Pure.
 *
 * It works out the exact record the normal booking path would have written,
 * and separately lists what a person still has to confirm. It writes nothing.
 * `website-booking-add.ts` records it, once a person has answered.
 *
 * Certificate, invoice, payment, engineer and "did the visit happen" are never
 * in the draft. The calendar does not know them, so nor does this.
 */

import { calculatePrice } from "../booking/pricing";
import { productFor } from "../booking/products";
import type { PersistBookingInput } from "../jobs/persist-booking";
import type { PlannedBooking } from "./website-booking-plan";

export type PreparedBooking = {
  /** The record that would be written once the confirmations are given. Null when it must not be written. */
  draft: PersistBookingInput | null;
  /** Why it cannot go further. Empty when it can. */
  blocked: string[];
  /** Things a person must check. Never contains a customer's details. */
  confirm: string[];
};

const dash = (value: string) => (["", "not given", "name not given", "no number"].includes(value.trim()) ? null : value.trim());

/**
 * House and street, guessed only where the line starts with a number. The
 * website stored them joined, so even a good guess is put to a person.
 */
export function splitAddress(address: string, postcode: string): { houseOrName: string; street: string; town: string | null; certain: boolean } {
  const parts = address.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.at(-1)?.replace(/\s/g, "").toUpperCase() === postcode.replace(/\s/g, "")) parts.pop();
  const town = parts.length > 1 ? parts.pop()! : null;
  const first = parts.join(", ");
  const numbered = /^(\d+[A-Za-z]?)\s+(\D.*)$/.exec(first);
  return numbered ? { houseOrName: numbered[1]!, street: numbered[2]!, town, certain: true } : { houseOrName: first, street: "", town, certain: false };
}

export function prepareWebsiteBooking(planned: PlannedBooking, now: Date): PreparedBooking {
  const { booking: b, decision, reasons } = planned;
  const stop = (why: string): PreparedBooking => ({ draft: null, blocked: [why, ...reasons], confirm: [] });
  if (decision === "recorded" || decision === "recorded_differs") return stop("It is already recorded.");
  if (decision === "marked_test") return stop("It is marked as a test. Restore it on the website bookings list before adding it.");
  if (decision === "cancelled") return stop("It was cancelled.");
  if (decision === "possible_duplicate") return stop("It may already be recorded under another reference.");
  if (decision === "incomplete") return stop("The calendar entry is missing something.");
  if (!b.productId || !b.start || !b.end || !b.address || !b.postcode || !b.customerName || !b.phone || !b.email || !b.customerType || b.pricePence === null) return stop("The calendar entry is missing something.");

  const product = productFor(b.productId);
  const price = calculatePrice(b.applianceCount ?? 1, b.productId);
  const minutes = Math.round((b.end.getTime() - b.start.getTime()) / 60_000);
  const where = splitAddress(b.address, b.postcode);
  const [tenantName, tenantPhone] = b.tenant ? b.tenant.split(" — ").map(dash) : [null, null];

  // The recording code explains the total from the price list, so a total the list does not give cannot be recorded faithfully.
  if (price.total * 100 !== b.pricePence) return stop("The agreed price is not what the price list gives for this service and number of appliances.");

  const confirm = [
    where.certain ? "House number, street and town are split correctly" : "Which part of the address is the house and which is the street",
    b.start < now ? "Whether the visit happened, when it finished and who attended" : "Whether the appointment still stands",
  ];
  if (product.appliancePricing && b.applianceCount === null) confirm.push("How many appliances there are");
  if (minutes !== product.durationMinutes) confirm.push("Why the appointment length differs from the usual one");
  if (b.customerType !== "homeowner" && !b.tenant) confirm.push("Whether anybody else needs to be contacted for access");

  return {
    blocked: [],
    confirm,
    draft: {
      reference: b.reference,
      idempotencyKey: `website-calendar:${b.eventId}`,
      calendarEventId: b.eventId,
      customerType: b.customerType.replace("_", "-") as PersistBookingInput["customerType"],
      fullName: b.customerName,
      email: b.email,
      phone: b.phone,
      houseOrName: where.houseOrName,
      street: where.street,
      town: where.town,
      postcode: b.postcode,
      accessNotes: b.accessNotes,
      tenantName: tenantName ?? null,
      tenantPhone: tenantPhone ?? null,
      productId: b.productId,
      applianceCount: product.appliancePricing ? b.applianceCount : null,
      extraAppliances: price.extraAppliances,
      extraAppliancePrice: product.extraAppliancePrice,
      priceTotal: price.total,
      appointmentStart: b.start,
      appointmentEnd: b.end,
      durationMinutes: minutes,
    },
  };
}
