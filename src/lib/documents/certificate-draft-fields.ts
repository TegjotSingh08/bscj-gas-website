/**
 * Every field a connected certificate draft may carry, and nothing else.
 *
 * **Why an allow-list rather than "whatever the generator sends".** The draft
 * endpoint accepts a JSON object from a browser and stores it. Without a
 * closed list that is an authenticated arbitrary-blob store attached to a
 * job: somebody could park megabytes of anything in it, and a later reader
 * of `fields` could be handed a key it never expected. So the server decides
 * what a certificate draft consists of, the generator's own element ids are
 * that list, and anything else is dropped on the way in.
 *
 * It mirrors the ids inside `#sheet` in `vendor/cp12-generator/index.html` —
 * the same elements the generator's `saveDraft()` walks — so a draft needs no
 * translation in either direction. `certificate-draft-fields.test.ts` reads
 * the generator's markup and asserts the two agree, which is what stops this
 * drifting when a field is added to the sheet.
 *
 * Pure, dependency-free and importable from anywhere: the route, the store
 * and the tests all decide "is this a draft field?" from one place.
 */

/** The static boxes on the sheet, in the order they appear on it. */
export const CERTIFICATE_DRAFT_STATIC_FIELDS = [
  // The record itself
  "certNo",
  // Who carried it out
  "instEngineer",
  "instCompany",
  "instAddress",
  "instPostcode",
  "instTel",
  "instGasSafeReg",
  "instIdCard",
  // The property inspected
  "jobName",
  "jobAddress",
  "jobPostcode",
  "jobTel",
  // Who it is issued to
  "landlordSelect2",
  "landlordName",
  "landlordCompany",
  "landlordAddress",
  "landlordPostcode",
  "landlordTel",
  // Findings
  "defects",
  "labelsIssued",
  "coFitted",
  "coTested",
  "chkEmergency",
  "chkTightness",
  "chkPipework",
  "chkBonding",
  "nextInspection",
  "comments",
  // Signatures
  "issuedPrintName",
  "receivedPrintName",
  "sigDate",
] as const;

/** The appliance table: six rows, each with these columns. */
export const CERTIFICATE_DRAFT_APPLIANCE_ROWS = 6;

export const CERTIFICATE_DRAFT_APPLIANCE_COLUMNS = [
  "location",
  "type",
  "make",
  "model",
  "flueType",
  "landlordsAppliance",
  "inspected",
  "operatingPressure",
  "heatInput",
  "highRatio",
  "highCO",
  "highCO2",
  "lowRatio",
  "lowCO",
  "lowCO2",
  "safetyDevice",
  "ventilation",
  "visualFlue",
  "fluePerformance",
  "serviced",
  "safeToUse",
  /*
    Appliance-specific reasons. Required only when the engineer has answered
    "Inspected: No" or "Safe to use: No" for that appliance; they never replace
    the warning-notice and defect fields on the record.
  */
  "inspectedReason",
  "unsafeReason",
] as const;

/** The seven checks a row carries, in sheet order, with the words used for them. */
export const APPLIANCE_CHECKS: readonly { key: string; label: string }[] = [
  { key: "inspected", label: "Appliance inspected" },
  { key: "safetyDevice", label: "Safety device(s) correct operation" },
  { key: "ventilation", label: "Ventilation provision satisfactory" },
  { key: "visualFlue", label: "Visual condition of flue and termination" },
  { key: "fluePerformance", label: "Flue performance test" },
  { key: "serviced", label: "Appliance serviced" },
  { key: "safeToUse", label: "Appliance safe to use" },
];

/**
 * What the owner has confirmed is mandatory for a boiler that was inspected: the
 * three high-combustion measurements. Heat input, operating pressure and the low
 * combustion readings are deliberately not on this list (not requested), which is
 * not a claim that they are never technically needed.
 */
export const BOILER_REQUIRED_READINGS: readonly { key: string; label: string }[] = [
  { key: "highRatio", label: "High combustion ratio" },
  { key: "highCO", label: "High combustion CO (ppm)" },
  { key: "highCO2", label: "High combustion CO₂ (%)" },
];

/** A boiler, by what the engineer typed as its type. Anything else keeps the earlier, lighter rules. */
export function isBoilerType(type: string | undefined): boolean {
  return /\bboiler\b/i.test(type ?? "");
}

/**
 * The six safety outcomes.
 *
 * Named here as well as in the generator because the **server** refuses a
 * submission that leaves one unassessed. A browser-side check is a courtesy;
 * this is the one that decides.
 */
export const CERTIFICATE_OUTCOME_FIELDS = [
  "coFitted",
  "coTested",
  "chkEmergency",
  "chkTightness",
  "chkPipework",
  "chkBonding",
] as const;

/** Every acceptable key, built once. */
export const CERTIFICATE_DRAFT_FIELDS: readonly string[] = [
  ...CERTIFICATE_DRAFT_STATIC_FIELDS,
  ...Array.from({ length: CERTIFICATE_DRAFT_APPLIANCE_ROWS }, (_, index) =>
    CERTIFICATE_DRAFT_APPLIANCE_COLUMNS.map(
      (column) => `app_${index + 1}_${column}`,
    ),
  ).flat(),
];

const ALLOWED = new Set(CERTIFICATE_DRAFT_FIELDS);

/**
 * The longest a single field may be.
 *
 * Generous for a comments box and nowhere near enough to be useful as
 * storage. A value over it is truncated rather than refused: an engineer who
 * has typed a long note should not lose the save, and nothing on a
 * certificate needs more than this.
 */
export const CERTIFICATE_DRAFT_MAX_FIELD_LENGTH = 4_000;

