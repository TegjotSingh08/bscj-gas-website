import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  AGENCY_LABELS,
  ENGINEER_LABELS,
  OFFICE_LABELS,
  checkEstimate,
  checkOptionalText,
  checkShownPence,
  checkText,
  effectiveAuthority,
  isOpenRemedial,
  remedialState,
  type RemedialFacts,
} from "./remedial";

const row = (over: Partial<RemedialFacts>): RemedialFacts => ({ status: "recorded", estimatedCostPence: null, completedOnVisit: false, declinedReason: null, ...over });

describe("what a stored row means", () => {
  test("each case is one state", () => {
    assert.equal(remedialState(row({})), "to_price");
    assert.equal(remedialState(row({ estimatedCostPence: 5000 })), "to_ask");
    assert.equal(remedialState(row({ status: "awaiting_approval", estimatedCostPence: 5000 })), "awaiting");
    assert.equal(remedialState(row({ status: "approved" })), "approved");
    assert.equal(remedialState(row({ status: "completed" })), "done");
    assert.equal(remedialState(row({ status: "completed", completedOnVisit: true })), "done_on_visit");
  });

  test("a no always has a reason, so one without is the office taking it back", () => {
    assert.equal(remedialState(row({ status: "declined", declinedReason: "Withdrawn" })), "declined");
    assert.equal(remedialState(row({ status: "declined" })), "withdrawn");
  });

  test("approved work still needs doing; declined and completed are settled", () => {
    assert.deepEqual((["recorded", "awaiting_approval", "approved", "declined", "completed"] as const).map(isOpenRemedial), [true, true, true, false, false]);
  });
});

describe("what may be put right without asking", () => {
  test("the job's own figure wins, including when it is nought", () => {
    assert.equal(effectiveAuthority({ agentOrganisationId: "a", jobAuthorityPence: null, organisationAuthorityPence: 5000 }), 5000);
    assert.equal(effectiveAuthority({ agentOrganisationId: "a", jobAuthorityPence: 0, organisationAuthorityPence: 5000 }), 0);
    assert.equal(effectiveAuthority({ agentOrganisationId: "a", jobAuthorityPence: 8000, organisationAuthorityPence: 0 }), 8000);
  });

  test("a private customer has given no standing authority", () => {
    assert.equal(effectiveAuthority({ agentOrganisationId: null, jobAuthorityPence: 8000, organisationAuthorityPence: null }), 0);
  });
});

describe("what may be typed", () => {
  test("an estimate is an amount above nought", () => {
    assert.deepEqual(checkEstimate("£1,250.50"), { ok: true, value: 125050 });
    for (const bad of ["", "0", "-5", "12.345", "about 50", null, 50]) assert.equal(checkEstimate(bad).ok, false, String(bad));
  });

  test("text is trimmed, required where it matters, and never cut", () => {
    assert.deepEqual(checkText("  Valve  ", 10, "x"), { ok: true, value: "Valve" });
    assert.deepEqual(checkText("   ", 10, "Say what."), { ok: false, error: "Say what." });
    assert.equal(checkText("x".repeat(11), 10, "x").ok, false);
    assert.deepEqual(checkOptionalText("  ", 10), { ok: true, value: null });
    assert.equal(checkOptionalText("x".repeat(11), 10).ok, false);
  });

  test("the figure that was on screen is digits or nothing", () => {
    assert.equal(checkShownPence("12000"), 12000);
    for (const bad of ["", "-1", "1e3", "120.00", null, 12000]) assert.equal(checkShownPence(bad), null, String(bad));
  });
});

describe("the wording", () => {
  test("says what was found and agreed, and never judges or promises", () => {
    const screens = ["src/app/engineer/FurtherWork.tsx", "src/app/admin/jobs/FurtherWork.tsx", "src/app/(portal)/portal/jobs/[id]/FurtherWork.tsx"].map((f) => readFileSync(f, "utf8"));
    const labels = [AGENCY_LABELS, ENGINEER_LABELS, OFFICE_LABELS].flatMap((l) => Object.values(l));
    for (const text of [...labels, ...screens]) assert.doesNotMatch(text, /\b(make|makes|made) (it |the \w+ )?safe\b|unsafe|dangerous|compliant|compliance|immediately|at risk/i);
    assert.match(screens[0]!, /does not replace any warning notice or gas safety procedure/);
    // Done and approved work is now put on the draft invoice, so neither screen may say that it is not.
    for (const screen of screens.slice(1)) {
      assert.doesNotMatch(screen, /not on this job(’|&rsquo;)s invoice/);
      assert.match(screen, /at\s+the (approved amount|amount you approved)/);
    }
  });
});
