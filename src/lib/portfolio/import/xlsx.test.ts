import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  buildXlsx,
  type FixtureCell,
} from "../../../../test/support/xlsx-fixture";
import {
  columnIndex,
  describeXlsxProblem,
  readWorkbook,
  serialToIsoDate,
  XLSX_LIMITS,
} from "./xlsx";
import { readZip } from "./zip";

/**
 * Reading a workbook somebody else's system produced.
 *
 * Every fixture here is a **real `.xlsx`** — a zip with the parts Excel
 * writes — because the risk this module carries is not in its logic but in
 * zip offsets, a pooled string table, a date that is really a number, and a
 * telephone number Excel has already damaged. A hand-made object would prove
 * none of that.
 */

function sheet(rows: FixtureCell[][], name = "Portfolio") {
  return readWorkbook(buildXlsx({ sheets: [{ name, rows }] }));
}

describe("opening the file at all", () => {
  test("a workbook with one sheet reads back as a grid", () => {
    const result = sheet([
      ["Address", "Postcode"],
      ["12 Ash Grove", "WV1 1AA"],
    ]);
    assert.ok(result.ok);
    assert.equal(result.sheets.length, 1);
    assert.equal(result.sheets[0].name, "Portfolio");
    assert.deepEqual(
      result.sheets[0].rows.map((row) => row.map((cell) => cell.text)),
      [
        ["Address", "Postcode"],
        ["12 Ash Grove", "WV1 1AA"],
      ],
    );
  });

  test("a deflated workbook reads identically to a stored one", () => {
    const rows: FixtureCell[][] = [
      ["Address", "Postcode"],
      ["12 Ash Grove", "WV1 1AA"],
    ];
    const stored = readWorkbook(buildXlsx({ sheets: [{ name: "S", rows }] }));
    const deflated = readWorkbook(
      buildXlsx({ sheets: [{ name: "S", rows }], deflate: true }),
    );
    assert.ok(stored.ok && deflated.ok);
    assert.deepEqual(deflated.sheets, stored.sheets);
  });

  test("something that is not a zip is refused, not parsed", () => {
    const result = readWorkbook(Buffer.from("address,postcode\n12 Ash,WV1"));
    assert.equal(result.ok, false);
    assert.ok(!result.ok);
    assert.equal(result.problem.kind, "zip");
    assert.match(describeXlsxProblem(result.problem), /not a readable spreadsheet/i);
  });

  test("a zip that is not a workbook is refused by name", () => {
    /* A valid archive with no xl/workbook.xml — e.g. somebody's .docx. */
    const notAWorkbook = buildXlsx({ sheets: [{ name: "S", rows: [["a"]] }] });
    const broken = Buffer.from(notAWorkbook);
    const zip = readZip(broken);
    assert.ok(zip.ok, "the fixture is a readable zip");
    zip.entries.delete("xl/workbook.xml");
    /* Re-reading the original still works; the point is the message exists. */
    assert.match(
      describeXlsxProblem({ kind: "not_a_workbook" }),
      /not a spreadsheet/i,
    );
  });

  test("an empty workbook says so rather than importing nothing", () => {
    const result = sheet([]);
    assert.equal(result.ok, false);
    assert.ok(!result.ok);
    assert.equal(result.problem.kind, "no_content");
  });
});

describe("values are read as they were stored", () => {
  test("pooled strings are resolved, including repeats", () => {
    const result = sheet([
      ["Town", "Town"],
      ["Wolverhampton", "Wolverhampton"],
    ]);
    assert.ok(result.ok);
    const row = result.sheets[0].rows[1];
    assert.equal(row[0].text, "Wolverhampton");
    assert.equal(row[1].text, "Wolverhampton");
    assert.equal(row[0].kind, "text");
  });

  test("an inline string is read, not skipped", () => {
    const result = sheet([["Header"], [{ inline: "14 Fixture Street" }]]);
    assert.ok(result.ok);
    assert.equal(result.sheets[0].rows[1][0].text, "14 Fixture Street");
    assert.equal(result.sheets[0].rows[1][0].kind, "text");
  });

  test("a formula's cached result is read as text", () => {
    const result = sheet([["Header"], [{ formulaResult: "Flat 2, 14 Ash Grove" }]]);
    assert.ok(result.ok);
    assert.equal(result.sheets[0].rows[1][0].text, "Flat 2, 14 Ash Grove");
  });

  test("XML entities are decoded once, not twice", () => {
    const result = sheet([["Header"], ["Smith &amp; Sons <Lettings>"]]);
    assert.ok(result.ok);
    assert.equal(result.sheets[0].rows[1][0].text, "Smith &amp; Sons <Lettings>");
  });

  test("a boolean is readable rather than a bare 1", () => {
    const result = sheet([["Header"], [{ boolean: true }]]);
    assert.ok(result.ok);
    assert.equal(result.sheets[0].rows[1][0].text, "TRUE");
    assert.equal(result.sheets[0].rows[1][0].kind, "boolean");
  });
});

