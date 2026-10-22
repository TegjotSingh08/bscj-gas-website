import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Regression: `Referrer-Policy: no-referrer` makes a browser send `Origin: null`
 * on a native form POST, which Next's server-action origin check refuses with a
 * blank 500 (the payment button pressed before hydration, or without JavaScript).
 * The policy must still send no referrer to other sites. Read as text because the
 * test loader cannot import a `.tsx` layout.
 */
const source = readFileSync(new URL("./layout.tsx", import.meta.url), "utf8");
const metadataBlock = source.slice(source.indexOf("export const metadata"), source.indexOf("export default"));

test("the payment pages use same-origin, never no-referrer", () => {
  assert.match(metadataBlock, /referrer:\s*"same-origin"/);
  assert.doesNotMatch(metadataBlock, /referrer:\s*"no-referrer"/);
});

test("the payment pages stay out of the index", () => {
  assert.match(metadataBlock, /robots:\s*\{\s*index:\s*false,\s*follow:\s*false/);
});
