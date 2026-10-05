import { SaxesParser, type SaxesTagNS } from "saxes";

import { readZip, describeZipProblem, type ZipProblem } from "./zip";

/**
 * Reading a workbook as what it is: somebody's spreadsheet, not a table.
 *
 * A CSV is already a grid of strings. An `.xlsx` is not — it is a zip of XML
 * in which values are typed, text is pooled in a shared table, dates are
 * floating-point day counts, and the grid is sparse. Every one of those is a
 * chance to read a cell as something other than what the person who typed it
 * saw, and this module exists to make those differences visible rather than
 * to smooth them over.
 *
 * ---
 *
 * **Three things a workbook does that a CSV cannot, and what is done about
 * each.**
 *
 * **1. It has more than one sheet.** `Portfolio`, `Sheet1`, `Notes`,
 * `Template`. Nothing here picks one. Every sheet that has any content is
 * returned with its name, its size and its first rows, and the caller asks —
 * because choosing silently is how last year's archived tab gets imported
 * over this year's.
 *
 * **2. It does not start at the headings.** Real exports open with a title,
 * a blank row, a date stamp, a logo's anchor row. The header row is
 * *proposed* by looking for the row that reads most like headings, and the
 * proposal is shown with the rows above and below it so a person can move it.
 *
 * **3. It has already changed some values.** This is the one that matters.
 * A phone number typed as `07512851193` into a General cell is stored by
 * Excel as the *number* 7512851193 — the leading zero is gone from the file
 * before it ever reaches us. **Nothing here puts it back.** A zero this code
 * added would be a telephone number this code invented, and on a gas safety
 * record that is a number nobody can ring. Instead the cell is flagged, the
 * preview says what happened, and a person fixes it at source.
 *
 * Pure. The zip reader is `zip.ts`. The XML is read with `saxes`, a small
 * namespace-aware streaming parser, and **elements are matched by namespace
 * URI and local name, never by prefix**: `<x:row>` under the spreadsheet
 * namespace is a row, `<o:row>` under any other is not, and a prefix rebound
 * part-way down a document means what it says at that point. Nothing is
 * resolved from outside the archive (no DTD or external entity is ever
 * fetched or expanded), formulas are never evaluated, and malformed XML is
 * an explicit failure rather than a partial read.
 */

export const XLSX_LIMITS = {
  /** Data rows read from one sheet, matching the CSV reader's limit. */
  rows: 500,
  columns: 60,
  cell: 2000,
  /** Sheets examined. Beyond this, something other than a portfolio arrived. */
  sheets: 24,
  /** Rows scanned before the header, looking for it. */
  preamble: 20,
} as const;

export type XlsxProblem =
  | { kind: "zip"; problem: ZipProblem }
  | { kind: "not_a_workbook" }
  | { kind: "no_sheets" }
  | { kind: "no_content" }
  | { kind: "malformed_xml"; part: string }
  | { kind: "too_many_rows"; sheet: string; rows: number }
  | { kind: "too_many_columns"; sheet: string; columns: number }
  | { kind: "cell_too_long"; sheet: string; row: number; column: number };

/**
 * How a cell was stored, which is not the same as what it looks like.
 *
 * `text` is a string in the file and is beyond doubt. `number` is a numeric
 * cell — fine for an appliance count, and a warning sign for anything that
 * is an identifier rather than a quantity. `date` is a numeric cell whose
 * style says it is a date, converted here because a bare serial like `45931`
 * is meaningless to everyone downstream.
 */
export type CellKind = "text" | "number" | "date" | "boolean" | "blank";

export type Cell = {
  /** What the cell means, as text. Never invented, never padded. */
  text: string;
  kind: CellKind;
  /**
   * The cell holds a formula. **It is never evaluated.** `text` is whatever
   * the saving application cached beside it — possibly stale, possibly empty
   * if the file was written by something that does not calculate — so a
   * formula cell is reported rather than trusted.
   */
  formula?: true;
  /** The cell holds a spreadsheet error such as `#N/A`; `text` is that code. */
  error?: true;
};

export type Sheet = {
  name: string;
  /** Sparse rows filled out to a rectangle, trailing blanks trimmed. */
  rows: Cell[][];
};

export type XlsxResult =
  | { ok: true; sheets: Sheet[] }
  | { ok: false; problem: XlsxProblem };

