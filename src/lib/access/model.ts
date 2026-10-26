/**
 * Access to a property for a visit: what is asked, what is required, what is shown.
 *
 * Pure and dependency-free. Three separate ideas are kept apart on purpose:
 *
 * - **Occupancy** — whether somebody lives there. Declared by the agency; a
 *   missing tenant record never implies `vacant`.
 * - **Access method** — how BSCJ gets in. Chosen per job; the questions asked
 *   depend on it and nothing else.
 * - **Permission to enter** — never inferred. For an occupied or unconfirmed
 *   property, a method that does not involve speaking to a person needs the
 *   agency to confirm the occupier has agreed to, or been given notice of, entry.
 */

export const OCCUPANCY_VALUES = ["occupied", "vacant", "unconfirmed"] as const;
export type Occupancy = (typeof OCCUPANCY_VALUES)[number];

export const ACCESS_METHODS = [
  "arrange_with_person",
  "collect_keys",
  "key_safe",
  "keys_held_by_bscj",
] as const;
export type AccessMethod = (typeof ACCESS_METHODS)[number];

export const METHOD_LABELS: Readonly<Record<AccessMethod, string>> = {
  arrange_with_person: "Arrange with a person",
  collect_keys: "Collect keys",
  key_safe: "Key safe at the property",
  keys_held_by_bscj: "BSCJ already holds the keys",
};

export const OCCUPANCY_LABELS: Readonly<Record<Occupancy, string>> = {
  occupied: "Occupied",
  vacant: "Vacant",
  unconfirmed: "Not confirmed",
};

/** What the form (or any caller) may supply. Everything is optional text; validation decides. */
export type AccessInput = {
  occupancy?: unknown;
  method?: unknown;
  occupierEntryConfirmed?: unknown;
  contactName?: unknown;
  contactPhone?: unknown;
  collectionAddress?: unknown;
  keyReference?: unknown;
  collectionHours?: unknown;
  /** ISO instants. */
  collectionWindowStart?: unknown;
  collectionWindowEnd?: unknown;
  returnInstructions?: unknown;
  accessHours?: unknown;
  safeLocation?: unknown;
  safeCode?: unknown;
  safeInstructions?: unknown;
  notes?: unknown;
};

export type ValidAccess = {
  occupancy: Occupancy;
  method: AccessMethod;
  occupierEntryConfirmed: boolean;
  contactName: string | null;
  contactPhone: string | null;
  collectionAddress: string | null;
  keyReference: string | null;
  collectionHours: string | null;
  collectionWindowStart: Date | null;
  collectionWindowEnd: Date | null;
  returnInstructions: string | null;
  accessHours: string | null;
  safe: { location: string; code: string; instructions: string | null } | null;
  notes: string | null;
};

export type AccessValidation =
  | { ok: true; value: ValidAccess }
  | { ok: false; errors: Record<string, string> };

const LIMITS = { short: 160, medium: 300, long: 1000 };

/** Trims, drops control characters, and turns empty into null. */
export function tidy(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
  return text === "" ? null : text.slice(0, max);
}

function phoneOk(value: string): boolean {
  const digits = value.replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15;
}

function instant(value: unknown): Date | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export const MAX_WINDOW_DAYS_AHEAD = 60;

/**
 * Checks an access request and keeps only what its method needs.
 *
 * A field belonging to another method is *dropped*, not rejected, so changing
 * the choice in a form cannot leave stale data behind (a key-safe code left over
 * from a previous selection is never stored under "collect keys").
 */
