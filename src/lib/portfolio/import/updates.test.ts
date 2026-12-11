import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { classifyField, mergeLast, parseLast, samePhoneNumber, sourceSlug, worst } from "./updates";
import { chosenMappingFrom, mergeMappings } from "./mapping";

describe("comparing a file with the record and with the last import", () => {
  test("a blank cell is never a difference", () => {
    assert.equal(classifyField("01902 000001", "", "01902 000001"), "same");
    assert.equal(classifyField("01902 000001", "   ", undefined), "same");
  });
  test("a blank held value is filled", () => {
    assert.equal(classifyField(null, "01902 000001", undefined), "safe");
  });
  test("only the file moved: safe", () => {
    assert.equal(classifyField("Old Co", "New Co", "Old Co"), "safe");
  });
  test("only the record moved, and the file is the old one: stale", () => {
    assert.equal(classifyField("Edited Co", "Old Co", "Old Co"), "stale");
  });
  test("both moved, or nothing to compare with: review", () => {
    assert.equal(classifyField("Edited Co", "New Co", "Old Co"), "review");
    assert.equal(classifyField("Held Co", "New Co", undefined), "review");
  });
  test("phones compare as numbers, not strings", () => {
    assert.equal(classifyField("+441902000001", "01902 000001", undefined, samePhoneNumber), "same");
  });
  test("the worst status of a group decides it", () => {
    assert.equal(worst(["safe", "review"]), "review");
    assert.equal(worst(["stale", "stale"]), "stale");
    assert.equal(worst(["stale", "safe"]), "safe");
  });
});

describe("what is remembered", () => {
  test("merging refreshes only the groups named", () => {
    const next = mergeLast({ landlord: { name: "A", phone: "1" } }, { landlord: { phone: "2" }, tenant: { name: "T" } }, ["landlord"]);
    assert.deepEqual(next, { landlord: { name: "A", phone: "2" } });
  });
  test("a stored value that is not the expected shape reads as nothing remembered", () => {
    assert.deepEqual(parseLast("junk"), {});
    assert.deepEqual(parseLast({ landlord: { name: 5, phone: "1" }, tenant: 7 }), { landlord: { phone: "1" } });
  });
  test("a source label becomes a bounded slug, and none is the default", () => {
    assert.equal(sourceSlug("  Reapit Export (2026)! "), "reapit-export-2026");
    assert.equal(sourceSlug(""), "default");
    assert.equal(sourceSlug(undefined), "default");
    assert.ok(sourceSlug("x".repeat(200)).length <= 40);
  });
});

describe("column meanings confirmed by the agency", () => {
  test("their meaning for a heading replaces BSCJ's for that heading, and a key they set replaces BSCJ's key", () => {
    const merged = mergeMappings({ postcode: "PC", landlordName: "Owner" }, { landlordName: "Proprietor", street: "Owner" });
    assert.deepEqual(merged, { postcode: "PC", landlordName: "Proprietor", street: "Owner" });
  });
  test("posted choices are an allow-list of real column keys", () => {
    const form = new Map<string, unknown>([["map-0", "postcode"], ["map-1", "nonsense"], ["map-2", ""]]);
    assert.deepEqual(chosenMappingFrom({ get: (name) => form.get(name) }, ["PC", "X", "Y"]), { postcode: "PC" });
    assert.equal(chosenMappingFrom({ get: () => null }, ["PC"]), null);
  });
});