const MAIN = [
  "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
  "http://purl.oclc.org/ooxml/spreadsheetml/main",
];
const REL_DOC = [
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
  "http://purl.oclc.org/ooxml/officeDocument/relationships",
];
const REL_PKG = "http://schemas.openxmlformats.org/package/2006/relationships";

class XmlFailure extends Error {
  problem: XlsxProblem;
  constructor(problem: XlsxProblem) {
    super(problem.kind);
    this.problem = problem;
  }
}

/** An element of the spreadsheet vocabulary, by namespace and local name. */
const isMain = (tag: SaxesTagNS, local: string) =>
  tag.local === local && MAIN.includes(tag.uri);

/** An attribute by namespace + local name; `""` is the (unprefixed) null namespace. */
function attr(tag: SaxesTagNS, local: string, uris: readonly string[] = [""]): string | null {
  for (const attribute of Object.values(tag.attributes)) {
    if (attribute.local === local && uris.includes(attribute.uri)) return attribute.value;
  }
  return null;
}

/**
 * Streams one part through `saxes`, namespace-aware. The handlers see an
 * element stack so context ("a `t` inside an `si`, not inside an `rPh`") is
 * judged on real structure. Malformed XML — including a DOCTYPE entity,
 * an undeclared prefix or an invalid character reference — throws, and is
 * reported by part name.
 */
function walk(
  buffer: Buffer | undefined,
  part: string,
  on: {
    open?: (tag: SaxesTagNS, stack: SaxesTagNS[]) => void;
    close?: (tag: SaxesTagNS, stack: SaxesTagNS[]) => void;
    text?: (text: string, stack: SaxesTagNS[]) => void;
  },
): boolean {
  if (!buffer) return false;
  const parser = new SaxesParser({ xmlns: true, fragment: false });
  const stack: SaxesTagNS[] = [];
  parser.on("error", () => {
    throw new XmlFailure({ kind: "malformed_xml", part });
  });
  parser.on("opentag", (tag) => {
    stack.push(tag);
    on.open?.(tag, stack);
  });
  parser.on("closetag", (tag) => {
    on.close?.(tag, stack);
    stack.pop();
  });
  parser.on("text", (value) => on.text?.(value, stack));
  parser.on("cdata", (value) => on.text?.(value, stack));
  /* A DOCTYPE is where custom entities come from; none is honoured. */
  parser.on("doctype", () => {
    throw new XmlFailure({ kind: "malformed_xml", part });
  });
  parser.write(buffer.toString("utf8")).close();
  return true;
}

/** Every sheet in the workbook that has anything in it. */
export function readWorkbook(bytes: Uint8Array): XlsxResult {
  const zip = readZip(bytes);
  if (!zip.ok) return { ok: false, problem: { kind: "zip", problem: zip.problem } };

  try {
    return readParts(zip.entries);
  } catch (error) {
    if (error instanceof XmlFailure) return { ok: false, problem: error.problem };
    throw error;
  }
}

