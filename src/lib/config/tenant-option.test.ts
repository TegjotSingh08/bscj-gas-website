import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { loginHref, portalLoginHref, tenantRequestHref } from "./publication";

const env = (value?: string) => ({ BSCJ_TENANT_REQUEST_ORIGIN: value }) as unknown as NodeJS.ProcessEnv;

test("asking BSCJ to arrange a time is not offered unless this build says where", () => {
  assert.equal(tenantRequestHref(env()), null);
  for (const bad of ["", "1", "http://platform.example", "https://platform.example/x", "https://user:pw@platform.example", "https://platform.example?key=1", "javascript:alert(1)"]) assert.equal(tenantRequestHref(env(bad)), null, bad);
  assert.equal(tenantRequestHref(env("https://platform.example")), "https://platform.example/arrange-with-tenant");
});

test("the agency login address is read by the same rule as before", () => {
  const portal = (value: string) => portalLoginHref({ BSCJ_PORTAL_URL: value } as unknown as NodeJS.ProcessEnv);
  assert.deepEqual(portal("https://p.example/"), { signIn: "https://p.example/login", forgot: "https://p.example/account/forgot" });
  assert.equal(portal("https://p.example/portal"), null);
});

test("Login goes to the one login page when it is known, and otherwise to a page that explains access", () => {
  const login = (value?: string) => loginHref({ BSCJ_PORTAL_URL: value } as unknown as NodeJS.ProcessEnv);
  assert.equal(login("https://p.example"), "https://p.example/login");
  for (const none of [undefined, "", "http://p.example", "https://p.example/admin", "https://u:p@p.example", "javascript:alert(1)"]) assert.equal(login(none), "/agency-login", String(none));
});

test("every Login on the site uses that one address, and the site takes no password", () => {
  for (const file of ["src/components/Header.tsx", "src/components/Footer.tsx", "src/components/b2b/parts.tsx"]) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /loginHref/, file);
    assert.ok(!/portal\/login|admin\/login|type="password"/.test(source), file);
  }
  assert.equal([...readFileSync("src/components/Header.tsx", "utf8").matchAll(/href=\{loginHref\}/g)].length, 2, "in the bar and in the menu");
});

test("the choice is a link: this site takes no tenant's details for it and calls nothing", () => {
  const source = readFileSync("src/components/LandlordChoice.tsx", "utf8");
  assert.ok(!/fetch\(|<form|<input|use client/.test(source));
  assert.match(source, /if \(!requestHref\) return null;/);
});
