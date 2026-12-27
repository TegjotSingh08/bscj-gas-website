import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { renderTenantInvitationEmail } from "./tenant-scheduling";

describe("the invitation subject follows the product", () => {
  const base = {
    reference: "BSCJ-ABC123", address: "7 Bee Street", postcode: "WV7 7BB",
    productName: "Annual Boiler Service", appointmentMinutes: 60, requestedBy: null, privacyLink: "https://example.invalid/schedule/privacy",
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

describe("the day a link stops working is the London day", () => {
  const facts = {
    reference: "BSCJ-ABC123", address: "7 Bee Street", postcode: "WV7 7BB",
    productName: "Annual Boiler Service", appointmentMinutes: 60, requestedBy: null, privacyLink: "https://example.invalid/schedule/privacy",
    link: "https://example.invalid/schedule/x", timeZone: "Europe/London",
  };
  test("half past eleven at night in UTC is already tomorrow in summer", () => {
    const email = renderTenantInvitationEmail({ ...facts, expiresAt: new Date("2026-06-30T23:30:00Z") });
    assert.match(email.text, /stops working on [^.]*1 July 2026/);
  });
  test("and the same instant in winter is still that day", () => {
    const email = renderTenantInvitationEmail({ ...facts, expiresAt: new Date("2026-12-31T23:30:00Z") });
    assert.match(email.text, /stops working on [^.]*31 December 2026/);
  });
});
