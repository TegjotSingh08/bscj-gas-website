import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  applianceTitle,
  blockingIssues,
  firstBlocking,
  inputModeFor,
  isUnflued,
  isoToUk,
  markFlued,
  markUnflued,
  mergeFields,
  nextFreeRow,
  readingIssue,
  removeAppliance,
  reviewIssues,
  serverLabelsFrom,
  serverRule,
  ukToIso,
  usedApplianceRows,
} from "./certificate-editor";
import { CERTIFICATE_OUTCOME_FIELDS, type CertificateDraftFields } from "./certificate-draft-fields";

const complete = (): CertificateDraftFields => ({
  certNo: "TEST-1",
  instEngineer: "A Engineer",
  jobAddress: "1 Test Street",
  sigDate: "03/11/2026",
  issuedPrintName: "A Engineer",
  app_1_location: "Kitchen",
  app_1_type: "Boiler",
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
    assert.ok(advisory.includes("checks-1"));
    assert.ok(advisory.includes("reading-1-highCO"));
    assert.ok(advisory.includes("received"));
    assert.deepEqual(blockingIssues(issues), []);
  });
});

describe("no result is assumed", () => {
  test("a new appliance starts with nothing, and its unanswered checks are reported, not defaulted to Yes", () => {
    const fields = { ...complete() };
    const issue = reviewIssues(fields, { issued: true, received: false }).find((i) => i.id === "checks-1");
    assert.match(issue?.message ?? "", /7 checks are not answered/);
    assert.equal(fields.app_1_safeToUse, undefined);
  });

  test("marking an appliance unflued is an explicit N/A on three fields; undoing it returns them to blank", () => {
    const flued = { app_1_location: "Kitchen", app_1_type: "Hob" };
    const unflued = markUnflued(flued, 1);
    assert.equal(unflued.app_1_flueType, "N/A");
    assert.equal(unflued.app_1_visualFlue, "N/A");
    assert.equal(unflued.app_1_fluePerformance, "N/A");
    assert.equal(isUnflued(unflued, 1), true);
    const back = markFlued(unflued, 1);
    assert.equal(back.app_1_flueType, "");
    assert.equal(back.app_1_visualFlue, "");
    assert.equal(isUnflued(back, 1), false);
    assert.equal(back.app_1_safetyDevice, undefined, "nothing else was touched or defaulted");
  });

  test("markFlued does not clear an answer the engineer actually gave", () => {
    const fields = { app_1_visualFlue: "Yes", app_1_flueType: "Room sealed", app_1_fluePerformance: "No" };
    assert.deepEqual(markFlued(fields, 1), fields);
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
