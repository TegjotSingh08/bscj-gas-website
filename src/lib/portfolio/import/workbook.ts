import { columnFor, type ColumnKey } from "./columns";
import type { Cell, CellKind, Sheet } from "./xlsx";

/**
 * Turning a workbook into the grid the importer already knows how to read —
 * and refusing to make the choices that are not this code's to make.
 *
 * A CSV arrives as one grid with its headings on the first line. A workbook
 * arrives as several sheets, each of which may open with a title, a blank
 * row and a date stamp before the headings start. Two decisions therefore
 * exist that have no equivalent in the CSV path:
 *
 * 1. **Which sheet.** Never decided here. Every sheet with content is
 *    summarised and the person picks. A workbook called `Portfolio` next to
 *    one called `Archive 2024` is exactly the case where guessing right most
 *    of the time is worse than asking every time.
 * 2. **Which row is the headings.** *Proposed* here, with a reason and a
 *    confidence, and always shown with its neighbours so it can be moved. A
 *    proposal is not a decision.
 *
 * The third thing this does is report what the file has already lost. Excel
 * stores `07512851193` typed into a General cell as the number 7512851193,
 * and no amount of care downstream can recover that zero — it is not in the
 * file. **Nothing here adds one.** The cell is reported, the preview says so,
 * and somebody fixes it at source or types it in.
 *
 * Pure. The grid it produces is `string[][]`, which is what `rows.ts` and
 * `plan.ts` already consume, so nothing downstream learns that a workbook
 * exists.
 */

export type SheetSummary = {
  index: number;
  name: string;
  /** Rows with any content, including whatever precedes the headings. */
  rows: number;
  columns: number;
  /** The first few rows, so the chooser shows what is actually in there. */
  sample: string[][];
  /** Where the headings look to be, for the chooser's one-line description. */
  proposal: HeaderProposal;
};

export type HeaderProposal = {
  /** Zero-based index into the sheet's rows. */
  row: number;
  /**
   * `clear` when one row reads unmistakably like headings. `uncertain` when
   * the choice was a judgement — which is the signal to make the person look
   * rather than to let them click past it.
   */
  confidence: "clear" | "uncertain";
  reason: string;
  /** How many of the row's cells matched a column this importer knows. */
  recognised: number;
};

export type WorkbookGrid = {
  headers: string[];
  /** Data rows, as the CSV pipeline wants them. */
  rows: string[][];
  /** How each data cell was stored, parallel to `rows`. */
  kinds: CellKind[][];
  /** Formula / error marks, parallel to `rows`. Cached results are never trusted silently. */
  marks: (("formula" | "error") | undefined)[][];
  /** The spreadsheet row (1-based, as the application numbers it) each data row came from. */
  sourceRows: number[];
  /** Rows above the headings, kept so the preview can show what was skipped. */
  skipped: string[][];
};

/* ---------------- Choosing a sheet ---------------- */

/** Every sheet, described well enough to choose between them. */
export function summariseSheets(sheets: Sheet[]): SheetSummary[] {
  return sheets.map((sheet, index) => {
    const proposal = proposeHeaderRow(sheet.rows);
    return {
      index,
      name: sheet.name,
      rows: sheet.rows.length,
      columns: sheet.rows.reduce((widest, row) => Math.max(widest, row.length), 0),
      sample: sheet.rows.slice(0, 4).map((row) => row.map((cell) => cell.text)),
      proposal,
    };
  });
}

/**
 * Whether the choice of sheet is obvious enough to make for somebody.
 *
 * It is obvious only when there is exactly one sheet. With two, even if one
 * is called `Portfolio` and the other `Notes`, the cost of being wrong is a
 * year of archived data imported over the current year — so the rule is the
 * blunt one, and the screen asks.
 */
export function sheetChoiceIsObvious(sheets: SheetSummary[]): boolean {
  return sheets.length === 1;
}

/* ---------------- Finding the headings ---------------- */

/**
 * Which row looks like the headings.
 *
 * Scored by how many cells match a column this importer recognises, because
 * that is the only evidence that generalises: a row of five recognised
 * headings is headings whatever the agency calls their file. Ties go to the
 * earlier row, and a row that is merely the widest is not chosen — a title
 * row spanning the sheet is wide and recognises nothing.
 */
