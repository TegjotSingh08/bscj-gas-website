import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { crc32 as zlibCrc32 } from "node:zlib";

import { columnFor } from "@/lib/portfolio/import/columns";
import { parseCsv } from "@/lib/portfolio/import/csv";
import { safeCell, toCsv } from "./csv";
import { CERTIFICATE_LIMITS, certificateFileNames, overLimit, readCertificateFilter, REGISTER_HEADINGS, registerRows, type NamedCertificate } from "./rows";
import { crc32, zipParts } from "./zip";

describe("a CSV cell", () => {
  test("that a spreadsheet would run is made text", () => {
    for (const value of ["=1+1", "+cmd|' /C calc'!A0", "-2+3", "@SUM(A1)", "\t=1", "\r=1", "\n=1", "  =1+1", "\uFF1D1+1", "+44+1", "+A1"]) assert.equal(safeCell(value), `'${value}`, JSON.stringify(value));
  });
  test("that is a telephone number, a postcode or an ordinary name is not touched", () => {
    for (const value of ["+447700900000", "+44 (0)1902 000000", "01902 000000", "WV1 1AA", "O'Brien", "Rose-Lea", "14a", "2027-01-05", "a=b", ""]) assert.equal(safeCell(value), value);
  });
  test("survives commas, quotes, new lines and accents, and the file starts with a byte order mark", () => {
    const row = ['Smith, "Bob"', "Line one\r\nline two", "Zoë Müller", null];
    const bytes = Buffer.from(toCsv(["a", "b", "c", "d"], [row]), "utf8");
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    const parsed = parseCsv(bytes);
    assert.ok(parsed.ok);
    assert.deepEqual(parsed.table.header, ["a", "b", "c", "d"]);
    assert.deepEqual(parsed.table.rows, [['Smith, "Bob"', "Line one\r\nline two", "Zoë Müller", ""]]);
  });
});

