import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  applianceTitle,
  blockingIssues,
  firstBlocking,
  inputModeFor,
  isoToUk,
  mergeFields,
  nextFreeRow,
  readingIssue,
  removeAppliance,
  reviewIssues,
  serverLabelsFrom,
  serverRule,
  setFlueType,
  ukToIso,
  usedApplianceRows,
} from "./certificate-editor";
import {
  APPLIANCE_CHECKS,
  applyFlueRules,
  CERTIFICATE_OUTCOME_FIELDS,
  isFlueless,
  type CertificateDraftFields,
} from "./certificate-draft-fields";
import { summariseDraft } from "./draft-summary";

const CHECK_KEYS = APPLIANCE_CHECKS.map((c) => c.key);
const allYes = (row = 1) => Object.fromEntries(CHECK_KEYS.map((k) => [`app_${row}_${k}`, "Yes"]));

const complete = (): CertificateDraftFields => ({
  certNo: "TEST-1",
  instEngineer: "A Engineer",
  jobAddress: "1 Test Street",
  sigDate: "03/11/2026",
  issuedPrintName: "A Engineer",
  app_1_location: "Kitchen",
  app_1_type: "Hob",
  ...allYes(),
  ...Object.fromEntries(CERTIFICATE_OUTCOME_FIELDS.map((id) => [id, "yes"])),
});

describe("the editor and the server agree on what blocks a submission", () => {
  test("a complete draft with a signature has nothing blocking", () => {
    assert.deepEqual(blockingIssues(reviewIssues(complete(), { issued: true, received: false })), []);
    assert.deepEqual(serverRule(complete()), []);
  });

  test("the editor's server-checked items are exactly the server's own list, for many shapes of draft", () => {
    const keys = ["certNo", "instEngineer", "jobAddress", "sigDate", "issuedPrintName", "app_1_location", ...CERTIFICATE_OUTCOME_FIELDS];
    // Every combination of which of the first six are filled, with outcomes all, none or half answered.
    for (let mask = 0; mask < 64; mask += 1) {
      for (const outcomes of [0, 3, 6]) {
        const fields: CertificateDraftFields = {};
        keys.slice(0, 6).forEach((id, bit) => {
          if (mask & (1 << bit)) fields[id] = "x";
        });
        CERTIFICATE_OUTCOME_FIELDS.slice(0, outcomes).forEach((id) => (fields[id] = "yes"));
        const mine = serverLabelsFrom(reviewIssues(fields, { issued: true, received: false })).sort();
        const theirs = [...serverRule(fields)].sort();
        assert.deepEqual(mine, theirs, JSON.stringify(fields));
      }
    }
  });

  test("a missing engineer signature blocks, and is the only extra the server also demands", () => {
    const issues = reviewIssues(complete(), { issued: false, received: false });
    assert.deepEqual(blockingIssues(issues).map((i) => i.id), ["sig-issued"]);
    assert.equal(firstBlocking(issues)?.target, "sig:issued");
  });

  test("each problem points at its own step and field, so the engineer is taken there", () => {
    const issues = reviewIssues({}, { issued: false, received: false });
    const byId = Object.fromEntries(issues.map((i) => [i.id, i]));
    assert.equal(byId.certNo.step, "details");
    assert.equal(byId.certNo.target, "certNo");
    assert.equal(byId.appliance.step, "appliances");
    assert.equal(byId.coFitted.step, "checks");
    assert.equal(byId.coFitted.target, "coFitted");
    assert.equal(byId.issuedPrintName.step, "sign");
    assert.equal(firstBlocking(issues)?.id, "certNo", "in the order a person would fix them");
  });

  test("advisory items never block: a blank landlord address, a blank check, a bad reading, no recipient", () => {
    const fields = { ...complete(), app_1_highCO: "twelve" };
    const issues = reviewIssues(fields, { issued: true, received: false });
    const advisory = issues.filter((i) => !i.blocking).map((i) => i.id);
    assert.ok(advisory.includes("landlord-address"));
    assert.ok(advisory.includes("reading-1-highCO"));
    assert.ok(advisory.includes("received"));
    assert.deepEqual(blockingIssues(issues), []);
  });
});

describe("a blank landlord address is explained the way the office will treat it", () => {
  // The release rule refuses a record with no landlord name or address. Telling
  // the engineer it could simply be sent left them waiting for a return.
  const message = (fields: Record<string, string>) =>
    reviewIssues(fields, { issued: true, received: true }).find((i) => i.id === "landlord-address");

  test("no address: it can be submitted, and says it cannot be released", () => {
    const issue = message({ ...complete(), landlordAddress: "", landlordPostcode: "WV99 1AA" });
    assert.equal(issue?.blocking, false);
    assert.match(issue?.message ?? "", /cannot release/);
  });

  test("only the postcode: no such warning, because it does not stop a release", () => {
    const issue = message({ ...complete(), landlordAddress: "1 Fictional Road", landlordPostcode: "" });
    assert.ok(issue);
    assert.doesNotMatch(issue.message, /cannot release/);
  });
});

