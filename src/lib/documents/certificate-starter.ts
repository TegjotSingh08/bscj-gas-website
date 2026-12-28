import { isoDateInZone } from "../booking/time";
import { nextDueDate } from "../compliance/renewal";
import type { CertificateDraftFields } from "./certificate-draft-fields";
import { isoToUk, setFlueType, ukToIso } from "./certificate-editor";

/**
 * What a new gas safety record starts with, so the engineer types only what they
 * found. Owner's rules, 28 December 2026, from how past certificates were filled in.
 *
 * **Facts and usual descriptions are filled in. Results are not.** The number, dates,
 * addresses and names come from the job; an appliance starts with where that kind
 * usually is and how it is usually flued. Whether anything is safe, passed or was
 * inspected is never here: the engineer says so, with one tap when it is all fine
 * (`allPassed`, `ALL_SATISFACTORY`), and a reading is always typed.
 *
 * These are used only when a record is first opened. A saved draft is never touched.
 */

export type StarterFacts = {
  reference: string;
  appointmentStart: Date | null;
  workStartedAt: Date | null;
  property: { address: string | undefined; postcode: string | undefined };
  /** The customer's own address, when they have given one. */
  customerAddressLines: unknown;
  customerPostcode: string | null;
  engineerName: string | undefined;
  /** Whoever lives there, or the customer. */
  occupierName: string | undefined;
  /** False when nobody can be assumed to have been there to take it. */
  someoneThere: boolean;
};

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** The next inspection date the renewal rule gives, as printed on the record. "" for no real date. */
export function nextInspectionFor(ukDate: string): string {
  return isoToUk(nextDueDate(ukToIso(ukDate)) ?? "");
}

export function starterFields(facts: StarterFacts, timeZone: string): CertificateDraftFields {
  const fields: CertificateDraftFields = {};
  const set = (id: string, value: string | undefined) => {
    if (value?.trim()) fields[id] = value.trim();
  };

  set("certNo", facts.reference);
  // The day it was booked for. The visit is sometimes started on the phone a day late.
  const day = facts.appointmentStart ?? facts.workStartedAt;
  if (day) {
    const inspected = isoToUk(isoDateInZone(day, timeZone));
    set("sigDate", inspected);
    set("nextInspection", nextInspectionFor(inspected));
  }

  // Their own address if there is one, whole. Never half of one and half of the other.
  const own = Array.isArray(facts.customerAddressLines) ? facts.customerAddressLines.map(text).filter(Boolean).join("\n") : "";
  set("landlordAddress", own || facts.property.address);
  set("landlordPostcode", own ? (facts.customerPostcode ?? "") : facts.property.postcode);

  set("issuedPrintName", facts.engineerName);
  if (facts.someoneThere) set("receivedPrintName", facts.occupierName);
  return fields;
}

// ---------------------------------------------------------------------------
// Appliances
// ---------------------------------------------------------------------------

export type ApplianceKind = "boiler" | "hob" | "cooker" | "fire" | "other";

type Preset = { label: string; type: string; location: string; flueType: string };

const PRESETS: Readonly<Record<ApplianceKind, Preset>> = {
  boiler: { label: "Boiler", type: "Boiler", location: "Kitchen", flueType: "RS" },
  hob: { label: "Gas hob", type: "Gas Hob", location: "Kitchen", flueType: "FL" },
  cooker: { label: "Gas cooker", type: "Gas Cooker", location: "Kitchen", flueType: "FL" },
  fire: { label: "Gas fire", type: "Gas Fire", location: "Living Room", flueType: "" },
  other: { label: "Something else", type: "", location: "", flueType: "" },
};

export const APPLIANCE_KINDS = Object.entries(PRESETS).map(([kind, { label }]) => ({ kind: kind as ApplianceKind, label }));

const key = (row: number, column: string) => `app_${row}_${column}`;
const FLUELESS = "FL";

/** A new appliance on an empty row. A flueless one has nothing to test, so its two flue answers are N/A. */
export function addAppliance(fields: CertificateDraftFields, row: number, kind: ApplianceKind, includesService: boolean): CertificateDraftFields {
  const preset = PRESETS[kind];
  const values: Record<string, string> = {
    location: preset.location,
    type: preset.type,
    flueType: preset.flueType,
    landlordsAppliance: "Landlord",
    serviced: kind === "boiler" && includesService ? "Yes" : "No",
    ...(preset.flueType === FLUELESS ? { visualFlue: "N/A", fluePerformance: "N/A" } : {}),
  };
  const next = { ...fields };
  for (const [column, value] of Object.entries(values)) next[key(row, column)] = value;
  return next;
}

/**
 * Picking a flue type on the form. Flueless means the performance test is N/A as well,
 * and changing to a flued type takes that supplied N/A back, so it has to be answered.
 */
export function chooseFlue(fields: CertificateDraftFields, row: number, value: string): CertificateDraftFields {
  const next = setFlueType(fields, row, value);
  const id = key(row, "fluePerformance");
  const was = (fields[key(row, "flueType")] ?? "").trim().toUpperCase() === FLUELESS;
  const is = value.trim().toUpperCase() === FLUELESS;
  if (is && !(next[id] ?? "")) return { ...next, [id]: "N/A" };
  if (was && !is && next[id] === "N/A") return { ...next, [id]: "" };
  return next;
}

/** The engineer's one tap: inspected, everything passed, safe to use. Replaces any earlier answer on this appliance. */
export function allPassed(fields: CertificateDraftFields, row: number): CertificateDraftFields {
  const flueless = (fields[key(row, "flueType")] ?? "").trim().toUpperCase() === FLUELESS;
  const flue = flueless ? "N/A" : "Yes";
  return {
    ...fields,
    [key(row, "inspected")]: "Yes",
    [key(row, "safetyDevice")]: "Yes",
    [key(row, "ventilation")]: "Yes",
    [key(row, "visualFlue")]: flue,
    [key(row, "fluePerformance")]: flue,
    [key(row, "safeToUse")]: "Yes",
    [key(row, "inspectedReason")]: "",
    [key(row, "unsafeReason")]: "",
  };
}

/** The engineer's one tap for the six checks on the installation. */
export const ALL_SATISFACTORY: Readonly<Record<string, string>> = { coFitted: "yes", coTested: "yes", chkEmergency: "yes", chkTightness: "yes", chkPipework: "yes", chkBonding: "yes" };

/** Offered while typing. Anything else can be typed. */
export const MAKES: Readonly<Record<"boiler" | "cooking" | "other", readonly string[]>> = {
  boiler: ["Alpha", "Ariston", "Baxi", "Ferroli", "Glow-worm", "Ideal", "Intergas", "Main", "Potterton", "Ravenheat", "Vaillant", "Viessmann", "Vokera", "Worcester Bosch"],
  cooking: ["AEG", "Beko", "Belling", "Bosch", "CDA", "Cookworks", "Flavel", "Hotpoint", "Indesit", "Leisure", "Neff", "New World", "Rangemaster", "Smeg", "Stoves", "Zanussi"],
  other: [],
};
export const LOCATIONS = ["Airing Cupboard", "Bathroom", "Bedroom", "Garage", "Hallway", "Kitchen", "Living Room", "Loft", "Under Stairs", "Utility Room"] as const;

export function makesFor(type: string): readonly string[] {
  if (/\bboiler\b/i.test(type)) return MAKES.boiler;
  return /\b(hob|cooker|oven|range)\b/i.test(type) ? MAKES.cooking : MAKES.other;
}
