import { getPartsInZone, zonedTimeToUtc } from "@/lib/booking/time";
import type { AccessInput, AccessMethod, Occupancy } from "./model";
import type { JobAccessView } from "./service";

/**
 * Reads the access section of a form into the shape `validateAccess` checks.
 *
 * Shared by the agency's booking form and the office's "set access" form so the
 * two cannot drift. Nothing is trusted or defaulted here: absent fields stay
 * absent, and `validateAccess` decides what is missing.
 *
 * Collection windows arrive as `datetime-local` values (`2026-11-03T09:00`)
 * with no zone; they are what the person typed, meaning UK local time, so they
 * are converted from `Europe/London` rather than from the server's or the
 * browser's zone.
 */

const TZ = "Europe/London";

function text(form: FormData, key: string): string | undefined {
  const value = form.get(key);
  return typeof value === "string" ? value : undefined;
}

export function londonLocalToIso(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return "invalid";
  const [, y, mo, d, h, mi] = match.map(Number) as unknown as number[];
  const instant = zonedTimeToUtc({ year: y, month: mo, day: d, hour: h, minute: mi } as never, TZ);
  return Number.isNaN(instant.getTime()) ? "invalid" : instant.toISOString();
}

/** `null` when the agency chose to let the tenant on file choose a time. */
export function accessInputFromForm(form: FormData): AccessInput | null {
  const choice = text(form, "accessChoice") ?? "tenant";
  if (choice === "tenant") return null;
  return {
    occupancy: text(form, "occupancy"),
    method: choice,
    occupierEntryConfirmed: form.get("occupierEntryConfirmed") === "yes" || form.get("occupierEntryConfirmed") === "on",
    contactName: text(form, "contactName"),
    contactPhone: text(form, "contactPhone"),
    collectionAddress: text(form, "collectionAddress"),
    keyReference: text(form, "keyReference"),
    collectionHours: text(form, "collectionHours"),
    collectionWindowStart: londonLocalToIso(text(form, "collectionFrom")),
    collectionWindowEnd: londonLocalToIso(text(form, "collectionTo")),
    returnInstructions: text(form, "returnInstructions"),
    accessHours: text(form, "accessHours"),
    safeLocation: text(form, "safeLocation"),
    safeCode: text(form, "safeCode"),
    safeInstructions: text(form, "safeInstructions"),
    notes: text(form, "accessNotes"),
  };
}

/**
 * An instant as a `datetime-local` value in UK time (`2026-07-03T09:00`): the
 * inverse of `londonLocalToIso`, so a window the agency typed in local time is
 * shown to the office in the same local time, in summer as in winter.
 */
export function toLondonLocalInput(instant: Date | null): string | null {
  if (!instant) return null;
  const p = getPartsInZone(instant, TZ);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${two(p.month)}-${two(p.day)}T${two(p.hour)}:${two(p.minute)}`;
}

export type AccessInitial = {
  occupancy: Occupancy;
  occupierEntryConfirmed: boolean;
  /** Field values keyed by the form's input names. Never the key-safe location or code. */
  values: Record<string, string>;
  /** A key safe is stored: leaving its location and code blank keeps them. */
  hasStoredSecret: boolean;
};

/**
 * What an existing arrangement pre-fills when it is corrected, so a change to one
 * detail is not a re-entry of all of them. The key-safe location, code and
 * instructions are deliberately absent: an agency is never sent them back, and
 * blank means "keep what is stored" (the service enforces that, not this form).
 */
export function accessInitialFromView(view: JobAccessView | null): { choice: AccessMethod; initial: AccessInitial } | null {
  if (!view) return null;
  const values: Record<string, string> = {};
  const put = (name: string, value: string | null | undefined) => {
    if (value) values[name] = value;
  };
  put("contactName", view.contactName);
  put("contactPhone", view.contactPhone);
  put("collectionAddress", view.collectionAddress);
  put("keyReference", view.keyReference);
  put("collectionHours", view.collectionHours);
  put("collectionFrom", toLondonLocalInput(view.collectionWindowStart));
  put("collectionTo", toLondonLocalInput(view.collectionWindowEnd));
  put("returnInstructions", view.returnInstructions);
  put("accessHours", view.accessHours);
  put("accessNotes", view.notes);
  return {
    choice: view.method,
    initial: {
      occupancy: view.occupancy,
      occupierEntryConfirmed: view.occupierEntryConfirmed,
      values,
      hasStoredSecret: view.hasSecret,
    },
  };
}
