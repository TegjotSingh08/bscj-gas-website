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
 * Pure, and no dependency: the zip reader is `zip.ts`, the XML is read by
 * scanning rather than by a DOM, and the only thing this returns is strings
 * and flags.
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

/** Every sheet in the workbook that has anything in it. */
export function readWorkbook(bytes: Uint8Array): XlsxResult {
  const zip = readZip(bytes);
  if (!zip.ok) return { ok: false, problem: { kind: "zip", problem: zip.problem } };

  const workbookXml = text(zip.entries.get("xl/workbook.xml"));
  if (!workbookXml) return { ok: false, problem: { kind: "not_a_workbook" } };

  const relsXml = text(zip.entries.get("xl/_rels/workbook.xml.rels"), PACKAGE_RELATIONSHIP_NAMESPACE) ?? "";
  const targets = relationshipTargets(relsXml);

  const shared = sharedStrings(text(zip.entries.get("xl/sharedStrings.xml")));
  const dateStyles = dateStyleIds(text(zip.entries.get("xl/styles.xml")));
  const date1904 = /<workbookPr\b[^>]*\bdate1904\s*=\s*"(?:1|true)"/i.test(workbookXml);

  const declared = sheetDeclarations(
    workbookXml,
    relationshipAttributePrefix(zip.entries.get("xl/workbook.xml")?.toString("utf8") ?? ""),
  );
  if (declared.length === 0) return { ok: false, problem: { kind: "no_sheets" } };

  const sheets: Sheet[] = [];

  for (const sheet of declared.slice(0, XLSX_LIMITS.sheets)) {
    const target = targets.get(sheet.relationshipId);
    const path = target ? resolveTarget(target) : null;
    const xml = path ? text(zip.entries.get(path)) : null;
    if (!xml) continue;

    const parsed = readSheet(xml, sheet.name, shared, dateStyles, date1904);
    if (!parsed.ok) return parsed;
    if (parsed.sheet.rows.length > 0) sheets.push(parsed.sheet);
  }

  if (sheets.length === 0) return { ok: false, problem: { kind: "no_content" } };
  return { ok: true, sheets };
}

/* ---------------- The workbook's own parts ---------------- */

function text(buffer: Buffer | undefined, namespaces: readonly string[] = SPREADSHEET_NAMESPACES): string | null {
  if (!buffer) return null;
  /* A BOM at the front of an XML part is legal and breaks a prefix match. */
  const decoded = buffer.toString("utf8");
  return unprefix(decoded.charCodeAt(0) === 0xfeff ? decoded.slice(1) : decoded, namespaces);
}

const SPREADSHEET_NAMESPACES = [
  "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
  "http://purl.oclc.org/ooxml/spreadsheetml/main",
] as const;
const PACKAGE_RELATIONSHIP_NAMESPACE = [
  "http://schemas.openxmlformats.org/package/2006/relationships",
] as const;

/**
 * Some writers emit `<x:row>` under `xmlns:x="…/spreadsheetml/2006/main"`
 * instead of a default namespace. The scanners here match local names, so a
 * part like that read as empty or "not a workbook".
 *
 * **Only the prefix the root element binds to the expected namespace is
 * removed.** Elements under any other prefix — a different namespace that
 * happens to contain a `row` or `c` — are left exactly as written and so are
 * never matched. A part with no such prefix (the usual default-namespace
 * file) is returned untouched. Rebinding a prefix deeper in the tree is not
 * handled; no spreadsheet writer does it.
 */
function unprefix(xml: string, namespaces: readonly string[]): string {
  const root = /<([A-Za-z_][\w.-]*:)?[A-Za-z_][\w.-]*\b([^>]*)>/.exec(xml.replace(/^<\?xml[^>]*\?>\s*/, ""));
  if (!root) return xml;
  for (const declaration of root[2].matchAll(/\bxmlns:([A-Za-z_][\w.-]*)\s*=\s*"([^"]*)"/g)) {
    if (!namespaces.includes(declaration[2])) continue;
    const prefix = declaration[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return xml.replace(new RegExp(`<(/?)${prefix}:`, "g"), "<$1");
  }
  return xml;
}

/** The prefix a part's root binds to the officeDocument relationships namespace (usually `r`). */
function relationshipAttributePrefix(xml: string): string {
  const match = /\bxmlns:([A-Za-z_][\w.-]*)\s*=\s*"http:\/\/schemas\.openxmlformats\.org\/officeDocument\/2006\/relationships"/.exec(xml);
  return match?.[1] ?? "r";
}

type SheetDeclaration = { name: string; relationshipId: string };

/**
 * The sheets the workbook declares, **in the order it declares them**.
 *
 * Tab order is what a person sees, so it is what the chooser shows. The
 * `state` attribute is read too: a hidden sheet is still returned, because
 * "hidden" in somebody else's workbook often means "last year's" and the
 * person choosing should be the one to decide that, not this.
 */
