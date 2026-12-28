import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { applianceGaps, CERTIFICATE_DRAFT_FIELDS, CERTIFICATE_OUTCOME_FIELDS, describeIncompleteDraft } from "./certificate-draft-fields";
import { swappedReading } from "./certificate-editor";
import { addAppliance, ALL_SATISFACTORY, allPassed, APPLIANCE_KINDS, chooseFlue, nextInspectionFor, starterFields, type StarterFacts } from "./certificate-starter";

const facts = (changes: Partial<StarterFacts> = {}): StarterFacts => ({
  reference: "BSCJ-TEST01",
  appointmentStart: new Date("2026-12-28T11:00:00Z"),
  workStartedAt: new Date("2026-12-29T09:00:00Z"),
  property: { address: "1 Example Road\nWolverhampton", postcode: "WV99 1AA" },
  customerAddressLines: null,
  customerPostcode: null,
  engineerName: "A Tester",
  occupierName: "Olive Occupier",
  someoneThere: true,
  ...changes,
});
const start = (changes?: Partial<StarterFacts>) => starterFields(facts(changes), "Europe/London");

describe("what a new record starts with", () => {
  test("the number, the appointment's date, a year on less a day, one address for both, and the printed names", () => {
    assert.deepEqual(start(), {
      certNo: "BSCJ-TEST01",
      sigDate: "28/12/2026",
      nextInspection: "27/12/2027",
      landlordAddress: "1 Example Road\nWolverhampton",
      landlordPostcode: "WV99 1AA",
      issuedPrintName: "A Tester",
      receivedPrintName: "Olive Occupier",
    });
  });

  test("a customer's own address is used whole, never mixed with the property's", () => {
    const own = start({ customerAddressLines: ["9 Other Street", "", "Dudley"], customerPostcode: "DY1 1AA" });
    assert.equal(own.landlordAddress, "9 Other Street\nDudley");
    assert.equal(own.landlordPostcode, "DY1 1AA");
    assert.equal(start({ customerAddressLines: ["9 Other Street"] }).landlordPostcode, undefined, "their postcode is missing, so it stays missing");
    for (const nothing of [[], ["  "], "9 Other Street", {}]) assert.equal(start({ customerAddressLines: nothing }).landlordPostcode, "WV99 1AA");
  });

  test("the date is London's, and a visit with no appointment uses the day it was started", () => {
    assert.equal(start({ appointmentStart: new Date("2026-07-01T23:30:00Z") }).sigDate, "02/07/2026");
    assert.equal(start({ appointmentStart: null }).sigDate, "29/12/2026");
    const none = start({ appointmentStart: null, workStartedAt: null });
    assert.equal("sigDate" in none || "nextInspection" in none, false);
  });

  test("nobody is said to have received it where nobody can be assumed to be there", () => {
    assert.equal("receivedPrintName" in start({ someoneThere: false }), false);
  });

  test("no check, reading, defect or safety outcome is ever filled in", () => {
    for (const id of Object.keys(start())) {
      assert.ok(CERTIFICATE_DRAFT_FIELDS.includes(id), id);
      assert.ok(!id.startsWith("app_") && !(CERTIFICATE_OUTCOME_FIELDS as readonly string[]).includes(id) && !["defects", "labelsIssued", "comments"].includes(id), id);
    }
  });

  test("a date that is not one gives no next inspection", () => assert.equal(nextInspectionFor("31/02/2026"), ""));
});

