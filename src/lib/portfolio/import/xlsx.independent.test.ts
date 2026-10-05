import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { readWorkbook } from "./xlsx";

/**
 * Workbooks written by Python's `zipfile`, not by this codebase's fixture
 * builder (`test/fixtures/xlsx-independent/make.py`). They carry shapes that
 * Excel emits and the in-repo builder never did: styled-but-empty cells
 * written as `<c r= s=/>`, an empty self-closing `<row/>`, formulas with and
 * without a cached value, numeric character references and the 1904 date
 * system.
 */

function load(name: string) {
  const result = readWorkbook(
    readFileSync(join(process.cwd(), "test/fixtures/xlsx-independent", name)),
  );
  assert.ok(result.ok, "the workbook opens");
  return result.sheets[0];
}

const texts = (rows: { text: string }[][]) => rows.map((r) => r.map((c) => c.text));

describe("workbooks from an independent writer", () => {
  test("a styled empty cell does not swallow the cell after it", () => {
    const rows = texts(load("styled-empty-cells.xlsx").rows);
    assert.deepEqual(rows[1].slice(0, 3), ["", "WV1 1AA", "07512851193"]);
  });

  test("an empty self-closing row does not swallow the next row", () => {
    const rows = texts(load("styled-empty-cells.xlsx").rows);
    assert.equal(rows[3][0], "Flat 2, 14 Ash Grove");
  });

  test("hostile character references cannot crash the reader", () => {
    const rows = texts(load("styled-empty-cells.xlsx").rows);
    assert.match(rows[3][1], /^R&D 😀/);
  });

  test("formula cells are flagged, with or without a cached value", () => {
    const cells = load("styled-empty-cells.xlsx").rows[3];
    assert.equal(cells[2].formula, true);
    assert.equal(cells[2].text, "2");
    assert.equal(cells[3].formula, true);
    assert.equal(cells[3].text, "");
    assert.equal(load("styled-empty-cells.xlsx").rows[1][1].formula, undefined);
  });

  test("the 1904 date system is honoured", () => {
    /* 44538 days after 1 Jan 1904 is 2025-12-09 (python date arithmetic), not the 1900-system reading. */
    const cell = load("date1904.xlsx").rows[1][3];
    assert.equal(cell.kind, "date");
    assert.equal(cell.text, "2025-12-09");
  });
});

import { gridFromSheet, describeValueConcerns } from "./workbook";

describe("what is refused or reported", () => {
  const open = (name: string) =>
    readWorkbook(readFileSync(join(process.cwd(), "test/fixtures/xlsx-independent", name)));

  test("a part that expands past the cap is refused, not inflated", () => {
    const result = open("bomb-single-part.xlsx");
    assert.ok(!result.ok);
    assert.equal(result.problem.kind, "zip");
  });

  test("parts that are each fine but together too big are refused", () => {
    const result = open("bomb-total.xlsx");
    assert.ok(!result.ok);
    assert.equal(result.problem.kind, "zip");
  });

  test("a truncated workbook fails clearly instead of throwing", () => {
    const bytes = readFileSync(
      join(process.cwd(), "test/fixtures/xlsx-independent/styled-empty-cells.xlsx"),
    );
    for (const cut of [10, bytes.length >> 1, bytes.length - 5]) {
      const result = readWorkbook(bytes.subarray(0, cut));
      assert.ok(!result.ok, `cut at ${cut}`);
    }
  });

  test("a formula is reported with its spreadsheet row, never calculated", () => {
    const sheet = load("styled-empty-cells.xlsx");
    const grid = gridFromSheet(sheet, 0);
    const concerns = describeValueConcerns(grid, { postcode: 1, tenantPhone: 2 } as never);
    assert.deepEqual(
      concerns.map((c) => [c.kind, c.sourceRow]),
      [["formula", 4]],
    );
    assert.equal(grid.rows[1][2], "2", "cached result shown, flagged");
  });
});

describe("namespace-prefixed workbooks", () => {
  test("elements under a prefix bound to the spreadsheet namespace are read", () => {
    const rows = texts(load("prefixed-namespaces.xlsx").rows);
    assert.deepEqual(rows[0], ["Address", "Postcode", ""]);
    assert.deepEqual(rows[2], ["14 Ash Grove", "", "after"]);
  });

  test("an unrelated namespace's row/c/t elements are not data", () => {
    const flat = texts(load("prefixed-namespaces.xlsx").rows).flat();
    assert.ok(!flat.includes("NOT DATA"));
  });
});