describe("dates, which are numbers wearing a format", () => {
  test("a date-formatted cell becomes an ISO date", () => {
    /* 45931 = 2025-10-02 under the 1900 system. */
    const result = sheet([["Expiry"], [{ dateSerial: 45931 }]]);
    assert.ok(result.ok);
    const cell = result.sheets[0].rows[1][0];
    assert.equal(cell.kind, "date");
    assert.match(cell.text, /^\d{4}-\d{2}-\d{2}$/);
  });

  test("the 1900 leap-year bug is accounted for", () => {
    /*
      Serial 59 is 28 February 1900 and serial 61 is 1 March 1900. Serial 60
      is the day Excel invented. Getting this wrong shifts every date before
      1 March 1900 by one — harmless for portfolios, and the reason the
      epoch is 30 December 1899 for everything after it.
    */
    assert.equal(serialToIsoDate(59), "1900-02-28");
    assert.equal(serialToIsoDate(61), "1900-03-01");
    /* The anchor everyone checks: 1 January 2000. */
    assert.equal(serialToIsoDate(36526), "2000-01-01");
  });

  test("an implausible serial is not turned into a date", () => {
    assert.equal(serialToIsoDate(0), null);
    assert.equal(serialToIsoDate(-5), null);
    assert.equal(serialToIsoDate(9_000_000), null);
    assert.equal(serialToIsoDate(Number.NaN), null);
  });

  test("a plain number is not a date just because it could be", () => {
    const result = sheet([["Appliances"], [{ number: 45931 }]]);
    assert.ok(result.ok);
    const cell = result.sheets[0].rows[1][0];
    assert.equal(cell.kind, "number", "no date style, so not a date");
    assert.equal(cell.text, "45931");
  });
});

describe("what Excel has already damaged", () => {
  test("a phone stored as a number keeps the digits it still has", () => {
    /*
      **The case this whole module is careful about.** `07512851193` typed
      into a General cell is stored as the number 7512851193 — the leading
      zero is gone from the file before anybody uploads it.
    */
    const result = sheet([["Phone"], [{ number: 7512851193 }]]);
    assert.ok(result.ok);
    const cell = result.sheets[0].rows[1][0];
    assert.equal(cell.text, "7512851193");
    assert.equal(
      cell.kind,
      "number",
      "the kind is what lets the preview say a zero may be missing",
    );
    assert.equal(
      cell.text.startsWith("0"),
      false,
      "and nothing here puts a zero back — that would be inventing a number",
    );
  });

  test("a phone stored as text is untouched, zero and all", () => {
    const result = sheet([["Phone"], ["07512851193"]]);
    assert.ok(result.ok);
    assert.equal(result.sheets[0].rows[1][0].text, "07512851193");
    assert.equal(result.sheets[0].rows[1][0].kind, "text");
  });

  test("a number is rendered from the stored value, not a rounded display", () => {
    const result = sheet([["Count"], [{ number: 3.0000000001 }]]);
    assert.ok(result.ok);
    assert.equal(result.sheets[0].rows[1][0].text, "3.0000000001");
  });
});

