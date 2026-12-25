import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { contactSummary, encodeRow, needsOwnForm, parseRows, parseSelection, rowSubmissionKey, servicesOverlap, tenantRoute } from "./batch-request";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

describe("what a batch may submit", () => {
  test("a selection is distinct ids, and nothing that is not an id", () => {
    assert.deepEqual(parseSelection([A, B, A, "x", "' or 1=1"]), [A, B]);
    assert.deepEqual(parseSelection(A.toUpperCase()), [A]);
    assert.deepEqual(parseSelection(undefined), []);
  });

  test("one unreadable row refuses the whole form", () => {
    const good = encodeRow({ propertyId: A, applianceCount: 2, seenPence: 4500 });
    assert.deepEqual(parseRows([good, good]), [{ propertyId: A, applianceCount: 2, seenPence: 4500 }]);
    for (const bad of [`${A}|0|4500`, `${A}|13|4500`, `${A}|1.5|4500`, `${A}|1|`, `${A}||4500`, `${A}|1|-1`, `${A}|1|4500|x`, "nope|1|4500", ""]) {
      assert.equal(parseRows([good, bad]), null, bad);
    }
  });

  test("the same page asking for another service is new work, not a retry", () => {
    assert.equal(rowSubmissionKey(B, A, "cp12"), rowSubmissionKey(B, A, "cp12"));
    assert.notEqual(rowSubmissionKey(B, A, "cp12"), rowSubmissionKey(B, A, "boiler-service"));
  });
});

test("open work covers a service when any part of it is the same", () => {
  assert.equal(servicesOverlap("cp12", "cp12"), true);
  assert.equal(servicesOverlap("cp12", "cp12-boiler-service"), true);
  assert.equal(servicesOverlap("cp12-boiler-service", "cp12"), true, "the bundle would buy a second CP12");
  assert.equal(servicesOverlap("cp12", "boiler-service"), false);
  assert.equal(servicesOverlap("cp12", "something-else"), false);
});

describe("how each tenant hears", () => {
  test("the route follows the tenant's channel, never the other one", () => {
    assert.equal(tenantRoute({ email: "t@example.invalid", channel: "email", canText: false }), "email");
    assert.equal(tenantRoute({ email: null, channel: "email", canText: true }), "no_email");
    assert.equal(tenantRoute({ email: "t@example.invalid", channel: "sms", canText: false }), "no_text");
    assert.equal(tenantRoute({ email: null, channel: "sms", canText: true }), "text");
  });

  test("the count is stated in words before anything is sent", () => {
    assert.equal(contactSummary(["email", "email", "email", "no_email", "no_email"]), "3 tenants will be emailed a link; 2 have no email, so BSCJ will contact them directly.");
    assert.equal(contactSummary(["no_email"]), "1 tenant has no email, so BSCJ will contact them directly.");
    assert.equal(contactSummary([]), "");
  });

  test("anything but a tenant BSCJ contacts goes to its own form", () => {
    const tenant = { phone: "07700900111", email: null, channel: "email" };
    const base = { occupancy: "unconfirmed", tenant, lastVisitUsedKeys: false };
    assert.equal(needsOwnForm(base), null);
    assert.match(needsOwnForm({ ...base, occupancy: "vacant" })!, /vacant/);
    assert.match(needsOwnForm({ ...base, tenant: null })!, /No tenant/);
    assert.match(needsOwnForm({ ...base, tenant: { ...tenant, phone: null } })!, /No phone or email/);
    assert.match(needsOwnForm({ ...base, tenant: { ...tenant, channel: "office" } })!, /yourself/);
    assert.match(needsOwnForm({ ...base, lastVisitUsedKeys: true })!, /Keys/);
  });
});
