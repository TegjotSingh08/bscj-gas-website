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
