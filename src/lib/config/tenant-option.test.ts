import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { portalLoginHref, tenantRequestHref } from "./publication";

const env = (value?: string) => ({ BSCJ_TENANT_REQUEST_ORIGIN: value }) as unknown as NodeJS.ProcessEnv;

test("asking BSCJ to arrange a time is not offered unless this build says where", () => {
  assert.equal(tenantRequestHref(env()), null);
  for (const bad of ["", "1", "http://platform.example", "https://platform.example/x", "https://user:pw@platform.example", "https://platform.example?key=1", "javascript:alert(1)"]) assert.equal(tenantRequestHref(env(bad)), null, bad);
  assert.equal(tenantRequestHref(env("https://platform.example")), "https://platform.example/arrange-with-tenant");
});

test("the agency login address is read by the same rule as before", () => {
  const portal = (value: string) => portalLoginHref({ BSCJ_PORTAL_URL: value } as unknown as NodeJS.ProcessEnv);
  assert.deepEqual(portal("https://p.example/"), { signIn: "https://p.example/portal/login", forgot: "https://p.example/account/forgot" });
  assert.equal(portal("https://p.example/portal"), null);
});

test("the choice is a link: this site takes no tenant's details for it and calls nothing", () => {
  const source = readFileSync("src/components/LandlordChoice.tsx", "utf8");
  assert.ok(!/fetch\(|<form|<input|use client/.test(source));
  assert.match(source, /if \(!requestHref\) return null;/);
});