export function validateAccess(input: AccessInput, now: Date = new Date()): AccessValidation {
  const errors: Record<string, string> = {};

  const occupancy = (OCCUPANCY_VALUES as readonly unknown[]).includes(input.occupancy)
    ? (input.occupancy as Occupancy)
    : null;
  if (!occupancy) errors.occupancy = "Say whether the property is occupied, vacant or not confirmed.";

  const method = (ACCESS_METHODS as readonly unknown[]).includes(input.method)
    ? (input.method as AccessMethod)
    : null;
  if (!method) errors.method = "Choose how we should get in.";

  const confirmed = input.occupierEntryConfirmed === true || input.occupierEntryConfirmed === "yes" || input.occupierEntryConfirmed === "on";

  const out: ValidAccess = {
    occupancy: occupancy ?? "unconfirmed",
    method: method ?? "arrange_with_person",
    occupierEntryConfirmed: false,
    contactName: null,
    contactPhone: null,
    collectionAddress: null,
    keyReference: null,
    collectionHours: null,
    collectionWindowStart: null,
    collectionWindowEnd: null,
    returnInstructions: null,
    accessHours: null,
    safe: null,
    notes: tidy(input.notes, LIMITS.long),
  };
  if (!occupancy || !method) return { ok: false, errors };

  // Permission to enter is never implied. Vacant needs nothing; anything else,
  // for a method that does not involve speaking to a person, needs it said.
  if (method !== "arrange_with_person" && occupancy !== "vacant") {
    if (!confirmed) {
      errors.occupierEntryConfirmed =
        "This property is not confirmed as vacant. Confirm that the occupier has agreed to, or been given notice of, entry without them.";
    }
    out.occupierEntryConfirmed = confirmed;
  } else {
    out.occupierEntryConfirmed = confirmed || occupancy === "vacant";
  }

  out.accessHours = tidy(input.accessHours, LIMITS.medium);

  if (method === "arrange_with_person") {
    out.contactName = tidy(input.contactName, LIMITS.short);
    out.contactPhone = tidy(input.contactPhone, 40);
    if (!out.contactName) errors.contactName = "Who should we arrange the visit with?";
    if (!out.contactPhone) errors.contactPhone = "Add a phone number for them.";
    else if (!phoneOk(out.contactPhone)) errors.contactPhone = "That does not look like a phone number.";
  }

  if (method === "collect_keys") {
    out.collectionAddress = tidy(input.collectionAddress, LIMITS.medium);
    out.contactName = tidy(input.contactName, LIMITS.short);
    out.contactPhone = tidy(input.contactPhone, 40);
    out.keyReference = tidy(input.keyReference, LIMITS.short);
    out.collectionHours = tidy(input.collectionHours, LIMITS.medium);
    out.returnInstructions = tidy(input.returnInstructions, LIMITS.medium);
    const start = instant(input.collectionWindowStart);
    const end = instant(input.collectionWindowEnd);

    if (!out.collectionAddress) errors.collectionAddress = "Where are the keys collected from?";
    if (!out.contactPhone) errors.contactPhone = "Add a phone number for the key holder.";
    else if (!phoneOk(out.contactPhone)) errors.contactPhone = "That does not look like a phone number.";
    if (!out.returnInstructions) errors.returnInstructions = "Say where the keys should be returned.";

    const anyWindow = Boolean(input.collectionWindowStart) || Boolean(input.collectionWindowEnd);
    if (anyWindow) {
      if (!start || !end) errors.collectionWindowStart = "Give both a start and an end for the collection window.";
      else if (end <= start) errors.collectionWindowEnd = "The window must end after it starts.";
      else if (start < now) errors.collectionWindowStart = "A requested window cannot start in the past.";
      else if (start.getTime() - now.getTime() > MAX_WINDOW_DAYS_AHEAD * 86_400_000) {
        errors.collectionWindowStart = `Choose a window within the next ${MAX_WINDOW_DAYS_AHEAD} days.`;
      } else {
        out.collectionWindowStart = start;
        out.collectionWindowEnd = end;
      }
    }
    if (!out.collectionHours && !anyWindow) {
      errors.collectionHours = "Give the holder's opening hours, or a collection window you would like.";
    }
  }

  if (method === "key_safe") {
    const location = tidy(input.safeLocation, LIMITS.medium);
    const code = tidy(input.safeCode, 40);
    const instructions = tidy(input.safeInstructions, LIMITS.medium);
    if (!location) errors.safeLocation = "Where is the key safe?";
    if (!code) errors.safeCode = "Enter the key safe code.";
    if (location && code) out.safe = { location, code, instructions };
  }

  if (method === "keys_held_by_bscj") {
    out.keyReference = tidy(input.keyReference, LIMITS.short);
  }

  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, value: out };
}

/** What a viewer is allowed to see of an arrangement. */
export type AccessViewer = "office" | "assigned_engineer" | "agency";

/**
 * The lines describing an arrangement, **never including the key-safe secret**.
 * Safe for the agency, an email body or a log line. (The secret is added only by
 * the service, and only for `office` and `assigned_engineer`.)
 */
export function describeMethod(method: AccessMethod, occupancy: Occupancy): string {
  return `${OCCUPANCY_LABELS[occupancy]} · ${METHOD_LABELS[method]}`;
}

export type CollectionState = "requested" | "confirmed";

/** Wording that keeps a request apart from an arrangement. */
export function collectionWording(state: CollectionState | null): string | null {
  if (state === "requested") return "Requested — BSCJ will confirm the time";
  if (state === "confirmed") return "Confirmed by BSCJ";
  return null;
}
