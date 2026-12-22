import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

/** A fictional certificate must say so on the page, and a real one must never be stamped. */
const html = readFileSync(path.resolve(import.meta.dirname, "../../../vendor/cp12-generator/index.html"), "utf8");
const source = /function isSpecimenNumber\(value\)\{[\s\S]*?\n\}/.exec(html)?.[0];
assert.ok(source, "the generator defines isSpecimenNumber");
const isSpecimen = new Function(`${source}; return isSpecimenNumber;`)() as (value: unknown) => boolean;

describe("the demonstration banner on certificates", () => {
  test("is printed for every demonstration and test number", () => {
    for (const no of ["DEMO-NOT-VALID-0001", "TEST-NOT-VALID-0001", "TEST-NOT-VALID", "  test-not-valid-0002 "]) assert.equal(isSpecimen(no), true, no);
  });

  test("is never printed for any other number", () => {
    for (const no of ["", null, undefined, "0001", "BSCJ-0001", "CP12-2026-001", "TEST-0001", "DEMO-1", "A-TEST-NOT-VALID-1", "NOT-VALID-1"]) assert.equal(isSpecimen(no), false, String(no));
  });

  test("is what the PDF renderer asks, and the only place it is decided", () => {
    assert.match(html, /if\(certNoEl && isSpecimenNumber\(certNoEl\.value\)\)\{/);
    assert.equal(html.match(/NOT-VALID\/i\.test/g)?.length, 1);
  });
});
