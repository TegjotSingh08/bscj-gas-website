import {
  applianceGaps,
  applianceName,
  applyFlueRules,
  CERTIFICATE_DRAFT_APPLIANCE_COLUMNS,
  CERTIFICATE_DRAFT_APPLIANCE_ROWS,
  CERTIFICATE_OUTCOME_FIELDS,
  describeIncompleteDraft,
  OUTCOME_LABELS as SERVER_OUTCOME_LABELS,
  type CertificateDraftFields,
} from "./certificate-draft-fields";

/**
 * The phone certificate editor's rules, with no React and no network.
 *
 * The editor edits the **same draft** the generator sheet does — the same field
 * ids, the same server record, the same revision check, signatures and
 * submission route. Nothing here invents a second format: it decides how to
 * group those fields into steps, how a person's typing becomes a field value,
 * and, crucially, *which field a problem belongs to* so the screen can take the
 * engineer straight to it.
 *
 * Three promises are kept in this file:
 *  - **No result is assumed.** Whether an appliance was inspected, passed or is
 *    safe, the six outcomes and every reading start blank. Known facts and usual
 *    descriptions are filled in for a new record: see `certificate-starter.ts`.
 *  - **Conditional questions never lose required information.** A question that
 *    is not applicable is answered "N/A" and shown as such, not silently hidden
 *    and left empty. "N/A" is the engineer's choice, with one owner rule: a
 *    flueless (FL) appliance has N/A for the visual flue condition.
 *  - **The server's rule is the rule.** `reviewIssues` returns, with a
 *    `serverLabel`, exactly what `describeIncompleteDraft` would refuse; a test
 *    holds the two together. Extra items are advisory and never block.
 */

export type StepId = "details" | "appliances" | "checks" | "sign" | "review";

export const EDITOR_STEPS: readonly { id: StepId; label: string }[] = [
  { id: "details", label: "Details" },
  { id: "appliances", label: "Appliances" },
  { id: "checks", label: "Checks" },
  { id: "sign", label: "Sign" },
  { id: "review", label: "Review" },
];

export const MAX_APPLIANCES = CERTIFICATE_DRAFT_APPLIANCE_ROWS;

/** The per-appliance fields the engineer answers with a choice rather than typing. */
export const APPLIANCE_CHOICES = {
  landlordsAppliance: ["Landlord", "Tenant"],
  inspected: ["Yes", "No"],
  safetyDevice: ["Yes", "No", "N/A"],
  ventilation: ["Yes", "No", "N/A"],
  visualFlue: ["Yes", "No", "N/A"],
  fluePerformance: ["Yes", "No", "N/A"],
  serviced: ["Yes", "No", "N/A"],
  safeToUse: ["Yes", "No"],
} as const;

/** The checks an appliance has to answer for its row to be complete. */
export const APPLIANCE_CHECK_KEYS = [
  "inspected",
  "safetyDevice",
  "ventilation",
  "visualFlue",
  "fluePerformance",
  "serviced",
  "safeToUse",
] as const;

/** Readings: typed, numeric, never judged. */
export const READING_KEYS = [
  "operatingPressure",
  "heatInput",
  "highRatio",
  "highCO",
  "highCO2",
  "lowRatio",
  "lowCO",
  "lowCO2",
] as const;

export const OUTCOME_CHOICES = [
  { value: "yes", label: "Satisfactory" },
  { value: "no", label: "Not satisfactory" },
] as const;

export const OUTCOME_LABELS: Readonly<Record<string, string>> = {
  coFitted: "CO alarm(s) fitted",
  coTested: "CO alarm(s) tested and satisfactory",
  chkEmergency: "Emergency control accessible",
  chkTightness: "Gas tightness satisfactory",
  chkPipework: "Gas installation pipework visual inspection satisfactory",
  chkBonding: "Equipotential bonding",
};

const key = (row: number, column: string) => `app_${row}_${column}`;

// ---------------------------------------------------------------------------
// Merging what the job knows with what the engineer has typed
// ---------------------------------------------------------------------------

/**
 * The job's prefill under the stored draft, exactly as the generator does it:
 * a key the draft holds (even an empty one) wins; a key it does not hold takes
 * the job's value. So reopening never replaces anything the engineer entered.
 */
export function mergeFields(
  prefill: CertificateDraftFields | undefined,
  draft: CertificateDraftFields | undefined,
): CertificateDraftFields {
  return { ...(prefill ?? {}), ...(draft ?? {}) };
}

// ---------------------------------------------------------------------------
// Appliances: one at a time
// ---------------------------------------------------------------------------

function rowHasAnything(fields: CertificateDraftFields, row: number): boolean {
  return CERTIFICATE_DRAFT_APPLIANCE_COLUMNS.some((column) => (fields[key(row, column)] ?? "").trim() !== "");
}

/** The appliance rows (1-based) that carry anything, in order. */
export function usedApplianceRows(fields: CertificateDraftFields): number[] {
  const rows: number[] = [];
  for (let row = 1; row <= MAX_APPLIANCES; row += 1) if (rowHasAnything(fields, row)) rows.push(row);
  return rows;
}

