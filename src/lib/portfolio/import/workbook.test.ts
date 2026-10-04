import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { buildXlsx, type FixtureCell } from "../../../../test/support/xlsx-fixture";
import { readWorkbook, type Sheet } from "./xlsx";
import {
  describeValueConcerns,
  gridFromSheet,
  proposeHeaderRow,
  sheetChoiceIsObvious,
  summariseConcerns,
  summariseSheets,
} from "./workbook";

/**
 * Four agencies, four export shapes, one importer.
 *
 * The point of these is generality. None of the fixtures below is modelled on
 * a real agency, none is named in the code, and the importer has no branch
 * that knows about any of them — what differs between them is a mapping and a
 * header row, which are data.
 */

function sheetsOf(spec: Parameters<typeof buildXlsx>[0]): Sheet[] {
  const result = readWorkbook(buildXlsx(spec));
  assert.ok(result.ok, "the fixture workbook reads");
  return result.sheets;
}

/** Headings on row 1, separate address columns. The tidy case. */
const TIDY: FixtureCell[][] = [
  ["House or name", "Street", "Town", "Postcode", "Landlord name", "Landlord phone"],
  ["12", "Ash Grove", "Wolverhampton", "WV1 1AA", "A Fixture-Owner", "01900000001"],
  ["14", "Ash Grove", "Wolverhampton", "WV1 1AB", "B Fixture-Owner", "01900000002"],
];

/** A title, a date stamp, a blank row, then headings. One address column. */
const PREAMBLE: FixtureCell[][] = [
  ["FIXTURE LETTINGS — MANAGED PORTFOLIO"],
  ["Exported 2 October 2026"],
  [null],
  ["Property address", "Post code", "Owner", "Owner phone", "Expiry"],
  ["Flat 2, 14 Ash Grove, Wolverhampton", "WV1 1AA", "A Fixture-Owner", "01900000001", { dateSerial: 46000 }],
];

/** Headings nobody would guess, and a phone Excel has already damaged. */
const RENAMED: FixtureCell[][] = [
  ["Ref", "Addr1", "Addr2", "City", "PC", "Owner", "Mob"],
  ["P-001", "Flat 2", "Ash Grove", "Wolverhampton", "WV1 1AA", "A Fixture-Owner", { number: 7512851193 }],
];

describe("choosing a sheet is the person's decision", () => {
  test("one sheet is obvious; more than one is not", () => {
    const one = summariseSheets(sheetsOf({ sheets: [{ name: "Portfolio", rows: TIDY }] }));
    assert.equal(sheetChoiceIsObvious(one), true);

    const several = summariseSheets(
      sheetsOf({
        sheets: [
          { name: "Portfolio 2026", rows: TIDY },
          { name: "Archive 2024", rows: TIDY },
        ],
      }),
    );
    assert.equal(
      sheetChoiceIsObvious(several),
      false,
      "importing last year's archive over this year is the failure this prevents",
    );
  });

  test("each sheet is described well enough to choose between them", () => {
    const summaries = summariseSheets(
      sheetsOf({
        sheets: [
          { name: "Instructions", rows: [["Please complete the tab to the right"]] },
          { name: "Portfolio", rows: TIDY },
        ],
      }),
    );

    assert.deepEqual(summaries.map((s) => s.name), ["Instructions", "Portfolio"]);
    assert.equal(summaries[1].rows, 3);
    assert.equal(summaries[1].columns, 6);
    assert.ok(summaries[1].sample[0].includes("Postcode"), "the sample shows real content");

    assert.equal(summaries[0].proposal.confidence, "uncertain", "a prose sheet is not headings");
    assert.equal(summaries[1].proposal.confidence, "clear");
  });
});

