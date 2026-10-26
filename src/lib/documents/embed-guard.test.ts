import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

/**
 * The generator doubles as the phone editor's renderer (`?embed=1`). It must
 * only draw there: no second autosave, signature or submission path. And the
 * framing exception that lets the editor load it must stay on that one route.
 */
const root = path.resolve(import.meta.dirname, "../../..");
const html = readFileSync(path.join(root, "vendor/cp12-generator/index.html"), "utf8");

function body(name: string): string {
  const start = html.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} exists`);
  return html.slice(start, start + 400);
}

describe("embedded renderer", () => {
  test("every function that writes to the server refuses in embed mode, first thing", () => {
    for (const name of ["connectedSaveNow", "connectedSubmit", "putSignature"]) {
      assert.match(body(name), /if\(EMBED\)\s*return/, `${name} must start with the embed guard`);
    }
  });

  test("there are no other writes to the server", () => {
    const writes = [...html.matchAll(/fetch\(jobUrl\('([^']+)'\)\s*,\s*\{[^}]*?method:\s*'(PUT|POST|DELETE|PATCH)'/g)].map((m) => `${m[2]} ${m[1]}`);
    assert.deepEqual(writes.sort(), ["POST /submission", "PUT /draft", "PUT /signature"]);
    assert.ok(!/sendBeacon|XMLHttpRequest/.test(html));
  });
});

describe("framing", () => {
  test("only the certificate route may be framed, and only by the same origin", async () => {
    const config = (await import("../../../next.config")).default;
    const rules = await config.headers!();
    const frame = rules.flatMap((rule) =>
      rule.headers.filter((h) => h.key.toLowerCase() === "x-frame-options").map((h) => [rule.source, h.value] as const),
    );
    assert.deepEqual(frame, [
      ["/:path*", "DENY"],
      ["/engineer/certificate/:path*", "SAMEORIGIN"],
    ]);
  });
});
