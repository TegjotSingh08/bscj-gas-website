/**
 * Just enough ZIP to hand over a folder of PDFs.
 *
 * The counterpart of the importer's reader (`portfolio/import/zip.ts`), and
 * hand-written for the same reason: it is a page of structure, not a library.
 *
 * **Stored, never compressed.** A PDF is already compressed, so deflating one
 * costs time and saves nothing. It also means every size is known before a byte
 * is written, so nothing here needs a trailing data descriptor.
 *
 * **Names are UTF-8 and say so** (general-purpose bit 11). Without the flag an
 * unzipper may read the name in an old DOS code page and an accented street
 * comes out wrong.
 *
 * No ZIP64: the caller's limits are far below 4 GB and 65,535 entries, and
 * going past either throws rather than writing a wrapped number.
 */

const TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/** CRC-32 as ZIP defines it (IEEE 802.3, reflected). */
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export type ZipFile = { name: string; bytes: Uint8Array; modified: Date };

const UTF8_NAMES = 0x0800;
const VERSION = 20;

/** ZIP keeps time as DOS did: from 1980, to the nearest two seconds. */
function dosDateTime(at: Date): { date: number; time: number } {
  const year = Math.min(Math.max(at.getUTCFullYear(), 1980), 2107);
  return {
    date: ((year - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate(),
    time: (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | (at.getUTCSeconds() >> 1),
  };
}

/**
 * The archive, as the pieces to send in order.
 *
 * Pieces rather than one buffer so the PDFs are not all copied a second time:
 * each file's own bytes are one of the pieces, untouched.
 */
export function zipParts(files: readonly ZipFile[]): Uint8Array[] {
  if (files.length >= 0xffff) throw new RangeError("Too many files for a ZIP without ZIP64.");

  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  const seen = new Set<string>();
  let offset = 0;

  for (const file of files) {
    if (seen.has(file.name)) throw new Error("Two files in the ZIP have the same name.");
    seen.add(file.name);

    const name = Buffer.from(file.name, "utf8");
    const size = file.bytes.length;
    const { date, time } = dosDateTime(file.modified);

    // The 26 bytes a local header and its directory entry have in common.
    const common = Buffer.alloc(26);
    common.writeUInt16LE(VERSION, 0);
    common.writeUInt16LE(UTF8_NAMES, 2);
    common.writeUInt16LE(0, 4); // stored
    common.writeUInt16LE(time, 6);
    common.writeUInt16LE(date, 8);
    common.writeUInt32LE(crc32(file.bytes), 10);
    common.writeUInt32LE(size, 14);
    common.writeUInt32LE(size, 18);
    common.writeUInt16LE(name.length, 22);
    common.writeUInt16LE(0, 24); // no extra field

    const local = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), common, name]);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(VERSION, 4);
    common.copy(entry, 6);
    // Comment length, disk number and both attribute fields stay nought.
    entry.writeUInt32LE(offset, 42);
    directory.push(entry, name);

    parts.push(local, file.bytes);
    offset += local.length + size;
    if (offset > 0xffffffff) throw new RangeError("Too large for a ZIP without ZIP64.");
  }

  const directoryBytes = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directoryBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  parts.push(directoryBytes, end);
  return parts;
}