/**
 * The next free row, or null when all six are used. A row counts as free only
 * when every one of its columns is empty, so adding never overwrites a reading.
 */
export function nextFreeRow(fields: CertificateDraftFields): number | null {
  for (let row = 1; row <= MAX_APPLIANCES; row += 1) if (!rowHasAnything(fields, row)) return row;
  return null;
}

/**
 * Removes an appliance and closes the gap: later appliances move up so the
 * sheet has no empty row in the middle. Every column of the last row is
 * emptied. Pure; the caller saves.
 */
export function removeAppliance(fields: CertificateDraftFields, row: number): CertificateDraftFields {
  const next: CertificateDraftFields = { ...fields };
  for (let r = row; r <= MAX_APPLIANCES; r += 1) {
    for (const column of CERTIFICATE_DRAFT_APPLIANCE_COLUMNS) {
      next[key(r, column)] = r < MAX_APPLIANCES ? (fields[key(r + 1, column)] ?? "") : "";
    }
  }
  return next;
}

/**
 * Sets an appliance's flue type, applying the flueless rule: FL supplies N/A for the visual condition of flue and
 * termination; changing away from FL removes that supplied answer. Flue performance is never changed.
 */
export function setFlueType(fields: CertificateDraftFields, row: number, value: string): CertificateDraftFields {
  return applyFlueRules({ ...fields, [key(row, "flueType")]: value }, fields);
}

/** A short name for an appliance in a list: what the engineer typed, never a guess. */
export function applianceTitle(fields: CertificateDraftFields, row: number): string {
  const location = (fields[key(row, "location")] ?? "").trim();
  const type = (fields[key(row, "type")] ?? "").trim();
  const make = (fields[key(row, "make")] ?? "").trim();
  const parts = [type, make].filter(Boolean).join(" · ");
  if (location && parts) return `${location} — ${parts}`;
  return location || parts || `Appliance ${row}`;
}

// ---------------------------------------------------------------------------
// Typing into fields
// ---------------------------------------------------------------------------

/**
 * A reading must look like a number if it is given: digits, one decimal point.
 * Nothing is "too high" or "too low" here: that is a judgement for the engineer
 * and the office. One typed in the wrong box is asked about by `swappedReading`. Blank is fine. Returns a message, or null.
 */
export function readingIssue(value: string): string | null {
  const text = value.trim();
  if (text === "") return null;
  if (!/^\d+(\.\d+)?$/.test(text)) return "Enter a number, for example 12.5";
  return null;
}

/**
 * A combustion reading that can only be another box's: a ratio of 1 or more, or CO₂
 * above 20%. This has happened on a real certificate, with the columns one out.
 * It asks. It never blocks, and it has no view on whether a reading is good.
 */
export function swappedReading(column: string, value: string): string | null {
  const number = /^\d+(\.\d+)?$/.test(value.trim()) ? Number(value) : null;
  if (number === null) return null;
  if (/^(high|low)Ratio$/.test(column) && number >= 1) return "A ratio is a very small number, such as 0.0008. Is this the CO reading?";
  if (/^(high|low)CO2$/.test(column) && number > 20) return "CO₂ is a percentage, such as 9.2. Is this the CO reading?";
  if (/^(high|low)CO$/.test(column) && number > 0 && number < 0.1) return "CO is in ppm, such as 45. Is this the ratio?";
  return null;
}

/** Which keyboard a field wants on a phone. */
export function inputModeFor(field: string): "decimal" | "numeric" | "tel" | "text" {
  if (READING_KEYS.some((reading) => field.endsWith(`_${reading}`))) return "decimal";
  if (field === "instTel" || field === "jobTel" || field === "landlordTel") return "tel";
  return "text";
}

/** `2026-11-03` → `03/11/2026`; anything else → "". */
export function isoToUk(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  return match ? `${match[3]}/${match[2]}/${match[1]}` : "";
}