describe("no result is assumed", () => {
  test("a new appliance starts with nothing: every check is asked for and none is defaulted", () => {
    const fields: CertificateDraftFields = { ...complete() };
    for (const k of CHECK_KEYS) delete fields[`app_1_${k}`];
    const targets = blockingIssues(reviewIssues(fields, { issued: true, received: false })).map((i) => i.target);
    assert.deepEqual(targets, CHECK_KEYS.map((k) => `app_1_${k}`));
    for (const k of CHECK_KEYS) assert.equal(fields[`app_1_${k}`], undefined);
  });
});

describe("appliances, one at a time", () => {
  test("rows are used in order, the next free row is found, and six is the limit", () => {
    let fields: CertificateDraftFields = {};
    assert.equal(nextFreeRow(fields), 1);
    for (let row = 1; row <= 6; row += 1) {
      assert.equal(nextFreeRow(fields), row);
      fields = { ...fields, [`app_${row}_location`]: `Room ${row}` };
    }
    assert.equal(nextFreeRow(fields), null);
    assert.deepEqual(usedApplianceRows(fields), [1, 2, 3, 4, 5, 6]);
  });

  test("removing the middle appliance closes the gap and empties the last row, touching nothing else", () => {
    const fields: CertificateDraftFields = {
      certNo: "KEEP",
      app_1_location: "A", app_1_highCO: "1",
      app_2_location: "B", app_2_highCO: "2",
      app_3_location: "C", app_3_highCO: "3",
    };
    const next = removeAppliance(fields, 2);
    assert.equal(next.app_1_location, "A");
    assert.equal(next.app_2_location, "C");
    assert.equal(next.app_2_highCO, "3");
    assert.equal(next.app_3_location, "");
    assert.equal(next.certNo, "KEEP");
    assert.deepEqual(usedApplianceRows(next), [1, 2]);
  });

  test("a title is what was typed, never invented", () => {
    assert.equal(applianceTitle({ app_1_location: "Kitchen", app_1_type: "Boiler", app_1_make: "Worcester" }, 1), "Kitchen — Boiler · Worcester");
    assert.equal(applianceTitle({}, 2), "Appliance 2");
  });
});

describe("typing", () => {
  test("a reading is a number if it is anything, and is never judged", () => {
    for (const ok of ["", "12", "12.5", "0.004", "  7  "]) assert.equal(readingIssue(ok), null, ok);
    for (const bad of ["12,5", "abc", "1.2.3", "-3", "9 ppm"]) assert.ok(readingIssue(bad), bad);
  });

  test("readings get the decimal keypad; phone fields the phone keypad; the rest text", () => {
    assert.equal(inputModeFor("app_2_highCO2"), "decimal");
    assert.equal(inputModeFor("app_1_operatingPressure"), "decimal");
    assert.equal(inputModeFor("instTel"), "tel");
    assert.equal(inputModeFor("certNo"), "text");
  });

  test("dates convert both ways, and an impossible date is refused, not repaired", () => {
    assert.equal(isoToUk("2026-11-03"), "03/11/2026");
    assert.equal(ukToIso("03/11/2026"), "2026-11-03");
    assert.equal(ukToIso("3/1/2026"), "2026-01-03");
    assert.equal(ukToIso("31/02/2026"), "");
    assert.equal(ukToIso("tomorrow"), "");
    assert.equal(isoToUk("not a date"), "");
  });
});

describe("reopening never replaces what the engineer entered", () => {
  test("the draft wins, including a deliberately emptied field; the job fills the rest", () => {
    const merged = mergeFields({ jobAddress: "From the job", instEngineer: "From the job" }, { instEngineer: "", certNo: "X" });
    assert.equal(merged.jobAddress, "From the job");
    assert.equal(merged.instEngineer, "", "an emptied field stays emptied");
    assert.equal(merged.certNo, "X");
  });
});

const blockers = (fields: CertificateDraftFields) =>
  blockingIssues(reviewIssues(fields, { issued: true, received: false })).map((i) => i.target);
const agrees = (fields: CertificateDraftFields) =>
  assert.deepEqual(serverLabelsFrom(reviewIssues(fields, { issued: true, received: false })).sort(), [...serverRule(fields)].sort(), JSON.stringify(fields));
const readings = { app_1_heatInput: "24", app_1_highRatio: "0.0004", app_1_highCO: "12", app_1_highCO2: "9.1" };
const bare = (type: string, extra: CertificateDraftFields = {}): CertificateDraftFields => {
  const fields: CertificateDraftFields = { ...complete(), app_1_type: type };
  for (const k of CHECK_KEYS) delete fields[`app_1_${k}`];
  return { ...fields, ...extra };
};
const TYPES = ["Boiler", "Combi Boiler", "Hob", "Gas fire", "Cooker", "Water heater", ""];

