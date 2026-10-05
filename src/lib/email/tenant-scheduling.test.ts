import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { renderTenantInvitationEmail } from "./tenant-scheduling";

describe("the invitation subject follows the product", () => {
  const base = {
    reference: "BSCJ-ABC123", address: "7 Bee Street", postcode: "WV7 7BB",
    productName: "Annual Boiler Service", appointmentMinutes: 60, organisationName: null,
    link: "https://example.invalid/schedule/x", expiresAt: new Date("2026-11-01T00:00:00Z"), timeZone: "Europe/London",
  };
  test("a boiler-service-only booking is not a gas safety appointment", () => {
    assert.equal(renderTenantInvitationEmail({ ...base, gasSafetyRecord: false }).subject, "Choose a time for your appointment");
  });
  test("the established wording stays for the certificate, and when not said", () => {
    assert.match(renderTenantInvitationEmail({ ...base, gasSafetyRecord: true }).subject, /gas safety appointment/);
    assert.match(renderTenantInvitationEmail(base).subject, /gas safety appointment/);
  });
});