function readParts(entries: Map<string, Buffer>): XlsxResult {
  /* ---- workbook: sheets, in tab order, and the date system ---- */
  let date1904 = false;
  let rootIsWorkbook = false;
  const declared: { name: string; relationshipId: string }[] = [];
  const hasWorkbook = walk(entries.get("xl/workbook.xml"), "xl/workbook.xml", {
    open(tag, stack) {
      if (stack.length === 1) rootIsWorkbook = isMain(tag, "workbook");
      if (isMain(tag, "workbookPr")) {
        const flag = attr(tag, "date1904");
        date1904 = flag === "1" || flag === "true";
      }
      /*
        The `state` attribute is deliberately ignored: "hidden" in somebody
        else's workbook often means "last year's", and the person choosing
        should decide that, not this.
      */
      if (isMain(tag, "sheet") && stack.length >= 2 && isMain(stack[stack.length - 2], "sheets")) {
        const name = attr(tag, "name");
        const id = attr(tag, "id", REL_DOC);
        if (name && id) declared.push({ name, relationshipId: id });
      }
    },
  });
  /* A zip with an `xl/workbook.xml` whose root is not the spreadsheet vocabulary is not a workbook. */
  if (!hasWorkbook || !rootIsWorkbook) return { ok: false, problem: { kind: "not_a_workbook" } };
  if (declared.length === 0) return { ok: false, problem: { kind: "no_sheets" } };

  /* ---- relationships: id -> archive path. Only ever a key into `entries`. ---- */
  const targets = new Map<string, string>();
  walk(entries.get("xl/_rels/workbook.xml.rels"), "xl/_rels/workbook.xml.rels", {
    open(tag) {
      if (tag.local === "Relationship" && tag.uri === REL_PKG) {
        const id = attr(tag, "Id");
        const target = attr(tag, "Target");
        if (id && target && attr(tag, "TargetMode") !== "External") {
          targets.set(id, resolveTarget(target));
        }
      }
    },
  });

  /* ---- shared strings ---- */
  const shared: string[] = [];
  {
    let current: string | null = null;
    walk(entries.get("xl/sharedStrings.xml"), "xl/sharedStrings.xml", {
      open(tag) {
        if (isMain(tag, "si")) current = "";
      },
      text(value, stack) {
        if (current !== null && inRunText(stack)) current += value;
      },
      close(tag) {
        if (isMain(tag, "si") && current !== null) {
          shared.push(current);
          current = null;
        }
      },
    });
  }

  /* ---- styles: which cell formats are dates ---- */
  const dateFormats = new Set<number>([14, 15, 16, 17, 22, 27, 30, 36, 45, 46, 47, 50, 57, 58]);
  const dateStyles = new Set<number>();
  {
    let index = 0;
    walk(entries.get("xl/styles.xml"), "xl/styles.xml", {
      open(tag, stack) {
        if (isMain(tag, "numFmt")) {
          const id = Number(attr(tag, "numFmtId"));
          if (Number.isInteger(id) && looksLikeDateFormat(attr(tag, "formatCode") ?? "")) {
            dateFormats.add(id);
          }
        }
        /* Only `cellXfs` maps a cell's `s` attribute; `cellStyleXfs` does not. */
        if (isMain(tag, "xf") && stack.length >= 2 && isMain(stack[stack.length - 2], "cellXfs")) {
          const id = Number(attr(tag, "numFmtId"));
          if (Number.isInteger(id) && dateFormats.has(id)) dateStyles.add(index);
          index += 1;
        }
      },
    });
  }

  /* ---- the sheets ---- */
  const sheets: Sheet[] = [];
  for (const sheet of declared.slice(0, XLSX_LIMITS.sheets)) {
    const path = targets.get(sheet.relationshipId);
    const buffer = path ? entries.get(path) : undefined;
    if (!path || !buffer) continue;

    const parsed = readSheet(buffer, path, sheet.name, shared, dateStyles, date1904);
    if (!parsed.ok) return parsed;
    if (parsed.sheet.rows.length > 0) sheets.push(parsed.sheet);
  }

  if (sheets.length === 0) return { ok: false, problem: { kind: "no_content" } };
  return { ok: true, sheets };
}

/**
 * Whether the current text node is real string content: inside a spreadsheet
 * `t`, within an `si` or `is`, and **not** inside a phonetic guide (`rPh`).
 */
function inRunText(stack: SaxesTagNS[]): boolean {
  const last = stack[stack.length - 1];
  if (!last || !isMain(last, "t")) return false;
  return !stack.some((tag) => isMain(tag, "rPh"));
}

/**
 * Relationship targets are relative to `xl/` unless absolute. Resolved only as
 * a key into the archive's own entries — never a filesystem path or a URL —
 * so `..` and `http://` targets simply find nothing.
 */
function resolveTarget(target: string): string {
  const cleaned = target.replace(/^\.\//, "");
  const joined = cleaned.startsWith("/")
    ? cleaned.slice(1)
    : cleaned.startsWith("xl/")
      ? cleaned
      : `xl/${cleaned}`;
  const parts: string[] = [];
  for (const part of joined.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== "." && part !== "") parts.push(part);
  }
  return parts.join("/");
}

/**
 * Whether a format code describes a date.
 *
 * Literal text in a format is quoted or backslash-escaped and must be
 * ignored, or the `d` in `"Paid"` would make a currency format a date. The
 * colour and condition sections in brackets go the same way.
 */
function looksLikeDateFormat(code: string): boolean {
  const stripped = code
    .replace(/\[[^\]]*\]/g, "")
    .replace(/"[^"]*"/g, "")
    .replace(/\\./g, "");
  return /[dmyhs]/i.test(stripped) && !/^[^dmy]*$/i.test(stripped);
}