describe("required answers, for every appliance type", () => {
  test("a blank is never an answer: all seven checks block for every type, each pointing at its field", () => {
    for (const type of TYPES) {
      const targets = blockers(bare(type));
      for (const k of CHECK_KEYS) assert.ok(targets.includes(`app_1_${k}`), `${type}: ${k}`);
      agrees(bare(type));
    }
  });

  test("Inspected and Safe to use accept Yes or No only; N/A is refused for both", () => {
    for (const k of ["inspected", "safeToUse"]) {
      const fields = { ...complete(), [`app_1_${k}`]: "N/A" };
      assert.deepEqual(blockers(fields), [`app_1_${k}`]);
      agrees(fields);
    }
  });

  test("flue condition, flue performance and serviced accept Yes, No or N/A; safety devices and ventilation keep their existing choices", () => {
    for (const k of ["visualFlue", "fluePerformance", "serviced", "safetyDevice", "ventilation"]) {
      for (const answer of ["Yes", "No", "N/A"]) assert.deepEqual(blockers({ ...complete(), [`app_1_${k}`]: answer }), [], `${k} ${answer}`);
      assert.deepEqual(blockers({ ...complete(), [`app_1_${k}`]: "  " }), [`app_1_${k}`], `${k} blank`);
      assert.deepEqual(blockers({ ...complete(), [`app_1_${k}`]: "Maybe" }), [`app_1_${k}`], `${k} unknown`);
    }
  });
});

describe("flueless appliances", () => {
  const filled = { ...complete(), app_1_visualFlue: "Yes", app_1_fluePerformance: "" };

  test("flue type FL supplies N/A for the visual condition only; flue performance is left for the engineer", () => {
    const next = setFlueType(filled, 1, "FL");
    assert.equal(next.app_1_visualFlue, "N/A");
    assert.equal(next.app_1_fluePerformance, "", "not filled in");
    assert.deepEqual(blockers(next), ["app_1_fluePerformance"]);
    assert.deepEqual(blockers({ ...next, app_1_fluePerformance: "N/A" }), []);
  });

  test("changing away from FL removes the supplied answer and asks for a fresh one", () => {
    const fl = setFlueType({ ...complete(), app_1_fluePerformance: "N/A" }, 1, "FL");
    for (const other of ["RS", "OF", "", "Room sealed"]) {
      const back = setFlueType(fl, 1, other);
      assert.equal(back.app_1_visualFlue, "", other);
      assert.equal(back.app_1_fluePerformance, "N/A", "the engineer's own answer is kept");
      assert.deepEqual(blockers(back), ["app_1_visualFlue"]);
      assert.equal(setFlueType({ ...back, app_1_visualFlue: "N/A" }, 1, "OF").app_1_visualFlue, "N/A", "a fresh N/A chosen afterwards stays");
    }
  });

  test("changing between other types keeps the engineer's visual answer", () => {
    const next = setFlueType({ ...complete(), app_1_flueType: "RS", app_1_visualFlue: "No" }, 1, "OF");
    assert.equal(next.app_1_visualFlue, "No");
  });

  test("only the code itself counts: words that mention FL or flueless set nothing", () => {
    for (const code of ["FL", " fl "]) assert.equal(isFlueless(code), true);
    for (const words of ["flueless", "FLUELESS", "FL boiler", "Not FL", "F L", "RS", ""]) {
      assert.equal(isFlueless(words), false, words);
      assert.equal(applyFlueRules({ ...filled, app_1_flueType: words }).app_1_visualFlue, "Yes", words);
    }
  });

  test("a record saying FL with any other visual answer is refused by editor and server alike", () => {
    const fields = { ...complete(), app_1_flueType: "FL", app_1_visualFlue: "Yes" };
    assert.deepEqual(blockers(fields), ["app_1_visualFlue"]);
    agrees(fields);
  });

  test("the rule applies per appliance and leaves the others alone", () => {
    const two = { ...complete(), ...allYes(2), app_2_location: "Hall", app_2_flueType: "RS", app_1_flueType: "FL" };
    const next = applyFlueRules(two);
    assert.equal(next.app_1_visualFlue, "N/A");
    assert.equal(next.app_2_visualFlue, "Yes");
  });
});

