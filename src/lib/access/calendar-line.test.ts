import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import { calendarAccessLine } from "./calendar-line";

describe("calendarAccessLine", () => {
  test("an ordinary job keeps its notes line", () => {
    assert.equal(calendarAccessLine("Ring twice", false), "Access notes: Ring twice");
    assert.equal(calendarAccessLine(null, false), "Access notes: none given");
  });

  test("a job with an access arrangement never carries the free-text notes", () => {
    const line = calendarAccessLine("Key safe code 4821 on the gate", true);
    assert.ok(!line.includes("4821"));
    assert.ok(!line.toLowerCase().includes("key safe"));
  });
});

/**
 * Structured access secrets have exactly one reader. A new file that opens or
 * names the sealed column, or the module that decrypts it, is a new place a code
 * could reach an email, a calendar entry, a log or a PDF — so it has to be added
 * here deliberately, in review, rather than by accident.
 */
describe("who may touch the sealed key-safe details", () => {
  const allowed = new Set([
    "src/lib/access/secret.ts",
    "src/lib/access/service.ts",
    "src/lib/db/schema.ts",
    "src/lib/jobs/create-agent-job.ts",
  ]);

  function walk(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full, out);
      else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(full);
    }
    return out;
  }

  test("only the access service, its sealer, the schema and agent-job creation reference them", () => {
    const root = path.resolve(import.meta.dirname, "../../..");
    const offenders = walk(path.join(root, "src"))
      .map((file) => path.relative(root, file))
      .filter((rel) => !allowed.has(rel))
      .filter((rel) => /secretCiphertext|secret_ciphertext|openSecret|sealSecret/.test(readFileSync(path.join(root, rel), "utf8")));
    assert.deepEqual(offenders, []);
  });
});