describe("proposing the header row", () => {
  test("headings on the first row are found and called clear", () => {
    const [sheet] = sheetsOf({ sheets: [{ name: "S", rows: TIDY }] });
    const proposal = proposeHeaderRow(sheet.rows);
    assert.equal(proposal.row, 0);
    assert.equal(proposal.confidence, "clear");
    assert.ok(proposal.recognised >= 3);
  });

  test("a title, a date stamp and a blank row are skipped over", () => {
    const [sheet] = sheetsOf({ sheets: [{ name: "S", rows: PREAMBLE }] });
    const proposal = proposeHeaderRow(sheet.rows);
    assert.equal(proposal.row, 3, "the fourth row carries the headings");
    assert.equal(proposal.confidence, "clear");
    assert.match(proposal.reason, /Row 4/);
  });

  test("headings nobody recognises are proposed but marked uncertain", () => {
    const [sheet] = sheetsOf({
      sheets: [{ name: "S", rows: [["Ref", "Col B", "Col C"], ["x", "y", "z"]] }],
    });
    const proposal = proposeHeaderRow(sheet.rows);
    assert.equal(proposal.confidence, "uncertain");
    assert.match(proposal.reason, /Check this is the right row|Check it/);
  });

  test("a wide title row does not beat a narrower real header", () => {
    /*
      A title spanning the sheet is the widest row and recognises nothing.
      Scoring by width rather than by recognition would pick it every time.
    */
    const [sheet] = sheetsOf({
      sheets: [
        {
          name: "S",
          rows: [
            ["FIXTURE LETTINGS MANAGED PORTFOLIO EXPORT", "", "", "", "", ""],
            ["Postcode", "Landlord name", "Landlord phone"],
            ["WV1 1AA", "A Fixture-Owner", "01900000001"],
          ],
        },
      ],
    });
    assert.equal(proposeHeaderRow(sheet.rows).row, 1);
  });

  test("an empty sheet does not crash the proposal", () => {
    const proposal = proposeHeaderRow([]);
    assert.equal(proposal.row, 0);
    assert.equal(proposal.confidence, "uncertain");
  });
});

describe("the grid handed to the existing importer", () => {
  test("it is plain strings, so nothing downstream learns a workbook exists", () => {
    const [sheet] = sheetsOf({ sheets: [{ name: "S", rows: TIDY }] });
    const grid = gridFromSheet(sheet, 0);

    assert.deepEqual(grid.headers, [
      "House or name",
      "Street",
      "Town",
      "Postcode",
      "Landlord name",
      "Landlord phone",
    ]);
    assert.equal(grid.rows.length, 2);
    assert.deepEqual(grid.rows[0], [
      "12",
      "Ash Grove",
      "Wolverhampton",
      "WV1 1AA",
      "A Fixture-Owner",
      "01900000001",
    ]);
    for (const row of grid.rows) {
      for (const value of row) assert.equal(typeof value, "string");
    }
  });

  test("rows above the headings are kept, not thrown away", () => {
    const [sheet] = sheetsOf({ sheets: [{ name: "S", rows: PREAMBLE }] });
    const grid = gridFromSheet(sheet, 3);

    assert.equal(grid.rows.length, 1);
    assert.equal(grid.headers[0], "Property address");
    assert.equal(
      grid.skipped.length,
      2,
      "the title and the date stamp are shown as skipped so somebody can notice if they were data",
    );
    assert.match(grid.skipped[0][0], /FIXTURE LETTINGS/);
  });

  test("a date cell arrives as an ISO date, not a serial", () => {
    const [sheet] = sheetsOf({ sheets: [{ name: "S", rows: PREAMBLE }] });
    const grid = gridFromSheet(sheet, 3);
    const expiry = grid.rows[0][4];
    assert.match(expiry, /^\d{4}-\d{2}-\d{2}$/, `got ${expiry}`);
  });

  test("blank spacing rows after the headings are dropped", () => {
    const [sheet] = sheetsOf({
      sheets: [
        {
          name: "S",
          rows: [
            ["Postcode", "Landlord name"],
            ["WV1 1AA", "A Fixture-Owner"],
            [null, null],
            ["WV1 1AB", "B Fixture-Owner"],
          ],
        },
      ],
    });
    const grid = gridFromSheet(sheet, 0);
    assert.equal(grid.rows.length, 2);
    assert.equal(grid.rows[1][0], "WV1 1AB");
  });

  test("a header row past the end does not produce nonsense", () => {
    const [sheet] = sheetsOf({ sheets: [{ name: "S", rows: TIDY }] });
    const grid = gridFromSheet(sheet, 999);
    assert.equal(grid.rows.length, 0);
    assert.ok(Array.isArray(grid.headers));
  });
});