describe("not inspected, and safe to use", () => {
  const notInspected = { ...complete(), app_1_inspected: "No" };

  test("needs a written reason: empty, spaces and punctuation are refused, for every type, including 'safe'", () => {
    for (const type of TYPES) {
      for (const reason of ["", "   ", "\n\t", "-", "...", "?!", "123", "\u00a0\u200b"]) {
        const fields = { ...notInspected, app_1_type: type, app_1_safeToUse: "Yes", app_1_inspectedReason: reason };
        assert.deepEqual(blockers(fields), ["app_1_inspectedReason"], JSON.stringify([type, reason]));
        agrees(fields);
      }
      assert.deepEqual(blockers({ ...notInspected, app_1_type: type, app_1_inspectedReason: "No access to the cupboard" }), [], type);
    }
  });

  test("not inspected but safe is allowed with a reason, and the office summary says so", () => {
    const fields = { ...notInspected, app_1_safeToUse: "Yes", app_1_inspectedReason: "Isolated and capped; assessed in place" };
    assert.deepEqual(blockers(fields), []);
    const [recorded] = summariseDraft(fields).recorded;
    assert.equal(recorded?.safeWithoutInspection, true);
    assert.equal(recorded?.notInspected, "Isolated and capped; assessed in place");
  });

  test("nothing is filled in for an uninspected appliance: every check still needs the engineer's own answer", () => {
    const fields = bare("Boiler", { app_1_inspected: "No", app_1_inspectedReason: "No access" });
    const targets = blockers(fields);
    for (const k of CHECK_KEYS.filter((k) => k !== "inspected")) assert.ok(targets.includes(`app_1_${k}`), k);
    for (const k of CHECK_KEYS.filter((k) => k !== "inspected")) assert.equal(fields[`app_1_${k}`], undefined);
  });

  test("an uninspected boiler is not asked for heat input or any reading", () => {
    const fields = { ...notInspected, app_1_type: "Boiler", app_1_inspectedReason: "No access" };
    assert.deepEqual(blockers(fields), []);
  });
});

describe("not safe to use", () => {
  test("keeps needing a written reason, for every type", () => {
    for (const type of TYPES) {
      const base = { ...complete(), ...readings, app_1_type: type, app_1_safeToUse: "No" };
      for (const reason of ["", "  ", "--"]) assert.deepEqual(blockers({ ...base, app_1_unsafeReason: reason }), ["app_1_unsafeReason"], type);
      assert.deepEqual(blockers({ ...base, app_1_unsafeReason: "Loose hose connection" }), [], type);
    }
  });

  test("an unsafe appliance without a warning notice or defects draws an advisory, never a block", () => {
    const fields = { ...complete(), app_1_safeToUse: "No", app_1_unsafeReason: "Gas escape at joint" };
    const issues = reviewIssues(fields, { issued: true, received: false });
    assert.ok(issues.some((i) => i.id === "unsafe-notice-1" && !i.blocking));
    assert.deepEqual(blockingIssues(issues), []);
  });
});

describe("boiler readings", () => {
  test("an inspected boiler needs heat input and the three high combustion readings; pressure and low readings are optional", () => {
    const fields = { ...complete(), app_1_type: "Combi Boiler" };
    assert.deepEqual(blockers(fields).sort(), ["app_1_heatInput", "app_1_highCO", "app_1_highCO2", "app_1_highRatio"]);
    for (const k of Object.keys(readings)) assert.deepEqual(blockers({ ...fields, ...readings, [k]: "  " }), [k]);
    assert.deepEqual(blockers({ ...fields, ...readings }), []);
    agrees(fields);
  });

  test("other appliances are not asked for readings", () => {
    for (const type of ["Hob", "Gas fire", "Cooker", "Water heater"]) assert.deepEqual(blockers({ ...complete(), app_1_type: type }), [], type);
  });
});

describe("editor and server, together", () => {
  test("say exactly the same things across many appliance shapes", () => {
    for (const type of ["", "Boiler", "Hob"]) for (const inspected of ["", "Yes", "No"]) for (const safe of ["", "Yes", "No", "N/A"])
      for (const flue of ["", "FL", "RS"]) for (const reason of ["", "  ", "Reason given"]) {
        agrees({ ...complete(), app_1_type: type, app_1_inspected: inspected, app_1_safeToUse: safe, app_1_flueType: flue,
          app_1_visualFlue: "Yes", app_1_inspectedReason: reason, app_1_unsafeReason: reason });
      }
  });

  test("messages name the appliance", () => {
    const fields = { ...complete(), app_1_location: "Airing cupboard", app_1_type: "Combi Boiler", app_1_inspected: "No" };
    assert.ok(serverRule(fields).includes("Appliance 1 (Airing cupboard Combi Boiler): reason it was not inspected"));
  });

  test("removing an appliance removes its reasons too", () => {
    const next = removeAppliance({ ...complete(), app_1_inspectedReason: "x", app_2_location: "B" }, 1);
    assert.equal(next.app_1_inspectedReason ?? "", "");
    assert.equal(next.app_1_location, "B");
  });
});
