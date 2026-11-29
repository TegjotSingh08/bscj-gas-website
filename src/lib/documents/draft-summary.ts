import { applianceGaps, describeIncompleteDraft, type CertificateDraftFields } from "./certificate-draft-fields";
import { applianceTitle, usedApplianceRows } from "./certificate-editor";

/**
 * What a record left unanswered, for the person about to release it.
 *
 * Two kinds of fact, kept apart on purpose:
 *
 * - **`requiredForSubmission`** — what the server refuses to accept **today**. A record
 *   submitted before a rule existed can show items here; it is not rewritten or
 *   re-judged, and the reviewer decides what to do.
 * - **`unanswered`** — what the record leaves blank that today's rules do **not**
 *   require: optional readings, the landlord's address, the recipient's name. A
 *   blank is neither invalid nor a pass: it is never assumed or turned into N/A.
 *
 * Informational only. Nothing here blocks or changes a release.
 */
export type DraftSummary = {
  requiredForSubmission: string[];
  unanswered: {
    appliances: { row: number; title: string; readings: string[] }[];
    landlordAddress: boolean;
    landlordPostcode: boolean;
    receivedByName: boolean;
  };
  /**
   * What the engineer wrote about an appliance that was not inspected or is not safe to use.
   * Shown so the reviewer reads it beside the PDF; it never replaces the defects and warning notice.
   */
  recorded: { row: number; title: string; notInspected: string | null; unsafe: string | null; safeWithoutInspection: boolean }[];
  /** The landlord's name or address is blank: release needs the reviewer's confirmation. */
  landlordDetailsMissing: boolean;
  /** True when there is nothing to tell the reviewer. */
  empty: boolean;
};

/*
  The five everyday readings. The low-combustion readings are left out: they are
  optional, and listing them everywhere would bury the rest. A reading today's
  rules require of that appliance is reported as required, not repeated here.
*/
const READING_LABELS: Record<string, string> = {
  operatingPressure: "Operating pressure",
  heatInput: "Heat input",
  highRatio: "High ratio",
  highCO: "High CO",
  highCO2: "High CO₂",
};

export function summariseDraft(fields: unknown): DraftSummary {
  const bag: CertificateDraftFields = {};
  if (typeof fields === "object" && fields !== null) {
    for (const [key, value] of Object.entries(fields as Record<string, unknown>)) {
      if (typeof value === "string") bag[key] = value;
    }
  }
  const blank = (id: string) => (bag[id] ?? "").trim() === "";

  const required = applianceGaps(bag);
  const appliances = usedApplianceRows(bag)
    .map((row) => ({
      row,
      title: applianceTitle(bag, row),
      readings: Object.entries(READING_LABELS)
        .filter(([k]) => blank(`app_${row}_${k}`) && !required.some((gap) => gap.row === row && gap.column === k))
        .map(([, label]) => label),
    }))
    .filter((a) => a.readings.length > 0);

  const recorded = usedApplianceRows(bag)
    .map((row) => ({
      row,
      title: applianceTitle(bag, row),
      notInspected: !blank(`app_${row}_inspectedReason`) ? bag[`app_${row}_inspectedReason`].trim() : null,
      unsafe: !blank(`app_${row}_unsafeReason`) ? bag[`app_${row}_unsafeReason`].trim() : null,
      safeWithoutInspection:
        (bag[`app_${row}_inspected`] ?? "").trim() === "No" && (bag[`app_${row}_safeToUse`] ?? "").trim() === "Yes",
    }))
    .filter((r) => r.notInspected || r.unsafe);

  const requiredForSubmission = [...describeIncompleteDraft(bag)];
  const unanswered = {
    appliances,
    landlordAddress: blank("landlordAddress"),
    landlordPostcode: blank("landlordPostcode"),
    receivedByName: blank("receivedPrintName"),
  };
  return {
    requiredForSubmission,
    unanswered,
    recorded,
    landlordDetailsMissing: landlordDetailsMissing(bag),
    empty:
      recorded.length === 0 &&
      requiredForSubmission.length === 0 &&
      appliances.length === 0 &&
      !unanswered.landlordAddress &&
      !unanswered.landlordPostcode &&
      !unanswered.receivedByName,
  };
}

/** The landlord's name or address is blank on the record (a name and address, or an identified agent's, must be on the final PDF). */
export function landlordDetailsMissing(fields: unknown): boolean {
  const bag = typeof fields === "object" && fields !== null ? (fields as Record<string, unknown>) : {};
  const blank = (id: string) => typeof bag[id] !== "string" || (bag[id] as string).trim() === "";
  return blank("landlordName") || blank("landlordAddress");
}
