import { deflateRawSync } from "node:zlib";

/**
 * Builds real `.xlsx` files for tests.
 *
 * **Not a mock of the reader's input — an actual workbook.** The point of the
 * XLSX work is that a file somebody else's system produced can be read, so a
 * test that hands the reader a hand-made object proves nothing about zip
 * offsets, shared strings or date serials. This writes the zip and the XML
 * parts, and the reader opens them the same way it opens a file from an
 * agency.
 *
 * It is deliberately a little crude: entries can be stored or deflated so
 * both paths are exercised, and the sheet XML is written sparsely with real
 * cell references so gaps behave like gaps.
 */

export type FixtureCell =
  | string
  | number
  | null
  | { shared: string }
  | { inline: string }
  | { number: number }
  | { dateSerial: number }
  | { boolean: boolean }
  | { formulaResult: string };

export type FixtureSheet = {
  name: string;
  rows: FixtureCell[][];
  /** Rows to leave out entirely, 1-based, so the sheet has real gaps. */
  skipRows?: number[];
};

export type FixtureWorkbook = {
  sheets: FixtureSheet[];
  /** Compress the parts rather than storing them. */
  deflate?: boolean;
};

const DATE_STYLE = 1;

export function buildXlsx(workbook: FixtureWorkbook): Buffer {
  const shared: string[] = [];
  const sharedIndex = new Map<string, number>();
  const intern = (value: string): number => {
    const existing = sharedIndex.get(value);
    if (existing !== undefined) return existing;
    const index = shared.length;
    shared.push(value);
    sharedIndex.set(value, index);
    return index;
  };

  const sheetXmls = workbook.sheets.map((sheet) => sheetXml(sheet, intern));

  const parts: [string, string][] = [
    ["[Content_Types].xml", contentTypes(workbook.sheets.length)],
    ["_rels/.rels", rootRels()],
    ["xl/workbook.xml", workbookXml(workbook.sheets)],
    ["xl/_rels/workbook.xml.rels", workbookRels(workbook.sheets.length)],
    ["xl/sharedStrings.xml", sharedStringsXml(shared)],
    ["xl/styles.xml", stylesXml()],
    ...sheetXmls.map(
      (xml, index) => [`xl/worksheets/sheet${index + 1}.xml`, xml] as [string, string],
    ),
  ];

  return zip(parts, workbook.deflate ?? false);
}

/* ---------------- The XML parts ---------------- */

function contentTypes(sheets: number): string {
  const overrides = Array.from(
    { length: sheets },
    (_, i) =>
      `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
  ).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${overrides}</Types>`;
}

function rootRels(): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
}

function workbookXml(sheets: FixtureSheet[]): string {
  const entries = sheets
    .map(
      (sheet, index) =>
        `<sheet name="${escapeXml(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${entries}</sheets></workbook>`;
}

function workbookRels(sheets: number): string {
  const entries = Array.from(
    { length: sheets },
    (_, i) =>
      `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
  ).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${entries}</Relationships>`;
}

function sharedStringsXml(strings: string[]): string {
  const items = strings.map((s) => `<si><t>${escapeXml(s)}</t></si>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${items}</sst>`;
}

/** Style 0 is General; style 1 carries a built-in date format (14 = d/m/yyyy). */
function stylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;Paid&quot; #,##0"/></numFmts><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs></styleSheet>`;
}

function sheetXml(sheet: FixtureSheet, intern: (v: string) => number): string {
  const skip = new Set(sheet.skipRows ?? []);
  const rows: string[] = [];

  sheet.rows.forEach((cells, rowIndex) => {
    const rowNumber = rowIndex + 1;
    if (skip.has(rowNumber)) return;

    const encoded = cells
      .map((cell, columnIndex) => cellXml(cell, columnLetter(columnIndex) + rowNumber, intern))
      .filter((x): x is string => x !== null)
      .join("");

    rows.push(`<row r="${rowNumber}">${encoded}</row>`);
  });

  return `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.join("")}</sheetData></worksheet>`;
}

function cellXml(
  cell: FixtureCell,
  reference: string,
  intern: (v: string) => number,
): string | null {
  if (cell === null || cell === "") return null;

  if (typeof cell === "string") {
    return `<c r="${reference}" t="s"><v>${intern(cell)}</v></c>`;
  }
  if (typeof cell === "number") {
    return `<c r="${reference}"><v>${cell}</v></c>`;
  }
  if ("shared" in cell) {
    return `<c r="${reference}" t="s"><v>${intern(cell.shared)}</v></c>`;
  }
  if ("inline" in cell) {
    return `<c r="${reference}" t="inlineStr"><is><t>${escapeXml(cell.inline)}</t></is></c>`;
  }
  if ("number" in cell) {
    return `<c r="${reference}"><v>${cell.number}</v></c>`;
  }
  if ("dateSerial" in cell) {
    return `<c r="${reference}" s="${DATE_STYLE}"><v>${cell.dateSerial}</v></c>`;
  }
  if ("boolean" in cell) {
    return `<c r="${reference}" t="b"><v>${cell.boolean ? 1 : 0}</v></c>`;
  }
  if ("formulaResult" in cell) {
    return `<c r="${reference}" t="str"><f>A1</f><v>${escapeXml(cell.formulaResult)}</v></c>`;
  }
  return null;
}

function columnLetter(index: number): string {
  let letters = "";
  let n = index + 1;
  while (n > 0) {
    const remainder = (n - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* ---------------- The zip ---------------- */

const CRC_TABLE = (() => {
  const table: number[] = [];
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(parts: [string, string][], deflate: boolean): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;

  for (const [name, xml] of parts) {
    const content = Buffer.from(xml, "utf8");
    const stored = deflate ? deflateRawSync(content) : content;
    const method = deflate ? 8 : 0;
    const crc = crc32(content);
    const nameBytes = Buffer.from(name, "utf8");

    const local = Buffer.alloc(30 + nameBytes.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(stored.length, 18);
    local.writeUInt32LE(content.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    nameBytes.copy(local, 30);

    locals.push(local, stored);

    const central = Buffer.alloc(46 + nameBytes.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(stored.length, 20);
    central.writeUInt32LE(content.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBytes.copy(central, 46);
    centrals.push(central);

    offset += local.length + stored.length;
  }

  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(parts.length, 8);
  end.writeUInt16LE(parts.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);

  return Buffer.concat([...locals, directory, end]);
}
