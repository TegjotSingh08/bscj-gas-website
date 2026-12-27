import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { marketingOnlyRewrites, MARKETING_ONLY_PRIVATE_PREFIXES } from "../../../next.config";
import { portalLoginHref } from "./publication";

const env = (v: Record<string, string>) => v as unknown as NodeJS.ProcessEnv;

describe("marketing-only build", () => {
  test("adds nothing unless exactly 1", () => {
    assert.deepEqual(marketingOnlyRewrites(env({})), []);
    assert.deepEqual(marketingOnlyRewrites(env({ BSCJ_MARKETING_ONLY: "true" })), []);
  });

  test("hides every private surface and never the public site or booking", () => {
    const sources = marketingOnlyRewrites(env({ BSCJ_MARKETING_ONLY: "1" })).map((r) => r.source);
    for (const p of ["/admin", "/portal", "/engineer", "/schedule", "/arrange-with-tenant", "/account", "/pay", "/api/webhooks", "/api/cron", "/api/auth"]) {
      assert.ok(sources.includes(p) && sources.includes(`${p}/:path*`), p);
    }
    for (const p of ["/book", "/api/book", "/api/availability", "/api/hold", "/api/address", "/", "/agency-login"]) {
      assert.ok(!MARKETING_ONLY_PRIVATE_PREFIXES.some((x) => p === x || p.startsWith(`${x}/`)), p);
    }
  });
});

describe("where Agency login leads", () => {
  test("relative on a full deployment", () => {
    assert.equal(portalLoginHref(env({}))?.signIn, "/portal/login");
  });
  test("a marketing-only deployment with no portal URL links nowhere", () => {
    assert.equal(portalLoginHref(env({ BSCJ_MARKETING_ONLY: "1" })), null);
  });
  test("a plain https portal origin is used", () => {
    assert.equal(
      portalLoginHref(env({ BSCJ_MARKETING_ONLY: "1", BSCJ_PORTAL_URL: "https://portal.example.test" }))?.signIn,
      "https://portal.example.test/portal/login",
    );
  });
  test("anything that is not a bare https origin is refused, never half-used", () => {
    for (const bad of ["http://portal.example.test", "https://a:b@portal.example.test", "https://portal.example.test/x", "https://portal.example.test/?next=//evil", "javascript:alert(1)", "not a url"]) {
      assert.equal(portalLoginHref(env({ BSCJ_PORTAL_URL: bad })), null, bad);
    }
  });
});
