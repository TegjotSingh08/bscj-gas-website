import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { cardOnlyProblems } from "./method-config";

/**
 * Shape taken from a real `GET /v1/payment_method_configurations/{id}` response for
 * the BSCJ sandbox's *default* configuration on 22 October 2026 (identifiers
 * removed): 16 of its 41 methods were on, including Klarna and Link.
 */
const DEFAULT: Record<string, unknown> = JSON.parse(
  readFileSync(new URL("./default-configuration.fixture.json", import.meta.url), "utf8"),
);

function cardOnly(overrides: Record<string, "on" | "off"> = {}) {
  const config: Record<string, unknown> = { ...DEFAULT };
  for (const [name, value] of Object.entries(config)) {
    if (typeof value === "object" && value !== null && "display_preference" in value) {
      config[name] = { available: true, display_preference: { preference: "off", value: "off" } };
    }
  }
  const set = (name: string, value: "on" | "off") =>
    (config[name] = { available: true, display_preference: { preference: value, value } });
  set("card", "on");
  for (const [name, value] of Object.entries(overrides)) set(name, value);
  return config;
}

describe("a configuration is acceptable only if it is cards and card wallets", () => {
  test("the real default configuration is refused, and names Klarna and Link", () => {
    const problems = cardOnlyProblems(DEFAULT);
    assert.ok(problems.includes("klarna is not off"));
    assert.ok(problems.includes("link is not off"));
    assert.ok(problems.includes("revolut_pay is not off"));
  });

  test("card only is accepted", () => {
    assert.deepEqual(cardOnlyProblems(cardOnly()), []);
  });

  test("Apple Pay and Google Pay may be on: they are card payments", () => {
    assert.deepEqual(cardOnlyProblems(cardOnly({ apple_pay: "on", google_pay: "on" })), []);
  });

  test("Link on is refused even beside card: it can be funded from a bank account", () => {
    assert.deepEqual(cardOnlyProblems(cardOnly({ link: "on" })), ["link is not off"]);
  });

  test("any other method turned on is refused, including one Stripe adds later", () => {
    assert.deepEqual(cardOnlyProblems(cardOnly({ klarna: "on" })), ["klarna is not off"]);
    const withNew = { ...cardOnly(), some_new_method: { available: true, display_preference: { value: "on" } } };
    assert.deepEqual(cardOnlyProblems(withNew), ["some_new_method is not off"]);
  });

  test("a configuration that does not say card is on, is inactive, is live, or omits Link is refused", () => {
    assert.ok(cardOnlyProblems(cardOnly({ card: "off" })).includes("card is not on"));
    assert.ok(cardOnlyProblems({ ...cardOnly(), active: false }).includes("the configuration is not active"));
    assert.ok(cardOnlyProblems({ ...cardOnly(), livemode: true }).includes("not a test-mode configuration"));
    const withoutLink = cardOnly();
    delete withoutLink.link;
    assert.ok(cardOnlyProblems(withoutLink).some((p) => p.startsWith("link is not described")));
  });

  test("anything unreadable is refused", () => {
    assert.ok(cardOnlyProblems(null).length > 0);
    assert.ok(cardOnlyProblems("nope").length > 0);
    assert.ok(cardOnlyProblems({ error: { message: "no such configuration" } }).length > 0);
  });
});