/** `03/11/2026` → `2026-11-03` (for a date input), or "" when it is not a real date. */
export function ukToIso(uk: string): string {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(uk.trim());
  if (!match) return "";
  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return "";
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

// ---------------------------------------------------------------------------
// What is wrong, and where
// ---------------------------------------------------------------------------

export type Issue = {
  /** A stable id for the item. */
  id: string;
  message: string;
  /** The step that holds it. */
  step: StepId;
  /** The input to focus: a field id, or `sig:issued`. */
  target: string;
  /** Blocks submission. Advisory items never do. */
  blocking: boolean;
  /** For a blocking item the server also checks, the text `describeIncompleteDraft` uses. */
  serverLabel?: string;
};

export type SignatureState = { issued: boolean; received: boolean };

/**
 * Everything that stands between this draft and the office, in the order a
 * person would fix it, each pointing at the field that fixes it.
 *
 * Blocking items are exactly the server's completeness rule plus the engineer's
 * own signature (which the server also demands). Advisory items — a blank
 * landlord address, a reading that is not a
 * number, whether anyone received the certificate — are shown but never stop a
 * submission the server would accept: the engineer remains the authority on
 * their own record.
 */
export function reviewIssues(
  fields: CertificateDraftFields,
  signatures: SignatureState,
): Issue[] {
  const issues: Issue[] = [];
  const has = (id: string) => (fields[id] ?? "").trim() !== "";

  const blocking = (id: string, message: string, step: StepId, target: string, serverLabel: string) =>
    issues.push({ id, message, step, target, blocking: true, serverLabel });

  if (!has("certNo")) blocking("certNo", "Enter the certificate number.", "details", "certNo", "Certificate number");
  if (!has("instEngineer")) blocking("instEngineer", "Check the engineer's name.", "details", "instEngineer", "Engineer name");
  if (!has("jobAddress")) blocking("jobAddress", "Check the property address.", "details", "jobAddress", "Property address");
  if (!has("sigDate")) blocking("sigDate", "Enter the inspection date.", "details", "sigDate", "Inspection date");
  if (usedApplianceRows(fields).length === 0) {
    blocking("appliance", "Add at least one appliance.", "appliances", "add-appliance", "At least one appliance row");
  }
  for (const id of CERTIFICATE_OUTCOME_FIELDS) {
    if (!has(id)) {
      blocking(id, `Answer: ${OUTCOME_LABELS[id]}`, "checks", id, `Safety outcome: ${SERVER_OUTCOME_LABELS[id] ?? id}`);
    }
  }
  if (!has("issuedPrintName")) {
    blocking("issuedPrintName", "Print your name under “Issued by”.", "sign", "issuedPrintName", "Issued by (print name)");
  }
  if (!signatures.issued) {
    issues.push({ id: "sig-issued", message: "Sign the certificate (“Issued by”).", step: "sign", target: "sig:issued", blocking: true });
  }

  // The appliance rules: the same list the server applies.
  for (const gap of applianceGaps(fields)) {
    const label = applianceName(fields, gap.row);
    issues.push({
      id: `app-${gap.row}-${gap.column}`,
      message: `${label}: ${gap.ask}`,
      step: "appliances",
      target: key(gap.row, gap.column),
      blocking: true,
      serverLabel: `${label}: ${gap.label}`,
    });
  }

  // Advisory.
  for (const row of usedApplianceRows(fields)) {
    const name = applianceTitle(fields, row);
    if ((fields[key(row, "safeToUse")] ?? "").trim() === "No" && !has("defects") && !has("labelsIssued")) {
      issues.push({
        id: `unsafe-notice-${row}`,
        message: `${name} is recorded as not safe to use: check the defects and the warning notice fields on the Checks step. A note here does not replace your unsafe-situation procedure.`,
        step: "checks",
        target: "defects",
        blocking: false,
      });
    }
    for (const reading of READING_KEYS) {
      const value = fields[key(row, reading)] ?? "";
      const problem = readingIssue(value) ?? swappedReading(reading, value);
      if (problem) {
        issues.push({ id: `reading-${row}-${reading}`, message: `${name}: ${problem}`, step: "appliances", target: key(row, reading), blocking: false });
      }
    }
    if (!(fields[key(row, "location")] ?? "").trim() || !(fields[key(row, "type")] ?? "").trim()) {
      issues.push({ id: `identity-${row}`, message: `${name}: add its location and type.`, step: "appliances", target: key(row, "location"), blocking: false });
    }
  }
  if (!has("landlordAddress") || !has("landlordPostcode")) {
    issues.push({
      id: "landlord-address",
      message: has("landlordAddress")
        ? "The landlord's postcode is blank. Type it if you have it, or submit as it stands."
        : "The landlord's address is blank. Type it if you have it. You can still submit, but the office cannot release the certificate without it.",
      step: "details",
      target: has("landlordAddress") ? "landlordPostcode" : "landlordAddress",
      blocking: false,
    });
  }
  if (!has("receivedPrintName") && !signatures.received) {
    issues.push({
      id: "received",
      message: "Nobody is recorded as receiving the certificate. That is fine if nobody was present; say so on the Sign step.",
      step: "sign",
      target: "receivedChoice",
      blocking: false,
    });
  }
  return issues;
}

/** The blocking items only. */
export function blockingIssues(issues: readonly Issue[]): Issue[] {
  return issues.filter((issue) => issue.blocking);
}

/** The first problem, so "Submit" can take the engineer to it. */
export function firstBlocking(issues: readonly Issue[]): Issue | null {
  return blockingIssues(issues)[0] ?? null;
}

/**
 * The labels the server would report, from this module's own findings: used by a
 * test to prove the two rules cannot drift apart.
 */
export function serverLabelsFrom(issues: readonly Issue[]): string[] {
  return issues.flatMap((issue) => (issue.serverLabel ? [issue.serverLabel] : []));
}

/** Re-exported so a test (and nothing else) can compare against the server's rule. */
export const serverRule = describeIncompleteDraft;
