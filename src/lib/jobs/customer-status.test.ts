import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { customerStatusLabel, describeCustomerStatus } from "./customer-status";

const ALL = [
  "draft", "tenant_outreach", "awaiting_tenant", "scheduled",
  "engineer_assigned", "in_progress", "remedial_required", "completed", "cancelled",
];

describe("customer-facing job status", () => {
  test("no lifecycle value leaks as an internal word", () => {
    for (const status of ALL) {
      const label = customerStatusLabel(status);
      assert.ok(!/_/.test(label), status);
      assert.ok(label[0] === label[0].toUpperCase(), `${status} starts with a capital`);
    }
  });

  test("a completed job does not talk about contacting the tenant", () => {
    assert.ok(!/tenant/i.test(describeCustomerStatus("completed").detail));
  });

  test("an unknown value is a neutral line, not the raw enum", () => {
    assert.equal(customerStatusLabel("something_new"), "Request received");
  });
});