/* ---------------- One sheet ---------------- */

type SheetResult =
  | { ok: true; sheet: Sheet }
  | { ok: false; problem: XlsxProblem };

function readSheet(
  buffer: Buffer,
  part: string,
  name: string,
  shared: string[],
  dateStyles: Set<number>,
  date1904: boolean,
): SheetResult {
  const rows: Cell[][] = [];

  /* Row and cell state, filled as the stream passes. */
  let rowIndex = -1;
  let cells: Cell[] = [];
  let cell: {
    column: number;
    type: string;
    style: number;
    value: string | null;
    inline: string;
    hasInline: boolean;
    formula: boolean;
  } | null = null;
  let collecting: "v" | "t" | null = null;

  try {
    walk(buffer, part, {
      open(tag, stack) {
        if (isMain(tag, "row") && stack.length >= 3 && isMain(stack[stack.length - 2], "sheetData")) {
          const declared = Number(attr(tag, "r"));
          /*
            The row's own `r` index is honoured, so a gap in the middle of a
            sheet stays a gap. Collapsing them would silently move every later
            row up and put the wrong tenant at the wrong address.
          */
          rowIndex = Number.isInteger(declared) && declared > 0 ? declared - 1 : rows.length;
          if (rowIndex >= XLSX_LIMITS.rows + XLSX_LIMITS.preamble) {
            throw new XmlFailure({
              kind: "too_many_rows",
              sheet: name,
              rows: rowIndex + 1,
            });
          }
          cells = [];
        } else if (isMain(tag, "c") && rowIndex >= 0 && isMain(stack[stack.length - 2], "row")) {
          const reference = attr(tag, "r");
          const column = reference ? columnIndex(reference) : cells.length;
          if (column >= XLSX_LIMITS.columns) {
            throw new XmlFailure({
              kind: "too_many_columns",
              sheet: name,
              columns: column + 1,
            });
          }
          cell = {
            column,
            type: attr(tag, "t") ?? "n",
            style: Number(attr(tag, "s")),
            value: null,
            inline: "",
            hasInline: false,
            formula: false,
          };
        } else if (cell) {
          const parent = stack[stack.length - 2];
          if (isMain(tag, "f") && parent && isMain(parent, "c")) cell.formula = true;
          else if (isMain(tag, "v") && parent && isMain(parent, "c")) {
            cell.value = "";
            collecting = "v";
          } else if (isMain(tag, "is") && parent && isMain(parent, "c")) cell.hasInline = true;
          else if (isMain(tag, "t") && cell.hasInline) collecting = "t";
        }
      },
      text(value, stack) {
        if (!cell) return;
        if (collecting === "v" && cell.value !== null) cell.value += value;
        else if (collecting === "t" && inRunText(stack)) cell.inline += value;
      },
      close(tag, stack) {
        if (isMain(tag, "v") || isMain(tag, "t")) collecting = null;
        if (isMain(tag, "c") && cell) {
          const built = buildCell(cell, shared, dateStyles, date1904);
          if (built.text.length > XLSX_LIMITS.cell) {
            throw new XmlFailure({
              kind: "cell_too_long",
              sheet: name,
              row: rowIndex + 1,
              column: cell.column + 1,
            });
          }
          while (cells.length < cell.column) cells.push({ text: "", kind: "blank" });
          cells[cell.column] = built;
          cell = null;
        } else if (isMain(tag, "row") && rowIndex >= 0 && isMain(stack[stack.length - 2] ?? tag, "sheetData")) {
          while (rows.length < rowIndex) rows.push([]);
          rows[rowIndex] = cells;
          rowIndex = -1;
        }
      },
    });
  } catch (error) {
    if (error instanceof XmlFailure) return { ok: false, problem: error.problem };
    throw error;
  }

  /* Trailing rows and columns that hold nothing are not data. */
  while (rows.length > 0 && isBlankRow(rows[rows.length - 1])) rows.pop();

  const width = rows.reduce((widest, row) => Math.max(widest, row.length), 0);
  for (const row of rows) {
    while (row.length < width) row.push({ text: "", kind: "blank" });
  }

  return { ok: true, sheet: { name, rows } };
}

