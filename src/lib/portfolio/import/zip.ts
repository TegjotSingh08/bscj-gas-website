import { inflateRawSync } from "node:zlib";

/**
 * Just enough ZIP to open a spreadsheet.
 *
 * An `.xlsx` is a ZIP of XML parts. Reading one needs a ZIP reader, and the
 * choice was a dependency or forty lines of structure parsing. This is the
 * forty lines, for the reason the CSV reader is hand-written too: every byte
 * comes from a file somebody else made, and what matters is refusing early
 * and legibly rather than decoding fast.
 *
 * **It reads the central directory, never the local headers' sizes.** A local
 * header may carry zeroes for the sizes with the real values in a trailing
 * data descriptor, which is exactly the shape a streaming writer produces.
 * The central directory is written last and is always complete, so it is the
 * only trustworthy index — and taking it also means a truncated file fails at
 * once instead of halfway through a part.
 *
 * Deliberately not supported, and refused by name rather than mis-read:
 * encryption, ZIP64, and compression methods other than *stored* and
 * *deflate*. A password-protected workbook is a real thing an agency might
 * send, and "could not read it" with the reason is worth more than a parse
 * error from deep inside an XML reader.
 */

export const ZIP_LIMITS = {
  /** The whole archive. An agency portfolio export is far smaller. */
  bytes: 8 * 1024 * 1024,
  /**
   * Any single part, decompressed.
   *
   * The cap that matters: a 2 KB entry may claim to decompress to gigabytes,
   * and a reader that believes it is a denial-of-service waiting for a file
   * somebody else made. Checked against the declared size *before* inflating,
   * and against the real output afterwards.
   */
  partBytes: 32 * 1024 * 1024,
  /**
   * Everything decompressed, summed. The per-part cap alone allows 512 × 32 MB;
   * this is the bound on what one upload can make the server hold.
   */
  totalBytes: 64 * 1024 * 1024,
  /** Entries in the archive. A workbook has tens, not thousands. */
  entries: 512,
} as const;

export type ZipProblem =
  | { kind: "not_a_zip" }
  | { kind: "too_large"; bytes: number }
  | { kind: "encrypted" }
  | { kind: "unsupported_compression"; method: number }
  | { kind: "zip64" }
  | { kind: "too_many_entries"; entries: number }
  | { kind: "part_too_large"; name: string }
  | { kind: "corrupt"; detail: string };

export type ZipResult =
  | { ok: true; entries: Map<string, Buffer> }
  | { ok: false; problem: ZipProblem };

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

/** The flag bit a writer sets when the entry is encrypted. */
const FLAG_ENCRYPTED = 0x0001;

/**
 * Every part of the archive, by name.
 *
 * Returns a problem rather than throwing: this is reached from a file upload
 * and the caller has a person to explain it to.
 */
export function readZip(bytes: Uint8Array): ZipResult {
  if (bytes.byteLength > ZIP_LIMITS.bytes) {
    return { ok: false, problem: { kind: "too_large", bytes: bytes.byteLength } };
  }

  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  const eocd = findEndOfCentralDirectory(buffer);
  if (eocd < 0) return { ok: false, problem: { kind: "not_a_zip" } };

  const entryCount = buffer.readUInt16LE(eocd + 10);
  const directoryOffset = buffer.readUInt32LE(eocd + 16);

  /*
    ZIP64 marks its real values with 0xFFFF / 0xFFFFFFFF sentinels in these
    fields. A spreadsheet never needs it, so it is named and refused rather
    than being read as a wrong offset.
  */
  if (entryCount === 0xffff || directoryOffset === 0xffffffff) {
    return { ok: false, problem: { kind: "zip64" } };
  }
  if (entryCount > ZIP_LIMITS.entries) {
    return { ok: false, problem: { kind: "too_many_entries", entries: entryCount } };
  }
  if (directoryOffset >= buffer.length) {
    return { ok: false, problem: { kind: "corrupt", detail: "directory offset" } };
  }

  const entries = new Map<string, Buffer>();
  let expanded = 0;
  let cursor = directoryOffset;

  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > buffer.length) {
      return { ok: false, problem: { kind: "corrupt", detail: "directory ended early" } };
    }
    if (buffer.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) {
      return { ok: false, problem: { kind: "corrupt", detail: "directory entry" } };
    }

    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);

    const name = buffer.toString("utf8", cursor + 46, cursor + 46 + nameLength);

    if (flags & FLAG_ENCRYPTED) {
      return { ok: false, problem: { kind: "encrypted" } };
    }
    if (method !== 0 && method !== 8) {
      return { ok: false, problem: { kind: "unsupported_compression", method } };
    }
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff) {
      return { ok: false, problem: { kind: "zip64" } };
    }
    if (uncompressedSize > ZIP_LIMITS.partBytes) {
      return { ok: false, problem: { kind: "part_too_large", name } };
    }

    /*
      Directories and anything outside the workbook are skipped rather than
      inflated. A spreadsheet carries images and printer settings that this
      has no use for, and the cheapest way not to mishandle them is not to
      read them.
    */
    if (!name.endsWith("/") && isWorkbookPart(name)) {
      const part = inflateEntry(
        buffer,
        localOffset,
        method,
        compressedSize,
        name,
      );
      if (!part.ok) return part;
      expanded += part.data.length;
      if (expanded > ZIP_LIMITS.totalBytes) {
        return { ok: false, problem: { kind: "part_too_large", name } };
      }
      if (entries.has(name)) {
        return { ok: false, problem: { kind: "corrupt", detail: `duplicate ${name}` } };
      }
      entries.set(name, part.data);
    }

    cursor += 46 + nameLength + extraLength + commentLength;
  }

  return { ok: true, entries };
}

