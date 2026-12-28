import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const css = readFileSync("src/app/admin/ops.css", "utf8");
const token = (name: string) => {
  const found = new RegExp(`--ops-${name}:\\s*(#[0-9a-f]{6})`).exec(css);
  assert.ok(found, `--ops-${name} is defined`);
  return found[1]!;
};
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

describe("the office's colours", () => {
  test("are the approved ones", () => {
    const approved = { bg: "#0b1423", sidebar: "#0d192a", panel: "#142238", "panel-2": "#1c2d44", border: "#2b3b52", accent: "#ff922b", text: "#f1f5f9", "text-2": "#9cafc7", success: "#22c55e", warning: "#f59e0b", error: "#ef4444" };
    for (const [name, value] of Object.entries(approved)) assert.equal(token(name), value, name);
  });

  test("words are readable on every surface they sit on (4.5:1)", () => {
    for (const surface of ["bg", "sidebar", "panel", "panel-2"]) {
      for (const ink of ["text", "text-2", "accent", "error-text"]) {
        const ratio = contrast(token(ink), token(surface));
        assert.ok(ratio >= 4.5, `${ink} on ${surface} is ${ratio.toFixed(2)}`);
      }
    }
    assert.ok(contrast(token("on-accent"), token("accent")) >= 4.5, "words on an orange button");
  });

  test("control edges, focus rings and status dots can be made out (3:1)", () => {
    for (const surface of ["bg", "panel", "panel-2"]) {
      for (const mark of ["edge", "accent", "success", "warning", "error"]) {
        const ratio = contrast(token(mark), token(surface));
        assert.ok(ratio >= 3, `${mark} on ${surface} is ${ratio.toFixed(2)}`);
      }
    }
  });
});

describe("the staff look stays on staff screens", () => {
  test("only the office's and the engineers' layouts load it", () => {
    const users = readdirSync("src", { recursive: true, encoding: "utf8" })
      .filter((f) => /\.(tsx?|css)$/.test(f) && !f.endsWith(".test.ts"))
      .filter((f) => /["']\.?\/?[^"']*ops\.css["']/.test(readFileSync(join("src", f), "utf8")));
    assert.deepEqual(users.sort(), ["app/admin/layout.tsx", "app/engineer/layout.tsx"]);
  });

  test("every rule is under .ops-shell", () => {
    const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
    const selectors = [...bare.matchAll(/(?:^|[{};])\s*([^{};@]+)\{/g)].map((m) => m[1]!.trim());
    assert.ok(selectors.length > 40);
    for (const selector of selectors) assert.ok(selector.includes(".ops-shell"), selector);
  });
});
