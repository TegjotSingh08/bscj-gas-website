import { test, describe } from "node:test";
import assert from "node:assert/strict";

import nextConfig, { PILOT_HOST, pilotNoIndex } from "../../../next.config";
import robots from "../../app/robots";
import { business } from "@/lib/business";

/** Next matches a `has` value as an anchored pattern against the host without its port. */
const applies = (host: string) => pilotNoIndex.has.every((h) => new RegExp(`^${h.value}$`).test(host));

describe("the pilot asks to stay out of search results, and nothing else does", () => {
  test("only the pilot's own host matches", () => {
    assert.equal(applies(PILOT_HOST), true);
    for (const host of [
      new URL(business.url).host,
      "bscj-solutions.com",
      "bscj-gas-website.vercel.app",
      "bscj-v2-pilotxvercel.app",
      "bscj-v2-pilot.vercel.app.example.test",
      "localhost",
    ]) {
      assert.equal(applies(host), false, host);
    }
  });

  test("no rule without a host condition sends noindex", async () => {
    const rules = await nextConfig.headers!();
    assert.ok(rules.includes(pilotNoIndex));
    for (const rule of rules.filter((r) => !r.has)) {
      assert.ok(!rule.headers.some((h) => h.key.toLowerCase() === "x-robots-tag"), rule.source);
    }
  });

  test("robots.txt still lets crawlers fetch pages, or they would never read the header", () => {
    const { rules } = robots();
    assert.deepEqual(rules, [{ userAgent: "*", allow: "/" }]);
  });
});
