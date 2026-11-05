import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { describeIncompleteDraft } from "./certificate-draft-fields";
import { summariseDraft } from "./draft-summary";

const complete = {
  certNo: "N-1", instEngineer: "E", jobAddress: "1 St", sigDate: "01/01/2027", issuedPrintName: "E",
  coFitted: "yes", coTested: "yes", chkEmergency: "yes", chkTightness: "yes", chkPipework: "yes", chkBonding: "yes",
  app_1_location: "Kitchen", app_1_type: "Hob",
};

describe("the office's summary of unanswered fields", () => {
  test("required-for-submission is exactly the server's rule", () => {
    for (const fields of [{}, complete, { ...complete, chkBonding: "" }, { ...complete, app_1_location: "", app_1_type: "" }]) {
      assert.deepEqual(summariseDraft(fields).requiredForSubmission, [...describeIncompleteDraft(fields)]);
    }
  });

  test("a submittable record with blanks lists them as unanswered, not as missing requirements", () => {
    const s = summariseDraft({ ...complete, app_1_inspected: "Yes" });
    assert.deepEqual(s.requiredForSubmission, []);
    assert.equal(s.empty, false);
    assert.equal(s.unanswered.appliances.length, 1);
    assert.ok(s.unanswered.appliances[0].checks.includes("Flue performance test"));
    assert.ok(!s.unanswered.appliances[0].checks.includes("Appliance inspected"), "an answered check is not listed");
    assert.ok(s.unanswered.appliances[0].readings.includes("Heat input"));
    assert.equal(s.unanswered.landlordAddress, true);
    assert.equal(s.unanswered.receivedByName, true);
  });

  test("an explicit N/A counts as an answer; a blank is never treated as one", () => {
    const s = summariseDraft({ ...complete, app_1_visualFlue: "N/A", app_1_fluePerformance: "N/A", app_1_serviced: "" });
    const checks = s.unanswered.appliances[0].checks;
    assert.ok(!checks.includes("Flue performance test") && !checks.includes("Visual condition of flue and termination"));
    assert.ok(checks.includes("Appliance serviced"));
  });

  test("a fully answered record has nothing to say", () => {
    const answered: Record<string, string> = { ...complete, landlordAddress: "A", landlordPostcode: "B", receivedPrintName: "C" };
    for (const k of ["inspected", "safetyDevice", "ventilation", "visualFlue", "fluePerformance", "serviced", "safeToUse"]) answered[`app_1_${k}`] = "Yes";
    for (const k of ["operatingPressure", "heatInput", "highRatio", "highCO", "highCO2"]) answered[`app_1_${k}`] = "1";
    assert.equal(summariseDraft(answered).empty, true);
  });

  test("garbage input does not throw", () => {
    assert.equal(summariseDraft(null).requiredForSubmission.length > 0, true);
    summariseDraft("x");
    summariseDraft({ app_1_type: 5 });
  });
});

describe("reasons the engineer recorded", () => {
  test("an unsafe or uninspected appliance's reasons are shown to the reviewer, per appliance", () => {
    const s = summariseDraft({ ...complete, app_1_inspected: "No", app_1_inspectedReason: "No access", app_1_safeToUse: "No", app_1_unsafeReason: "Loose joint" });
    assert.equal(s.recorded.length, 1);
    assert.equal(s.recorded[0].notInspected, "No access");
    assert.equal(s.recorded[0].unsafe, "Loose joint");
    assert.equal(s.empty, false);
  });
  test("no reasons, nothing recorded", () => {
    assert.deepEqual(summariseDraft(complete).recorded, []);
  });
});