export type CertificateDraftFields = Record<string, string>;

/**
 * Whatever the client sent, reduced to a draft.
 *
 * Unknown keys are dropped, non-strings are dropped, and every value is
 * length-capped. The result is safe to store and safe for any later reader to
 * assume the shape of.
 */
export function sanitiseDraftFields(input: unknown): CertificateDraftFields {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return {};
  }

  const fields: CertificateDraftFields = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!ALLOWED.has(key)) continue;
    if (typeof value !== "string") continue;
    fields[key] = value.slice(0, CERTIFICATE_DRAFT_MAX_FIELD_LENGTH);
  }
  return fields;
}

/**
 * Which safety outcomes are still unassessed.
 *
 * An empty array means every one of the six has an answer. It does **not**
 * mean they are satisfactory — what the answer should be is the engineer's
 * judgement, and nothing here has an opinion about it.
 */
export function unassessedOutcomes(
  fields: CertificateDraftFields,
): readonly string[] {
  return CERTIFICATE_OUTCOME_FIELDS.filter(
    (id) => (fields[id] ?? "").trim() === "",
  );
}

/**
 * Whether a draft has enough on it to be submitted, and what is missing.
 *
 * Deliberately narrow. It asks for the things a gas safety record is not a
 * record without — who inspected it, what was inspected, when, its number,
 * at least one appliance row, and an answer to each of the six checks. It
 * does **not** invent a criterion for what a good reading is, and it does not
 * require a field the application could not supply and the engineer may
 * legitimately leave blank.
 */
export function describeIncompleteDraft(
  fields: CertificateDraftFields,
): readonly string[] {
  const missing: string[] = [];
  const has = (id: string) => (fields[id] ?? "").trim() !== "";

  if (!has("certNo")) missing.push("Certificate number");
  if (!has("instEngineer")) missing.push("Engineer name");
  if (!has("jobAddress")) missing.push("Property address");
  if (!has("sigDate")) missing.push("Inspection date");
  if (!has("issuedPrintName")) missing.push("Issued by (print name)");

  const anyAppliance = Array.from(
    { length: CERTIFICATE_DRAFT_APPLIANCE_ROWS },
    (_, index) => `app_${index + 1}_`,
  ).some((prefix) =>
    CERTIFICATE_DRAFT_APPLIANCE_COLUMNS.some((column) =>
      has(`${prefix}${column}`),
    ),
  );
  if (!anyAppliance) missing.push("At least one appliance row");

  for (const id of unassessedOutcomes(fields)) {
    missing.push(`Safety outcome: ${OUTCOME_LABELS[id] ?? id}`);
  }

  missing.push(...applianceRuleGaps(fields));

  return missing;
}

/** How an appliance is named in a message: its own words, never a guess. */
export function applianceName(fields: CertificateDraftFields, row: number): string {
  const part = (column: string) => (fields[`app_${row}_${column}`] ?? "").trim();
  const named = [part("location"), part("type")].filter(Boolean).join(" ");
  return named ? `Appliance ${row} (${named})` : `Appliance ${row}`;
}

/**
 * The owner-confirmed appliance rules, and only those.
 *
 * - A boiler that was not marked "not inspected" needs all seven checks answered
 *   (any answer, including N/A or No: an explicit answer is required, a Yes is not)
 *   and the three high-combustion readings entered.
 * - "Inspected: No" needs a reason for that appliance. What else an uninspected
 *   boiler must still record is an open question for the engineer, so nothing more
 *   is required of it here.
 * - "Safe to use: No" needs the engineer's reason for that appliance, for any
 *   appliance. This is a record of their finding, never a judgement made here.
 *
 * Nothing infers one answer from another, and no blank is ever read as Yes or N/A.
 * Non-boilers keep the earlier rule: nothing beyond a row existing.
 */
function applianceRuleGaps(fields: CertificateDraftFields): string[] {
  const gaps: string[] = [];
  const has = (id: string) => (fields[id] ?? "").trim() !== "";
  for (let row = 1; row <= CERTIFICATE_DRAFT_APPLIANCE_ROWS; row += 1) {
    const used = CERTIFICATE_DRAFT_APPLIANCE_COLUMNS.some((column) => has(`app_${row}_${column}`));
    if (!used) continue;
    const name = applianceName(fields, row);
    const value = (column: string) => (fields[`app_${row}_${column}`] ?? "").trim();
    const notInspected = value("inspected") === "No";

    if (notInspected) {
      if (!has(`app_${row}_inspectedReason`)) gaps.push(`${name}: reason it was not inspected`);
    } else if (isBoilerType(fields[`app_${row}_type`])) {
      for (const check of APPLIANCE_CHECKS) {
        if (!has(`app_${row}_${check.key}`)) gaps.push(`${name}: ${check.label}`);
      }
      for (const reading of BOILER_REQUIRED_READINGS) {
        if (!has(`app_${row}_${reading.key}`)) gaps.push(`${name}: ${reading.label}`);
      }
    }
    if (value("safeToUse") === "No" && !has(`app_${row}_unsafeReason`)) {
      gaps.push(`${name}: reason it is not safe to use`);
    }
  }
  return gaps;
}

/** What each outcome is called on the sheet, for a message a person reads. */
export const OUTCOME_LABELS: Record<string, string> = {
  coFitted: "CO alarm(s) fitted",
  coTested: "CO alarm(s) tested and satisfactory",
  chkEmergency: "Emergency control accessible",
  chkTightness: "Gas tightness satisfactory",
  chkPipework: "Gas installation pipework visual inspection",
  chkBonding: "Equipotential bonding",
};