/** XML under `xl/` plus the content-types part; images and the rest are never inflated. */
function isWorkbookPart(name: string): boolean {
  return /^(xl\/.*\.(xml|rels)|\[Content_Types\]\.xml)$/i.test(name);
}

type PartResult = { ok: true; data: Buffer } | { ok: false; problem: ZipProblem };

function inflateEntry(
  buffer: Buffer,
  localOffset: number,
  method: number,
  compressedSize: number,
  name: string,
): PartResult {
  if (localOffset + 30 > buffer.length) {
    return { ok: false, problem: { kind: "corrupt", detail: `local header for ${name}` } };
  }
  if (buffer.readUInt32LE(localOffset) !== LOCAL_SIGNATURE) {
    return { ok: false, problem: { kind: "corrupt", detail: `local header for ${name}` } };
  }

  /*
    The *name* and *extra* lengths are read from the local header rather than
    the central one. They are allowed to differ — a writer may put an extra
    field in one and not the other — and using the central directory's lengths
    here puts the read a few bytes off the start of the data, which decodes as
    corruption somewhere much less obvious.
  */
  const nameLength = buffer.readUInt16LE(localOffset + 26);
  const extraLength = buffer.readUInt16LE(localOffset + 28);
  const start = localOffset + 30 + nameLength + extraLength;
  const end = start + compressedSize;

  if (end > buffer.length) {
    return { ok: false, problem: { kind: "corrupt", detail: `truncated ${name}` } };
  }

  const raw = buffer.subarray(start, end);

  if (method === 0) {
    if (raw.length > ZIP_LIMITS.partBytes) {
      return { ok: false, problem: { kind: "part_too_large", name } };
    }
    return { ok: true, data: Buffer.from(raw) };
  }

  try {
    const data = inflateRawSync(raw, { maxOutputLength: ZIP_LIMITS.partBytes });
    return { ok: true, data };
  } catch (error) {
    /*
      `maxOutputLength` makes an over-large part an error rather than a
      process that runs out of memory. Both land here; the message separates
      them because one is a hostile file and the other is a broken one.
    */
    const message = error instanceof Error ? error.message : "";
    if (/maxOutputLength|buffer/i.test(message)) {
      return { ok: false, problem: { kind: "part_too_large", name } };
    }
    return { ok: false, problem: { kind: "corrupt", detail: `could not decompress ${name}` } };
  }
}

/**
 * The end-of-central-directory record, searched from the back.
 *
 * It is the last thing in the file unless there is a trailing comment, so the
 * search is bounded by the longest comment a ZIP may carry (65,535) plus the
 * record itself. Searching the whole file would find a false positive in
 * compressed data eventually.
 */
function findEndOfCentralDirectory(buffer: Buffer): number {
  const smallest = 22;
  if (buffer.length < smallest) return -1;

  const earliest = Math.max(0, buffer.length - (0xffff + smallest));
  for (let i = buffer.length - smallest; i >= earliest; i -= 1) {
    if (buffer.readUInt32LE(i) === EOCD_SIGNATURE) {
      /* The comment length must account for the rest of the file exactly. */
      const commentLength = buffer.readUInt16LE(i + 20);
      if (i + smallest + commentLength === buffer.length) return i;
    }
  }
  return -1;
}

/** What to tell somebody who uploaded a file this could not open. */
export function describeZipProblem(problem: ZipProblem): string {
  switch (problem.kind) {
    case "not_a_zip":
      return "That file is not a readable spreadsheet. If it was renamed to .xlsx from something else, upload the original.";
    case "too_large":
      return `That file is ${(problem.bytes / (1024 * 1024)).toFixed(1)} MB. The limit is ${ZIP_LIMITS.bytes / (1024 * 1024)} MB.`;
    case "encrypted":
      return "That workbook is password-protected. Open it, save a copy without the password, and upload that.";
    case "unsupported_compression":
      return "That workbook uses a compression this cannot read. Open it and save it again as .xlsx.";
    case "zip64":
      return "That workbook is in a large-archive format this cannot read. Open it and save it again as .xlsx.";
    case "too_many_entries":
      return "That file contains far more parts than a spreadsheet does.";
    case "part_too_large":
      return "Part of that workbook is far larger than a portfolio export should be.";
    case "corrupt":
      return "That workbook could not be read — it looks incomplete or damaged. Open it, save it again, and upload the new copy.";
  }
}