export function proposeHeaderRow(rows: Cell[][]): HeaderProposal {
  if (rows.length === 0) {
    return { row: 0, confidence: "uncertain", reason: "The sheet is empty.", recognised: 0 };
  }

  const limit = Math.min(rows.length, 20);
  let best = { row: 0, recognised: -1, filled: 0 };

  for (let index = 0; index < limit; index += 1) {
    const row = rows[index];
    const filled = row.filter((cell) => cell.text.trim() !== "").length;
    if (filled === 0) continue;

    const recognised = row.filter(
      (cell) => cell.text.trim() !== "" && recognisedHeading(cell.text),
    ).length;

    if (recognised > best.recognised) best = { row: index, recognised, filled };
  }

  if (best.recognised <= 0) {
    /*
      Nothing matched. The first non-empty row is proposed because it is the
      only defensible guess, and it is marked uncertain so the screen makes
      the person look at it rather than letting them continue.
    */
    const firstFilled = rows.findIndex((row) =>
      row.some((cell) => cell.text.trim() !== ""),
    );
    return {
      row: Math.max(0, firstFilled),
      confidence: "uncertain",
      reason:
        "No headings in this sheet match anything the importer recognises. Check this is the right row before continuing.",
      recognised: 0,
    };
  }

  /*
    Two recognised headings is a coincidence waiting to happen — "Name" and
    "Email" appear in all sorts of rows. Three is a header.
  */
  const confidence = best.recognised >= 3 ? "clear" : "uncertain";
  const reason =
    confidence === "clear"
      ? `Row ${best.row + 1} has ${best.recognised} headings the importer recognises.`
      : `Row ${best.row + 1} is the best candidate but only ${best.recognised} heading${best.recognised === 1 ? "" : "s"} matched. Check it.`;

  return { row: best.row, confidence, reason, recognised: best.recognised };
}

/**
 * Whether a heading matches a column this importer knows.
 *
 * `columnFor` is the matcher the CSV path already uses, headers and aliases
 * together. Using it here rather than a second implementation is what stops
 * a workbook and a CSV disagreeing about what counts as a recognised column.
 */
function recognisedHeading(heading: string): boolean {
  return heading.trim() !== "" && columnFor(heading) !== null;
}

/* ---------------- The grid ---------------- */

/**
 * One sheet, from a chosen header row, as the grid the CSV path already
 * consumes.
 *
 * Rows that are entirely blank after the headings are dropped: a spreadsheet
 * commonly has spacing rows, and they are not properties. Rows above the
 * headings are **kept** in `skipped` rather than discarded, so the preview
 * can show what was passed over and somebody can notice if it was data.
 */
export function gridFromSheet(sheet: Sheet, headerRow: number): WorkbookGrid {
  const safeHeaderRow = Math.max(0, Math.min(headerRow, Math.max(0, sheet.rows.length - 1)));

  const skipped = sheet.rows
    .slice(0, safeHeaderRow)
    .map((row) => row.map((cell) => cell.text))
    .filter((row) => row.some((text) => text.trim() !== ""));

  const headerCells = sheet.rows[safeHeaderRow] ?? [];
  const headers = headerCells.map((cell) => cell.text.trim());

  const rows: string[][] = [];
  const kinds: CellKind[][] = [];
  const marks: WorkbookGrid["marks"] = [];
  const sourceRows: number[] = [];

  for (const [offset, row] of sheet.rows.slice(safeHeaderRow + 1).entries()) {
    if (row.every((cell) => cell.text.trim() === "" && !cell.formula)) continue;
    const width = headers.length;
    const texts: string[] = [];
    const rowKinds: CellKind[] = [];
    const rowMarks: WorkbookGrid["marks"][number] = [];
    for (let column = 0; column < width; column += 1) {
      const cell = row[column] ?? { text: "", kind: "blank" as const };
      texts.push(cell.text.trim());
      rowKinds.push(cell.kind);
      rowMarks.push(cell.error ? "error" : cell.formula ? "formula" : undefined);
    }
    rows.push(texts);
    kinds.push(rowKinds);
    marks.push(rowMarks);
    sourceRows.push(safeHeaderRow + 2 + offset);
  }

  return { headers, rows, kinds, marks, sourceRows, skipped };
}

/* ---------------- What the file has already lost ---------------- */

export type ValueConcern = {
  /** 1-based, counting data rows as the preview numbers them. */
  row: number;
  heading: string;
  columnKey: ColumnKey;
  value: string;
  kind: "stored_as_number" | "formula" | "error";
  /** The row in the spreadsheet itself, which is what the person can go and look at. */
  sourceRow: number;
  message: string;
};