describe("adding an appliance", () => {
  test("a boiler is a room-sealed landlord's boiler in the kitchen; a hob and a cooker have no flue", () => {
    const boiler = addAppliance({}, 1, "boiler", false);
    assert.deepEqual(boiler, { app_1_location: "Kitchen", app_1_type: "Boiler", app_1_flueType: "RS", app_1_landlordsAppliance: "Landlord", app_1_serviced: "No" });
    for (const kind of ["hob", "cooker"] as const) {
      const added = addAppliance({}, 2, kind, true);
      assert.deepEqual([added.app_2_flueType, added.app_2_visualFlue, added.app_2_fluePerformance, added.app_2_serviced], ["FL", "N/A", "N/A", "No"]);
    }
  });

  test("a boiler starts as serviced only when the booking includes the service", () => {
    assert.equal(addAppliance({}, 1, "boiler", true).app_1_serviced, "Yes");
  });

  test("whatever is added, nothing says it was inspected, passed or is safe, and no reading appears", () => {
    for (const { kind } of APPLIANCE_KINDS) {
      const added = addAppliance({}, 1, kind, true);
      for (const column of ["inspected", "safetyDevice", "ventilation", "safeToUse", "operatingPressure", "heatInput", "highRatio", "highCO", "highCO2", "make", "model"]) assert.equal(added[`app_1_${column}`], undefined, `${kind} ${column}`);
      assert.ok(applianceGaps(added).some((gap) => gap.column === "safeToUse"), kind);
    }
  });

  test("other appliances are left alone", () => {
    const first = { app_1_type: "Boiler", app_1_make: "Ideal", certNo: "KEEP" };
    const both = addAppliance(first, 2, "hob", false);
    assert.deepEqual([both.app_1_make, both.app_1_visualFlue, both.certNo], ["Ideal", undefined, "KEEP"]);
  });
});

describe("one tap when everything was fine", () => {
  test("make, model and four readings are all a boiler needs after it; a hob needs nothing more", () => {
    const boiler = allPassed(addAppliance({}, 1, "boiler", false), 1);
    assert.deepEqual(applianceGaps(boiler).map((gap) => gap.column), ["heatInput", "highRatio", "highCO", "highCO2"]);
    assert.deepEqual(applianceGaps(allPassed(addAppliance({}, 1, "hob", false), 1)), []);
  });

  test("the whole record: what the job knows, two appliances, four readings and three taps", () => {
    let record = { ...start(), instEngineer: "A Tester", jobAddress: "1 Example Road" } as Record<string, string>;
    record = allPassed(addAppliance(record, 1, "boiler", false), 1);
    record = allPassed(addAppliance(record, 2, "cooker", false), 2);
    Object.assign(record, { app_1_heatInput: "24", app_1_highRatio: "0.0008", app_1_highCO: "45", app_1_highCO2: "9.2" }, ALL_SATISFACTORY);
    assert.deepEqual(describeIncompleteDraft(record), []);
  });

  test("the six are exactly the certificate's six, and it replaces an old reason", () => {
    assert.deepEqual(Object.keys(ALL_SATISFACTORY).sort(), [...CERTIFICATE_OUTCOME_FIELDS].sort());
    const again = allPassed({ app_1_flueType: "RS", app_1_safeToUse: "No", app_1_unsafeReason: "Loose" }, 1);
    assert.deepEqual([again.app_1_safeToUse, again.app_1_unsafeReason, again.app_1_visualFlue], ["Yes", "", "Yes"]);
  });
});

describe("picking the flue", () => {
  test("flueless supplies both N/As, and moving away takes both back", () => {
    const flueless = chooseFlue({ app_1_flueType: "RS" }, 1, "FL");
    assert.deepEqual([flueless.app_1_visualFlue, flueless.app_1_fluePerformance], ["N/A", "N/A"]);
    const flued = chooseFlue(flueless, 1, "RS");
    assert.deepEqual([flued.app_1_visualFlue, flued.app_1_fluePerformance], ["", ""]);
  });

  test("an answer the engineer gave is kept", () => {
    assert.equal(chooseFlue({ app_1_flueType: "RS", app_1_fluePerformance: "No" }, 1, "FL").app_1_fluePerformance, "No");
    assert.equal(chooseFlue({ app_1_flueType: "RS", app_1_fluePerformance: "N/A" }, 1, "OF").app_1_fluePerformance, "N/A");
  });
});

test("a reading in the wrong box is asked about; a reading that is merely high or low is not", () => {
  for (const [column, value] of [["highRatio", "45"], ["highCO2", "45"], ["highCO", "0.0010"], ["lowRatio", "1"]] as const) assert.ok(swappedReading(column, value), `${column} ${value}`);
  for (const [column, value] of [["highRatio", "0.0008"], ["highRatio", "0.02"], ["highCO", "0"], ["highCO", "900"], ["highCO2", "9.2"], ["highCO2", "2"], ["heatInput", "45"], ["highRatio", ""], ["highRatio", "abc"]] as const) assert.equal(swappedReading(column, value), null, `${column} ${value}`);
});