describe("the ZIP", () => {
  const at = new Date("2026-12-25T10:20:30Z");
  test("uses the standard CRC-32", () => {
    assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
    assert.equal(crc32(new Uint8Array()), 0);
    const bytes = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7919) % 256));
    if (typeof zlibCrc32 === "function") assert.equal(crc32(bytes), zlibCrc32(bytes));
  });
  test("records sizes, offsets and the UTF-8 flag, in both headers", () => {
    const zip = Buffer.concat(zipParts([{ name: "Zoë.pdf", bytes: Buffer.from("hello"), modified: at }, { name: "b.pdf", bytes: new Uint8Array(), modified: at }]));
    const end = zip.length - 22;
    assert.equal(zip.readUInt32LE(end), 0x06054b50);
    assert.equal(zip.readUInt16LE(end + 10), 2);
    const directory = zip.readUInt32LE(end + 16);
    assert.equal(directory + zip.readUInt32LE(end + 12), end);
    assert.equal(zip.readUInt32LE(directory), 0x02014b50);
    for (const start of [6, directory + 8]) assert.equal(zip.readUInt16LE(start), 0x0800);
    assert.equal(zip.readUInt32LE(directory + 20), 5);
    const second = directory + 46 + Buffer.byteLength("Zoë.pdf");
    assert.equal(zip.readUInt32LE(zip.readUInt32LE(second + 42)), 0x04034b50);
  });
  test("refuses two files with one name", () => {
    assert.throws(() => zipParts([1, 2].map(() => ({ name: "a.pdf", bytes: new Uint8Array(1), modified: at }))));
  });
  test("passes the system's own unzip, byte for byte, even when empty", (t) => {
    if (spawnSync("unzip", ["-v"]).error) return t.skip("no unzip on this machine");
    const dir = mkdtempSync(path.join(tmpdir(), "bscj-zip-"));
    try {
      const file = path.join(dir, "test.zip");
      const contents = Buffer.from(Array.from({ length: 70_000 }, (_, i) => (i * 31) % 256));
      writeFileSync(file, Buffer.concat(zipParts([{ name: "one.pdf", bytes: contents, modified: at }, { name: "Café, 2 Zoë Street.pdf", bytes: Buffer.from("two"), modified: at }])));
      assert.match(execFileSync("unzip", ["-t", file], { encoding: "utf8" }), /No errors detected/);
      assert.ok(execFileSync("unzip", ["-p", file, "one.pdf"]).equals(contents));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("certificate file names", () => {
  const base: NamedCertificate = { houseOrName: "14", street: "Fixture Street", postcode: "WV1 1AA", productId: "cp12", inspectionDate: "2026-12-01", certificateNumber: "C-1", version: 1, status: "issued" };
  const name = (over: Partial<NamedCertificate>) => certificateFileNames([{ ...base, ...over }])[0]!;

  test("say the address, service, date and number", () => {
    assert.equal(name({}), "14 Fixture Street, WV1 1AA - CP12 - 2026-12-01 - C-1.pdf");
    assert.equal(name({ version: 2 }), "14 Fixture Street, WV1 1AA - CP12 - 2026-12-01 - C-1 version 2.pdf");
    assert.match(name({ status: "superseded" }), /C-1 SUPERSEDED\.pdf$/);
  });
  test("are accepted by Windows and a Mac whatever the address holds", () => {
    const awkward = ["../../etc/passwd", 'Flat 2/3 "Rose": <A>|B?*\\', "Line\r\none\ttwo", "\u202Egnp.exe", "CON.", "...hidden", "x".repeat(400), "é".repeat(400), "🏠".repeat(200)];
    for (const houseOrName of awkward) {
      const made = name({ houseOrName });
      assert.doesNotMatch(made, /[<>:"/\\|?*\p{Cc}\p{Cf}]/u, made);
      assert.doesNotMatch(made, /^[. ]|\uFFFD/);
      assert.doesNotMatch(made, /^(con|prn|aux|nul)\s*\./i);
      assert.ok(Buffer.byteLength(made) <= 255, `${Buffer.byteLength(made)} bytes`);
      assert.match(made, /WV1 1AA - CP12 - 2026-12-01 - C-1\.pdf$/);
    }
    assert.match(name({ houseOrName: "Café Zoë" }), /^Café Zoë Fixture Street/);
  });
  test("never clash, including by case alone", () => {
    const names = certificateFileNames([base, base, { ...base, street: "FIXTURE STREET" }]);
    assert.equal(new Set(names.map((n) => n.toLowerCase())).size, 3);
    assert.match(names[1]!, / \(2\)\.pdf$/);
  });
});

describe("which certificates", () => {
  test("blank is no bound; nonsense is refused rather than ignored", () => {
    assert.deepEqual(readCertificateFilter({ from: "", to: null, landlord: " " }), { ok: true, filter: { from: null, to: null, landlordId: null } });
    for (const raw of [{ from: "2026-02-30" }, { to: "yesterday" }, { from: "2026-12-02", to: "2026-12-01" }, { landlord: "1 or 1=1" }]) assert.equal(readCertificateFilter(raw).ok, false);
  });
  test("the limits are stated, with how to narrow", () => {
    assert.equal(overLimit(CERTIFICATE_LIMITS.files, CERTIFICATE_LIMITS.bytes), null);
    assert.match(overLimit(CERTIFICATE_LIMITS.files + 1, 1)!, /151 certificates.*up to 150 certificates and 60 MB.*shorter range/);
    assert.ok(overLimit(1, CERTIFICATE_LIMITS.bytes + 1));
  });
});

describe("the register", () => {
  const property = { id: "p", externalRef: "PR-1", houseOrName: "14", street: "Fixture Street", town: null, postcode: "WV1 1AA", landlordName: "Ada" };
  const make = (over: Partial<Parameters<typeof registerRows>[0]>) =>
    registerRows({ properties: [property], positions: [], certificates: [], jobs: [], ...over }).map((row) => Object.fromEntries(REGISTER_HEADINGS.map((h, i) => [h, row[i]])));
  const job = (reference: string, productId: string, appointmentStart: string | null, status = "scheduled") => ({ propertyId: "p", productId, reference, status, appointmentStart: appointmentStart ? new Date(appointmentStart) : null, createdAt: new Date("2026-12-01") });

  test("headings are unique, and the importer reads only the ones that mean the same to it", () => {
    assert.equal(new Set(REGISTER_HEADINGS).size, REGISTER_HEADINGS.length);
    const known = REGISTER_HEADINGS.map((h) => columnFor(h)?.key).filter(Boolean);
    assert.deepEqual(known, ["externalRef", "fullAddress", "houseOrName", "street", "town", "postcode", "landlordName"]);
    for (const row of registerRows({ properties: [property], positions: [], certificates: [], jobs: [] })) assert.equal(row.length, REGISTER_HEADINGS.length);
  });
  test("a property with nothing on file is still there, with blanks", () => {
    const [row] = make({});
    assert.equal(row!["Full address"], "14 Fixture Street, WV1 1AA");
    for (const h of ["Service", "Renewal date on file", "Last inspection date", "Latest certificate number", "Job reference", "Appointment date"]) assert.equal(row![h], null, h);
    assert.equal(row!["Work in hand"], "No");
  });
  test("a boiler service never makes a CP12 look in hand", () => {
    const rows = make({ positions: [{ propertyId: "p", productId: "cp12", dueDate: "2026-12-31", inspectionDate: null }], jobs: [job("BSCJ-B", "boiler-service", "2027-06-30T23:30:00Z")] });
    assert.deepEqual(rows.map((r) => [r.Service, r["Work in hand"], r["Job reference"], r["Appointment date"]]), [
      ["Gas Safety Certificate (CP12)", "No", null, null],
      ["Annual Boiler Service", "Work booked", "BSCJ-B", "2027-07-01"],
    ]);
  });
  test("a bundle's job covers both services and its certificate only the CP12", () => {
    const rows = make({
      certificates: [{ propertyId: "p", productId: "cp12-boiler-service", certificateNumber: "C-9", inspectionDate: "2026-01-02", issuedAt: new Date() }],
      jobs: [job("BSCJ-X", "cp12-boiler-service", null, "awaiting_tenant")],
    });
    assert.deepEqual(rows.map((r) => [r["Latest certificate number"], r["Last inspection date"], r["Job reference"], r["Appointment date"]]), [["C-9", "2026-01-02", "BSCJ-X", null], [null, null, "BSCJ-X", null]]);
  });
  test("a newer inspection on file does not borrow an older certificate's number unseen", () => {
    const [row] = make({
      positions: [{ propertyId: "p", productId: "cp12", dueDate: "2027-05-01", inspectionDate: "2026-05-02" }],
      certificates: ["2024-01-01", "2025-05-01"].map((inspectionDate, i) => ({ propertyId: "p", productId: "cp12", certificateNumber: `C-${i}`, inspectionDate, issuedAt: new Date() })),
      jobs: [job("BSCJ-1", "cp12", "2027-01-05T10:00:00Z"), job("BSCJ-2", "cp12", null, "awaiting_tenant")],
    });
    assert.deepEqual([row!["Last inspection date"], row!["Latest certificate number"], row!["Latest certificate inspection date"]], ["2026-05-02", "C-1", "2025-05-01"]);
    assert.deepEqual([row!["Job reference"], row!["Appointment date"]], ["BSCJ-1; BSCJ-2", "2027-01-05; not booked"]);
  });
});
