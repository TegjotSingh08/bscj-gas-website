/**
 * The address of the work, as an invoice prints it.
 *
 * Three things can be known about it:
 *
 * - **booked**: saved on the job when the work was taken (`job.property_snapshot`);
 * - **record**: the property record as it is now;
 * - **correction**: what the office has said invoices for this job must print, with a reason.
 *
 * A monthly invoice prints the booked address; a single-job invoice prints the record as it is on the day it is
 * issued. **Either way a correction wins**, it changes neither the job's property nor what was booked, and no issued
 * invoice is ever read again from any of the three: it froze its own.
 */

export type AddressCorrection = { address: string; reason: string; setBy: string | null; setAt: string };

export const MAX_CORRECTED_ADDRESS = 200;
export const MAX_CORRECTION_REASON = 300;

const POSTCODE = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i;

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

function joined(parts: Record<string, unknown>): string | null {
  const postcode = text(parts.postcode);
  if (!postcode || (!text(parts.houseOrName) && !text(parts.street))) return null;
  return [text(parts.houseOrName), text(parts.street), text(parts.town), postcode].filter(Boolean).join(", ");
}

/** The property as it was recorded on the job when the work was taken. Null when there is not enough of it. */
export function snapshotAddress(value: unknown): string | null {
  return typeof value === "object" && value !== null ? joined(value as Record<string, unknown>) : null;
}

export function parseCorrection(value: unknown): AddressCorrection | null {
  if (typeof value !== "object" || value === null) return null;
  const raw = value as Record<string, unknown>;
  const address = text(raw.address);
  if (!address) return null;
  return { address, reason: text(raw.reason), setBy: text(raw.setBy) || null, setAt: text(raw.setAt) };
}

/** Whether two addresses name different places, ignoring case, spacing and punctuation. */
export function addressesDiffer(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return a !== b;
  const key = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  return key(a) !== key(b);
}

export type CorrectionResult =
  | { ok: true; address: string; reason: string }
  | { ok: false; errors: Record<string, string> };

/** A typed correction: one line, with a postcode, and a reason that stays on the record. */
export function validateCorrection(addressRaw: unknown, reasonRaw: unknown): CorrectionResult {
  const errors: Record<string, string> = {};
  const address = text(addressRaw)
    .split(/[\r\n]+/)
    .map((part) => part.trim().replace(/,+$/, ""))
    .filter(Boolean)
    .join(", ")
    .replace(/\s+/g, " ");
  if (address.length < 5) errors.address = "Enter the address as it should be printed.";
  else if (address.length > MAX_CORRECTED_ADDRESS) errors.address = `Keep it under ${MAX_CORRECTED_ADDRESS} characters.`;
  else if (!POSTCODE.test(address)) errors.address = "Include the full postcode.";

  const reason = text(reasonRaw);
  if (reason.length < 4) errors.reason = "Say why the recorded address is wrong.";
  else if (reason.length > MAX_CORRECTION_REASON) errors.reason = `Keep it under ${MAX_CORRECTION_REASON} characters.`;

  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, address, reason };
}
