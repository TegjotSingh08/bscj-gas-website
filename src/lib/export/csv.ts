/**
 * Writing a CSV somebody will open in a spreadsheet.
 *
 * Two hazards, and they pull in opposite directions:
 *
 * - **A cell that begins `=`, `+`, `-` or `@` is a formula.** Quoting does not
 *   stop it: the quotes are CSV syntax and are gone by the time Excel looks at
 *   the value. A landlord's name typed as `=HYPERLINK(...)` would run on the
 *   machine of whoever opened the file. A leading apostrophe makes it text.
 * - **A telephone number begins `+` and is not a formula.** Prefixing it would
 *   damage the value for any other program that reads the file, so a cell that
 *   is only a `+` followed by digits, spaces and brackets is left as it is. It
 *   holds no operator, reference or function, so there is nothing to run.
 *
 * Every cell is quoted, so commas, quotes and new lines survive unchanged. The
 * byte order mark is what makes Excel read the file as UTF-8; without it an
 * accented name is shown as two wrong characters.
 */

const BOM = "\uFEFF";

/** `+44 7700 900000`, `+44 (0)1902 000000`. No operator can appear in it. */
const TELEPHONE = /^\+\d[\d ()]*$/;

/**
 * What a spreadsheet may treat as the start of a formula. Leading white space
 * is looked past because some programs trim it first; the full-width forms are
 * folded to the ordinary ones by some versions of Excel.
 */
const FORMULA = /^(?:[\t\r\n]|\s*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20])/;

export function safeCell(value: string): string {
  // Postgres cannot hold a NUL, but nothing else promised that.
  const text = value.replace(/\0/g, "");
  if (TELEPHONE.test(text)) return text;
  return FORMULA.test(text) ? `'${text}` : text;
}

const quote = (value: string) => `"${safeCell(value).replace(/"/g, '""')}"`;

/** Blank for anything not on file. Never "N/A", "unknown" or a nought. */
export function toCsv(headings: readonly string[], rows: readonly (readonly (string | null | undefined)[])[]): string {
  const lines = [headings, ...rows].map((row) => row.map((cell) => quote(cell ?? "")).join(","));
  return `${BOM}${lines.join("\r\n")}\r\n`;
}