function sheetDeclarations(xml: string, relPrefix: string): SheetDeclaration[] {
  const sheets: SheetDeclaration[] = [];
  const pattern = /<sheet\b([^>]*)\/?>/g;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(xml)) !== null) {
    const attributes = match[1];
    const name = attribute(attributes, "name");
    const relationshipId =
      attribute(attributes, `${relPrefix}:id`) ?? attribute(attributes, "r:id") ?? attribute(attributes, "id");
    if (name && relationshipId) {
      sheets.push({ name: decodeXml(name), relationshipId });
    }
  }
  return sheets;
}

function relationshipTargets(xml: string): Map<string, string> {
  const targets = new Map<string, string>();
  const pattern = /<Relationship\b([^>]*)\/?>/g;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(xml)) !== null) {
    const id = attribute(match[1], "Id");
    const target = attribute(match[1], "Target");
    if (id && target) targets.set(id, decodeXml(target));
  }
  return targets;
}

/** Relationship targets are relative to `xl/`, and may say so explicitly. */
function resolveTarget(target: string): string {
  /*
    Resolved only ever as a key into the archive's own entries — it is never
    a filesystem path or a URL, so `..` and `http://` targets simply find
    nothing. Dot segments are still collapsed so a legitimate `../xl/…` works.
  */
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
 * The shared string table.
 *
 * Text in a workbook is pooled: a cell of type `s` holds an index into this.
 * A string may be split across several `<t>` runs when part of it is styled
 * differently, so the runs are concatenated — reading only the first is how
 * "Flat 2, 14 Ash Grove" becomes "Flat 2".
 */
function sharedStrings(xml: string | null): string[] {
  if (!xml) return [];
  const strings: string[] = [];
  const items = xml.split(/<si\b[^>]*>/).slice(1);

  for (const item of items) {
    /* Phonetic guides (`<rPh>`) are annotations, not part of the text. */
    const body = (item.split("</si>")[0] ?? "").replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
    let value = "";
    const runs = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let run: RegExpExecArray | null;
    while ((run = runs.exec(body)) !== null) value += run[1];
    strings.push(decodeXml(value));
  }
  return strings;
}

/**
 * Which style indexes mean "this number is a date".
 *
 * A date in a workbook is a number plus a *format*. The built-in format ids
 * for dates and times are fixed and listed below; anything else has to be
 * read out of the custom formats, where a format is a date if it contains a
 * date token outside a literal.
 */
function dateStyleIds(xml: string | null): Set<number> {
  const dateFormats = new Set<number>([
    14, 15, 16, 17, 22, 27, 30, 36, 45, 46, 47, 50, 57, 58,
  ]);

  if (xml) {
    const customs = /<numFmt\b([^>]*)\/?>/g;
    let custom: RegExpExecArray | null;
    while ((custom = customs.exec(xml)) !== null) {
      const id = Number(attribute(custom[1], "numFmtId"));
      const code = decodeXml(attribute(custom[1], "formatCode") ?? "");
      if (Number.isInteger(id) && looksLikeDateFormat(code)) dateFormats.add(id);
    }
  }

  const styles = new Set<number>();
  if (!xml) return styles;

  /* Only `cellXfs` maps a cell's `s` attribute; `cellStyleXfs` does not. */
  const block = xml.split("<cellXfs")[1]?.split("</cellXfs>")[0];
  if (!block) return styles;

  const entries = /<xf\b([^>]*)\/?>/g;
  let entry: RegExpExecArray | null;
  let index = 0;
  while ((entry = entries.exec(block)) !== null) {
    const id = Number(attribute(entry[1], "numFmtId"));
    if (Number.isInteger(id) && dateFormats.has(id)) styles.add(index);
    index += 1;
  }
  return styles;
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
  xml: string,
  name: string,
  shared: string[],
  dateStyles: Set<number>,
  date1904: boolean,
): SheetResult {
  const rows: Cell[][] = [];
  const data = xml.split("<sheetData")[1]?.split("</sheetData>")[0] ?? "";

  /*
    A self-closing element must be matched as one. `[^>]*` followed by `>`
    also matches `<row r="3"/>` (the slash lands inside the attributes) and
    then runs on to the *next* `</row>`, swallowing a whole row. Excel writes
    exactly that for styled empty rows and cells.
  */
  const rowPattern = /<row\b((?:[^>"]|"[^"]*")*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowPattern.exec(data)) !== null) {
    const attributes = rowMatch[1] ?? "";
    const body = rowMatch[2] ?? "";

    /*
      The row's own `r` index is honoured, so a gap in the middle of a sheet
      stays a gap. Collapsing them would silently move every later row up and
      put the wrong tenant at the wrong address.
    */
    const declaredIndex = Number(attribute(attributes, "r"));
    const rowIndex = Number.isInteger(declaredIndex) && declaredIndex > 0
      ? declaredIndex - 1
      : rows.length;

    if (rowIndex >= XLSX_LIMITS.rows + XLSX_LIMITS.preamble) {
      return {
        ok: false,
        problem: { kind: "too_many_rows", sheet: name, rows: rowIndex + 1 },
      };
    }

    const cells: Cell[] = [];
    const cellPattern = /<c\b((?:[^>"]|"[^"]*")*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cellMatch: RegExpExecArray | null;

    while ((cellMatch = cellPattern.exec(body)) !== null) {
      const cellAttributes = cellMatch[1] ?? "";
      const cellBody = cellMatch[2] ?? "";

      const reference = attribute(cellAttributes, "r");
      const column = reference ? columnIndex(reference) : cells.length;
      if (column >= XLSX_LIMITS.columns) {
        return {
          ok: false,
          problem: { kind: "too_many_columns", sheet: name, columns: column + 1 },
        };
      }

      const cell = readCell(cellAttributes, cellBody, shared, dateStyles, date1904);
      if (cell.text.length > XLSX_LIMITS.cell) {
        return {
          ok: false,
          problem: {
            kind: "cell_too_long",
            sheet: name,
            row: rowIndex + 1,
            column: column + 1,
          },
        };
      }

      while (cells.length < column) cells.push({ text: "", kind: "blank" });
      cells[column] = cell;
    }

    while (rows.length < rowIndex) rows.push([]);
    rows[rowIndex] = cells;
  }

  /* Trailing rows and columns that hold nothing are not data. */
  while (rows.length > 0 && isBlankRow(rows[rows.length - 1])) rows.pop();

  const width = rows.reduce((widest, row) => Math.max(widest, row.length), 0);
  for (const row of rows) {
    while (row.length < width) row.push({ text: "", kind: "blank" });
  }

  return { ok: true, sheet: { name, rows } };
}

function readCell(
  attributes: string,
  body: string,
  shared: string[],
  dateStyles: Set<number>,
  date1904: boolean,
): Cell {
  const cell = readCellValue(attributes, body, shared, dateStyles, date1904);
  if (/<f\b/.test(body)) cell.formula = true;
  if ((attribute(attributes, "t") ?? "") === "e") cell.error = true;
  return cell;
}

function readCellValue(
  attributes: string,
  body: string,
  shared: string[],
  dateStyles: Set<number>,
  date1904: boolean,
): Cell {
  const type = attribute(attributes, "t") ?? "n";
  const style = Number(attribute(attributes, "s"));

  if (type === "inlineStr") {
    let value = "";
    const runs = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let run: RegExpExecArray | null;
    while ((run = runs.exec(body)) !== null) value += run[1];
    return { text: decodeXml(value).trim(), kind: "text" };
  }

  const raw = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1];
  if (raw === undefined) return { text: "", kind: "blank" };
  const value = decodeXml(raw);

  if (type === "s") {
    const index = Number(value);
    const resolved = Number.isInteger(index) ? shared[index] : undefined;
    return { text: (resolved ?? "").trim(), kind: "text" };
  }
  if (type === "str" || type === "e") {
    /* A formula's cached result, or an error like #N/A. Both are text here. */
    return { text: value.trim(), kind: "text" };
  }
  if (type === "b") {
    return { text: value === "1" ? "TRUE" : "FALSE", kind: "boolean" };
  }

  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return { text: value.trim(), kind: "text" };

  if (Number.isInteger(style) && dateStyles.has(style)) {
    const iso = serialToIsoDate(date1904 ? numeric + 1462 : numeric);
    if (iso) return { text: iso, kind: "date" };
  }

  /*
    **The number is rendered as it is stored, not as it was displayed.**

    Excel's display rounds; the file keeps the full value. Taking the display
    would mean a count of `3.0000000001` arriving as `3` and nobody ever
    learning the sheet had a formula in it. `toString` on a float that is a
    whole number already drops the point, which is what a count or a phone
    number needs.
  */
  return { text: String(numeric), kind: "number" };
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

/* ---------------- Small shared pieces ---------------- */

function attribute(attributes: string, name: string): string | null {
  const pattern = new RegExp(`\\b${name.replace(":", "\\:")}\\s*=\\s*"([^"]*)"`);
  return pattern.exec(attributes)?.[1] ?? null;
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

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => codePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => codePoint(parseInt(code, 16)))
    /* Last, or an escaped ampersand would be decoded twice. */
    .replace(/&amp;/g, "&");
}

/**
 * A character reference as a character — or nothing, if it is not one.
 *
 * `String.fromCodePoint` throws on anything above U+10FFFF, and a control
 * character or surrogate has no business in a cell. The file is untrusted:
 * a bad reference is dropped, never allowed to turn an upload into a crash.
 */
function codePoint(code: number): string {
  const allowed =
    Number.isInteger(code) &&
    code <= 0x10ffff &&
    (code >= 0x20 || code === 9 || code === 10 || code === 13) &&
    !(code >= 0xd800 && code <= 0xdfff);
  return allowed ? String.fromCodePoint(code) : "";
}

function isBlankRow(row: Cell[]): boolean {
  return row.every((cell) => cell.text.trim() === "");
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