describe("values the spreadsheet has already damaged", () => {
  test("a phone stored as a number is reported, and not repaired", () => {
    const [sheet] = sheetsOf({ sheets: [{ name: "S", rows: RENAMED }] });
    const grid = gridFromSheet(sheet, 0);
    const concerns = describeValueConcerns(grid, { landlordPhone: 6 });

    assert.equal(concerns.length, 1);
    assert.equal(concerns[0].row, 1);
    assert.equal(concerns[0].heading, "Mob");
    assert.equal(concerns[0].value, "7512851193");
    assert.equal(
      concerns[0].value.startsWith("0"),
      false,
      "the missing zero is not added — that would be inventing a phone number",
    );
    assert.match(concerns[0].message, /already gone from the file/);
    assert.match(concerns[0].message, /Format the column as text/);
  });

  test("the same column stored as text raises nothing", () => {
    const [sheet] = sheetsOf({ sheets: [{ name: "S", rows: TIDY }] });
    const grid = gridFromSheet(sheet, 0);
    assert.deepEqual(
      describeValueConcerns(grid, { landlordPhone: 5 }),
      [],
    );
  });

  test("a column where a number is legitimate is not reported", () => {
    /*
      A house number stored as a number is correct — `12` is twelve and has
      no leading zero to lose. Reporting it would train people to click past
      the warning that matters, which is the one on a telephone number.
    */
    const [sheet] = sheetsOf({
      sheets: [
        { name: "S", rows: [["House or name", "Postcode"], [{ number: 12 }, "WV1 1AA"]] },
      ],
    });
    const grid = gridFromSheet(sheet, 0);
    assert.deepEqual(describeValueConcerns(grid, { houseOrName: 0 }), []);
    assert.equal(grid.rows[0][0], "12", "and the value still arrives");
  });

  test("an unmapped column raises nothing, however it is stored", () => {
    const [sheet] = sheetsOf({ sheets: [{ name: "S", rows: RENAMED }] });
    const grid = gridFromSheet(sheet, 0);
    assert.deepEqual(describeValueConcerns(grid, {}), []);
  });

  test("the summary names the columns and claims no repair", () => {
    const [sheet] = sheetsOf({ sheets: [{ name: "S", rows: RENAMED }] });
    const grid = gridFromSheet(sheet, 0);
    const summary = summariseConcerns(
      describeValueConcerns(grid, { landlordPhone: 6 }),
    );
    assert.ok(summary);
    assert.match(summary, /“Mob”/);
    assert.match(summary, /none has been added/);
    assert.equal(summariseConcerns([]), null);
  });
});

describe("four differently shaped exports, one mechanism", () => {
  /*
    No branch anywhere knows which of these it is looking at. What differs is
    the header row and the mapping — both data, both editable on a screen.
  */
  const shapes: [string, FixtureCell[][], number][] = [
    ["separate address columns, headings first", TIDY, 0],
    ["title and date stamp before the headings", PREAMBLE, 3],
    ["headings nobody would guess", RENAMED, 0],
    [
      "one address column and a trailing notes column",
      [
        ["Address", "Postcode", "Landlord", "Notes"],
        ["Flat 2, 14 Ash Grove, Wolverhampton", "WV1 1AA", "A Fixture-Owner", "Key safe at side gate"],
      ],
      0,
    ],
  ];

  for (const [description, rows, headerRow] of shapes) {
    test(`${description} produces a usable grid`, () => {
      const [sheet] = sheetsOf({ sheets: [{ name: "Export", rows }] });
      const proposal = proposeHeaderRow(sheet.rows);
      assert.equal(
        proposal.row,
        headerRow,
        `proposed row ${proposal.row + 1}, expected ${headerRow + 1}`,
      );

      const grid = gridFromSheet(sheet, proposal.row);
      assert.ok(grid.headers.length >= 3);
      assert.ok(grid.rows.length >= 1);
      assert.equal(
        grid.rows[0].length,
        grid.headers.length,
        "every row is the width of the header",
      );
    });
  }
});
