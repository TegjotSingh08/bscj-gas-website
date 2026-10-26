import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { accessInputFromForm, londonLocalToIso, toLondonLocalInput } from "./form";

describe("collection windows are UK local time, in summer and winter", () => {
  test("a summer time is one hour behind in UTC, and round-trips", () => {
    assert.equal(londonLocalToIso("2026-07-03T09:00"), "2026-07-03T08:00:00.000Z");
    assert.equal(toLondonLocalInput(new Date("2026-07-03T08:00:00.000Z")), "2026-07-03T09:00");
  });

  test("a winter time is the same in UTC, and round-trips", () => {
    assert.equal(londonLocalToIso("2026-11-03T09:00"), "2026-11-03T09:00:00.000Z");
    assert.equal(toLondonLocalInput(new Date("2026-11-03T09:00:00.000Z")), "2026-11-03T09:00");
  });

  test("garbage is flagged invalid, never guessed; empty is absent", () => {
    assert.equal(londonLocalToIso("tomorrow"), "invalid");
    assert.equal(londonLocalToIso(""), undefined);
    assert.equal(toLondonLocalInput(null), null);
  });
});

describe("the form reader", () => {
  const form = (entries: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(entries)) f.set(k, v);
    return f;
  };

  test("the tenant route (or no choice) means no access arrangement", () => {
    assert.equal(accessInputFromForm(form({ accessChoice: "tenant" })), null);
    assert.equal(accessInputFromForm(form({})), null);
  });

  test("another route is read field by field, with nothing defaulted", () => {
    const input = accessInputFromForm(form({ accessChoice: "key_safe", occupancy: "vacant", safeCode: "1234" }));
    assert.equal(input?.method, "key_safe");
    assert.equal(input?.occupancy, "vacant");
    assert.equal(input?.safeCode, "1234");
    assert.equal(input?.safeLocation, undefined);
    assert.equal(input?.occupierEntryConfirmed, false);
  });
});