function buildCell(
  cell: {
    type: string;
    style: number;
    value: string | null;
    inline: string;
    hasInline: boolean;
    formula: boolean;
  },
  shared: string[],
  dateStyles: Set<number>,
  date1904: boolean,
): Cell {
  const built = readCellValue(cell, shared, dateStyles, date1904);
  /* A formula is reported, never evaluated; what is cached beside it may be stale. */
  if (cell.formula) built.formula = true;
  if (cell.type === "e") built.error = true;
  return built;
}

function readCellValue(
  cell: { type: string; style: number; value: string | null; inline: string },
  shared: string[],
  dateStyles: Set<number>,
  date1904: boolean,
): Cell {
  if (cell.type === "inlineStr") return { text: cell.inline.trim(), kind: "text" };
  if (cell.value === null) return { text: "", kind: "blank" };
  const value = cell.value;

  if (cell.type === "s") {
    const index = Number(value);
    const resolved = Number.isInteger(index) ? shared[index] : undefined;
    return { text: (resolved ?? "").trim(), kind: "text" };
  }
  if (cell.type === "str" || cell.type === "e") {
    /* A formula's cached result, or an error like #N/A. Both are text here. */
    return { text: value.trim(), kind: "text" };
  }
  if (cell.type === "b") {
    return { text: value.trim() === "1" ? "TRUE" : "FALSE", kind: "boolean" };
  }

  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return { text: value.trim(), kind: "text" };

  if (Number.isInteger(cell.style) && dateStyles.has(cell.style)) {
    const iso = serialToIsoDate(date1904 ? numeric + 1462 : numeric);
    if (iso) return { text: iso, kind: "date" };
  }

  /*
    **The number is rendered as it is stored, not as it was displayed.**
    Excel's display rounds; the file keeps the full value. `toString` on a
    float that is a whole number already drops the point, which is what a
    count or a phone number needs.
  */
  return { text: String(numeric), kind: "number" };
}

function isBlankRow(row: Cell[]): boolean {
  return row.every((cell) => cell.text.trim() === "");
}

/**
 * An Excel date serial, as an ISO date.
 *
 * Day 1 is 1 January 1900, and the format contains a deliberate error: it
 * treats 1900 as a leap year, so serial 60 is a date that never existed and
 * everything after it is shifted by one. The adjustment below is the standard
 * one and is why the epoch is 30 December 1899 rather than 31 December.
 *
 * Returns null for a serial that is not a plausible date, so a number that
 * merely happens to carry a date style is not turned into a wrong date.
 */
export function serialToIsoDate(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) return null;

  /* Serial 60 is 29 February 1900, which did not happen. */
  const shifted = serial < 60 ? serial + 1 : serial;
  const epoch = Date.UTC(1899, 11, 30);
  const date = new Date(epoch + Math.floor(shifted) * 86400000);
  if (Number.isNaN(date.getTime())) return null;

  const year = date.getUTCFullYear();
  if (year < 1900 || year > 2200) return null;

  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** `BC12` → 54. The letters are the column, the digits are the row. */
export function columnIndex(reference: string): number {
  let index = 0;
  for (const character of reference) {
    const code = character.toUpperCase().charCodeAt(0);
    if (code < 65 || code > 90) break;
    index = index * 26 + (code - 64);
  }
  return Math.max(0, index - 1);
}

/** What to tell somebody whose workbook could not be read. */
export function describeXlsxProblem(problem: XlsxProblem): string {
  switch (problem.kind) {
    case "zip":
      return describeZipProblem(problem.problem);
    case "not_a_workbook":
      return "That file is a zip but not a spreadsheet. Upload the .xlsx your system exports.";
    case "no_sheets":
      return "That workbook has no sheets in it.";
    case "malformed_xml":
      return `Part of that workbook (${problem.part}) is not valid XML, so it cannot be read safely. Open it, save it again as .xlsx, and upload the new copy.`;
    case "no_content":
      return "Every sheet in that workbook is empty.";
    case "too_many_rows":
      return `“${problem.sheet}” has more rows than one import takes (${XLSX_LIMITS.rows}). Split it and upload the parts.`;
    case "too_many_columns":
      return `“${problem.sheet}” has more columns than a portfolio export should.`;
    case "cell_too_long":
      return `A cell in “${problem.sheet}” (row ${problem.row}, column ${problem.column}) holds more text than an import accepts.`;
  }
}
