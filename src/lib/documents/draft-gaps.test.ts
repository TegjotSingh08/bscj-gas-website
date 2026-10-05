import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { gapsFromFields } from "./draft-gaps";

describe("what a submitted record left blank", () => {
  test("blank, whitespace and missing all count as a gap", () => {
    assert.deepEqual(gapsFromFields({}), { landlordAddress: true, landlordPostcode: true });
    assert.deepEqual(gapsFromFields({ landlordAddress: "  ", landlordPostcode: "" }), {
      landlordAddress: true,
      landlordPostcode: true,
    });
  });

  test("an address that was typed is not a gap — and a property address is never substituted", () => {
    const gaps = gapsFromFields({ landlordAddress: "1 Landlord Road", jobAddress: "3 Bee Street", landlordPostcode: "" });
    assert.deepEqual(gaps, { landlordAddress: false, landlordPostcode: true });
  });

  test("garbage input is a gap, not a crash", () => {
    assert.deepEqual(gapsFromFields(null), { landlordAddress: true, landlordPostcode: true });
    assert.deepEqual(gapsFromFields("x"), { landlordAddress: true, landlordPostcode: true });
  });
});
