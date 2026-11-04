import { describeIncompleteDraft, type CertificateDraftFields } from "./certificate-draft-fields";
import { APPLIANCE_CHECK_KEYS, applianceTitle, usedApplianceRows } from "./certificate-editor";

/**
 * What a record left unanswered, for the person about to release it.
 *
 * Two kinds of fact, kept apart on purpose:
 *
 * - **`requiredForSubmission`** — what the server refuses to accept. A submitted
 *   record normally has none; if one shows, the record got in by another route and
 *   deserves a second look.
 * - **`unanswered`** — answers nobody has been *required* to give. They are neither
 *   invalid nor passes: no rule yet says which checks or readings apply to which
 *   appliance (that is an engineer's decision, pending), so a blank here is a
 *   question for the engineer, never an assumption and never turned into N/A.
 *
 * Informational only. Nothing here blocks or changes a release.
 */
export type DraftSummary = {
  requiredForSubmission: string[];
  unanswered: {
    appliances: { row: number; title: string; checks: string[]; readings: string[] }[];
    landlordAddress: boolean;
    landlordPostcode: boolean;
    receivedByName: boolean;
  };
  /** True when there is nothing to tell the reviewer. */
  empty: boolean;
};

const CHECK_LABELS: Record<(typeof APPLIANCE_CHECK_KEYS)[number], string> = {
  inspected: "Appliance inspected",
  safetyDevice: "Safety device(s) correct operation",
  ventilation: "Ventilation provision satisfactory",
  visualFlue: "Visual condition of flue and termination",
  fluePerformance: "Flue performance test",
  serviced: "Appliance serviced",
  safeToUse: "Appliance safe to use",
};

/*
  The five everyday readings. The low-combustion readings are left out: many
  appliances have none, and listing them everywhere would bury the rest. Whether
  any reading is mandatory is a pending technical decision, not a rule here.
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

  const appliances = usedApplianceRows(bag)
    .map((row) => ({
      row,
      title: applianceTitle(bag, row),
      checks: APPLIANCE_CHECK_KEYS.filter((k) => blank(`app_${row}_${k}`)).map((k) => CHECK_LABELS[k]),
      readings: Object.entries(READING_LABELS)
        .filter(([k]) => blank(`app_${row}_${k}`))
        .map(([, label]) => label),
    }))
    .filter((a) => a.checks.length > 0 || a.readings.length > 0);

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
    empty:
      requiredForSubmission.length === 0 &&
      appliances.length === 0 &&
      !unanswered.landlordAddress &&
      !unanswered.landlordPostcode &&
      !unanswered.receivedByName,
  };
}
