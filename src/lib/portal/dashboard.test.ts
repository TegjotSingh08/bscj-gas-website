import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { bucketPill, dueWording, isOpenJob, jobTone, openJobs, renewalWorkLabel, shortDate } from "./dashboard";

describe("dashboard wording", () => {
  test("a due date is described against today, never calculated", () => {
    assert.equal(dueWording(null, "2026-11-05"), "No date on file");
    assert.equal(dueWording("2026-11-05", "2026-11-05"), "5 November 2026 — due today");
    assert.equal(dueWording("2026-11-13", "2026-11-05"), "13 November 2026 — in 8 days");
    assert.equal(dueWording("2026-11-06", "2026-11-05"), "6 November 2026 — in 1 day");
    assert.equal(dueWording("2026-11-02", "2026-11-05"), "2 November 2026 — 3 days overdue");
    assert.equal(dueWording("2026-11-04", "2026-11-05"), "4 November 2026 — 1 day overdue");
  });

  test("only overdue is called out; unknown stays neutral and is still worded as unknown", () => {
    assert.equal(bucketPill("overdue").tone, "attention");
    assert.equal(bucketPill("unknown").tone, "neutral");
    assert.equal(bucketPill("unknown").label, "No date on file");
    assert.equal(bucketPill("in_range").label, "Due soon");
  });
});

describe("jobs in progress", () => {
  test("completed and cancelled are not in progress; everything else is", () => {
    assert.equal(isOpenJob("completed"), false);
    assert.equal(isOpenJob("cancelled"), false);
    for (const s of ["draft", "tenant_outreach", "awaiting_tenant", "awaiting_scheduling", "scheduled", "engineer_assigned", "in_progress", "remedial_required"]) {
      assert.equal(isOpenJob(s), true, s);
    }
  });

  test("only further work needed is marked for attention", () => {
    assert.equal(jobTone("remedial_required"), "attention");
    assert.equal(jobTone("in_progress"), "active");
    assert.equal(jobTone("awaiting_tenant"), "waiting");
    assert.equal(jobTone("awaiting_scheduling"), "waiting");
  });

  test("open jobs keep their order, are capped, and the full count is reported", () => {
    const jobs = [
      { id: "a", lifecycleStatus: "completed" },
      { id: "b", lifecycleStatus: "scheduled" },
      { id: "c", lifecycleStatus: "in_progress" },
      { id: "d", lifecycleStatus: "cancelled" },
      { id: "e", lifecycleStatus: "awaiting_tenant" },
    ];
    const { shown, total } = openJobs(jobs, 2);
    assert.deepEqual(shown.map((j) => j.id), ["b", "c"]);
    assert.equal(total, 3);
  });
});

describe("how a renewal says work covers it", () => {
  test("only a state with an appointment is called booked", () => {
    assert.equal(renewalWorkLabel("scheduled"), "Work booked");
    assert.equal(renewalWorkLabel("engineer_assigned"), "Work booked");
    for (const s of ["draft", "tenant_outreach", "awaiting_tenant"]) assert.equal(renewalWorkLabel(s), "Request received", s);
    assert.equal(renewalWorkLabel("awaiting_scheduling"), "Access arranged");
    assert.equal(renewalWorkLabel("in_progress"), "Visit in progress");
    assert.equal(renewalWorkLabel("remedial_required"), "Further work needed");
  });
});

describe("one date format", () => {
  test("ISO dates and instants read the same way, and nothing is invented", () => {
    assert.equal(shortDate("2026-11-07"), "7 Nov 2026");
    assert.equal(shortDate(new Date("2026-11-02T10:00:00Z")), "2 Nov 2026");
    assert.equal(shortDate(null), "—");
    assert.equal(shortDate("not a date"), "—");
  });
});