/**
 * Columns where a numeric cell means information has probably been lost.
 *
 * These are identifiers, not quantities. A value in one of them is a label
 * that happens to be written with digits, and the moment Excel stored it as a
 * number any leading zero stopped existing. `applianceCount` is deliberately
 * absent: it really is a number and a numeric cell is correct for it.
 */
const IDENTIFIER_COLUMNS: ReadonlySet<ColumnKey> = new Set([
  "landlordPhone",
  "tenantPhone",
  "postcode",
] as ColumnKey[]);

/**
 * Cells the file has already damaged, named so a person can fix them.
 *
 * **This reports; it never repairs.** A leading zero added here would be a
 * telephone number this code invented, and on a gas safety record that is a
 * number nobody can ring. The message says what happened and what to do, and
 * the value goes through unchanged — so the import is still possible, with
 * the damage visible, rather than being blocked or silently wrong.
 */
export function describeValueConcerns(
  grid: WorkbookGrid,
  /**
   * Column key → the index of the column that carries it, which is what
   * `resolveHeaders` already produces. Taking the index rather than the
   * heading means no second header-matching implementation here, and no way
   * for the two to disagree about which column is which.
   */
  byKey: Partial<Record<ColumnKey, number>>,
): ValueConcern[] {
  const concerns: ValueConcern[] = [];

  for (const [key, index] of Object.entries(byKey) as [ColumnKey, number][]) {
    if (typeof index !== "number" || index < 0) continue;
    const heading = grid.headers[index] ?? "";

    grid.rows.forEach((row, rowIndex) => {
      const value = row[index] ?? "";
      const sourceRow = grid.sourceRows?.[rowIndex] ?? rowIndex + 2;
      const mark = grid.marks?.[rowIndex]?.[index];

      /*
        **Formulas are never evaluated.** What is in the cell is whatever the
        saving application cached last time the file was calculated — fresh,
        stale, or absent if a script wrote the file. Taken as typed text it
        would look exactly as trustworthy as anything else, so it is named.
      */
      if (mark === "error") {
        concerns.push({
          row: rowIndex + 1, heading, columnKey: key, value, kind: "error", sourceRow,
          message:
            `Spreadsheet row ${sourceRow} holds an error (“${value}”) rather than a value. ` +
            `Correct it in the spreadsheet and export again.`,
        });
        return;
      }
      if (mark === "formula") {
        concerns.push({
          row: rowIndex + 1, heading, columnKey: key, value, kind: "formula", sourceRow,
          message: value === ""
            ? `Spreadsheet row ${sourceRow} is a formula with no saved result, so there is nothing to import. Replace it with the value, or export as CSV.`
            : `Spreadsheet row ${sourceRow} is a formula. The importer does not calculate it and uses the result saved in the file (“${value}”), which may be out of date. Check it, or paste the values and export again.`,
        });
        return;
      }

      if (!IDENTIFIER_COLUMNS.has(key)) return;
      if (value === "") return;
      if (grid.kinds[rowIndex]?.[index] !== "number") return;

      concerns.push({
        row: rowIndex + 1,
        heading,
        columnKey: key,
        value,
        kind: "stored_as_number",
        sourceRow,
        message:
          `“${value}” is stored in the spreadsheet as a number, not text. ` +
          `If it began with a zero, that zero is already gone from the file — ` +
          `nothing here will add one back. Format the column as text in the ` +
          `spreadsheet and export again, or correct it after importing.`,
      });
    });
  }

  return concerns;
}

/** A short line for the preview, when there are more concerns than rows shown. */
export function summariseConcerns(concerns: ValueConcern[]): string | null {
  if (concerns.length === 0) return null;
  const numbers = concerns.filter((concern) => concern.kind === "stored_as_number");
  const calculated = concerns.filter((concern) => concern.kind !== "stored_as_number");
  const parts: string[] = [];
  if (numbers.length > 0) {
    const columns = [...new Set(numbers.map((concern) => concern.heading))];
    parts.push(
      `${numbers.length} value${numbers.length === 1 ? "" : "s"} in ` +
        `${columns.map((column) => `“${column}”`).join(", ")} ` +
        `${numbers.length === 1 ? "is" : "are"} stored as numbers. ` +
        `A leading zero would already be missing, and none has been added.`,
    );
  }
  if (calculated.length > 0) {
    parts.push(
      `${calculated.length} cell${calculated.length === 1 ? "" : "s"} ` +
        `${calculated.length === 1 ? "is a formula or an error" : "are formulas or errors"}. ` +
        `Formulas are never calculated here; the result saved in the file is shown and may be stale.`,
    );
  }
  return parts.join(" ");
}