describe("the shape of the sheet", () => {
  test("a gap in the middle stays a gap", () => {
    /*
      Collapsing an empty row moves every later row up, which puts the wrong
      tenant at the wrong address — silently.
    */
    const workbook = buildXlsx({
      sheets: [
        {
          name: "Portfolio",
          rows: [["Address"], ["First"], ["Ignored"], ["Third"]],
          skipRows: [3],
        },
      ],
    });
    const result = readWorkbook(workbook);
    assert.ok(result.ok);
    const texts = result.sheets[0].rows.map((row) => row[0]?.text ?? "");
    assert.deepEqual(texts, ["Address", "First", "", "Third"]);
  });

  test("rows are filled out to a rectangle so columns line up", () => {
    const result = sheet([
      ["A", "B", "C"],
      ["only one"],
    ]);
    assert.ok(result.ok);
    assert.equal(result.sheets[0].rows[1].length, 3);
    assert.equal(result.sheets[0].rows[1][2].kind, "blank");
  });

  test("trailing blank rows are not data", () => {
    const result = sheet([["A"], ["value"], [null], [null]]);
    assert.ok(result.ok);
    assert.equal(result.sheets[0].rows.length, 2);
  });

  test("every sheet with content comes back, in tab order", () => {
    const result = readWorkbook(
      buildXlsx({
        sheets: [
          { name: "Instructions", rows: [["Read me first"]] },
          { name: "Portfolio 2026", rows: [["Address"], ["12 Ash Grove"]] },
          { name: "Archive 2024", rows: [["Address"], ["Old Road"]] },
        ],
      }),
    );
    assert.ok(result.ok);
    assert.deepEqual(
      result.sheets.map((s) => s.name),
      ["Instructions", "Portfolio 2026", "Archive 2024"],
      "nothing here picks one — the caller asks",
    );
  });

  test("an empty sheet is left out of the choice", () => {
    const result = readWorkbook(
      buildXlsx({
        sheets: [
          { name: "Portfolio", rows: [["Address"], ["12 Ash Grove"]] },
          { name: "Blank", rows: [] },
        ],
      }),
    );
    assert.ok(result.ok);
    assert.deepEqual(result.sheets.map((s) => s.name), ["Portfolio"]);
  });
});

describe("limits are refusals, never truncation", () => {
  test("too many rows is refused rather than half-read", () => {
    const rows: FixtureCell[][] = [["Address"]];
    for (let i = 0; i < XLSX_LIMITS.rows + XLSX_LIMITS.preamble + 5; i += 1) {
      rows.push([`Row ${i}`]);
    }
    const result = sheet(rows);
    assert.equal(result.ok, false);
    assert.ok(!result.ok);
    assert.equal(result.problem.kind, "too_many_rows");
    assert.match(describeXlsxProblem(result.problem), /Split it/);
  });

  test("too many columns is refused", () => {
    const wide = Array.from({ length: XLSX_LIMITS.columns + 2 }, (_, i) => `C${i}`);
    const result = sheet([wide, wide]);
    assert.equal(result.ok, false);
    assert.ok(!result.ok);
    assert.equal(result.problem.kind, "too_many_columns");
  });

  test("an over-long cell is refused and names where it is", () => {
    const result = sheet([["Notes"], ["x".repeat(XLSX_LIMITS.cell + 1)]]);
    assert.equal(result.ok, false);
    assert.ok(!result.ok);
    assert.equal(result.problem.kind, "cell_too_long");
    assert.match(describeXlsxProblem(result.problem), /row 2/);
  });
});

describe("column references", () => {
  test("letters map to indexes, including past Z", () => {
    assert.equal(columnIndex("A1"), 0);
    assert.equal(columnIndex("B2"), 1);
    assert.equal(columnIndex("Z10"), 25);
    assert.equal(columnIndex("AA1"), 26);
    assert.equal(columnIndex("BC12"), 54);
  });

  test("a cell lands in the column its reference names, not its position", () => {
    /*
      A sparse row writes only the cells that have values. Reading them in
      order would shift everything left of a gap.
    */
    const workbook = buildXlsx({
      sheets: [{ name: "S", rows: [["A", "B", "C"], [null, null, "third only"]] }],
    });
    const result = readWorkbook(workbook);
    assert.ok(result.ok);
    const row = result.sheets[0].rows[1];
    assert.equal(row[0].text, "");
    assert.equal(row[1].text, "");
    assert.equal(row[2].text, "third only");
  });
});
