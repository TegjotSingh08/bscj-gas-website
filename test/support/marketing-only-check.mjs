/**
 * Proves the marketing-only build end to end, with no live dependency.
 *
 *     node test/support/marketing-only-check.mjs
 *
 * Starts `next dev` with `BSCJ_MARKETING_ONLY=1`, **no database and no V2
 * secrets**, and with Google Calendar, Redis, Resend and Postcodes.io replaced
 * by the in-process fixtures (`scripts/browser-fixtures.mjs`). Any other
 * outbound host is refused and recorded. All data is fictional and every
 * address ends `.invalid`, so nothing can reach a person.
 *
 * It drives the real routes (availability, postcode, hold, book) and then
 * reads what the application sent to the *fake* calendar and *fake* mailbox.
 * That is evidence about the code and its calls. It is not evidence that the
 * live Google, Upstash or Resend accounts behave the same way.
 */

import { spawn, execSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

const PORT = Number(process.env.BSCJ_CHECK_PORT ?? 3101);
const BASE = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(path.join(tmpdir(), "bscj-mo-"));
const STATE = path.join(dir, "state.json");
const privateKey = execSync(
  "openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 2>/dev/null",
).toString();

const env = {
  ...process.env,
  NODE_ENV: "development",
  NEXT_TELEMETRY_DISABLED: "1",
  // The deployment shape under test.
  BSCJ_MARKETING_ONLY: "1",
  BSCJ_AGENCY_PAGE: "1",
  // Explicitly set or empty: dotenv never overrides a variable that is already set,
  // so a developer's .env.local cannot put a database or secret in this run.
  // A database URL that would be reachable if anything tried: the switch must ignore it.
  DATABASE_URL: "postgres://user:pw@db.example.invalid/neondb",
  DATABASE_URL_UNPOOLED: "",
  AUTH_SECRET: "",
  ACCESS_SECRET_KEY: "",
  SCHEDULING_TOKEN_SECRET: "",
  BLOB_READ_WRITE_TOKEN: "",
  STRIPE_SECRET_KEY: "",
  BSCJ_PAYMENTS_ENABLED: "",
  CRON_SECRET: "",
  // The B2C integrations, all pointed at fixtures.
  GOOGLE_SERVICE_ACCOUNT_EMAIL: "fixture@example.invalid",
  GOOGLE_PRIVATE_KEY: privateKey,
  GOOGLE_CALENDAR_ID: "fixture-calendar",
  UPSTASH_REDIS_REST_URL: "https://fixture-redis.invalid",
  UPSTASH_REDIS_REST_TOKEN: "fixture-token",
  RESEND_API_KEY: "fixture-resend-key",
  BOOKING_EMAIL_FROM: "fixtures@example.invalid",
  BOOKING_EMAIL_REPLY_TO: "reply@example.invalid",
  BOOKING_NOTIFICATION_EMAIL: "owner-notify@example.invalid",
  BSCJ_TEST_FIXTURES: "1",
  BSCJ_FIXTURE_BLOCK_EXTERNAL: "1",
  BSCJ_FIXTURE_STATE: STATE,
  NODE_OPTIONS: `--import ./scripts/browser-fixtures.mjs ${process.env.NODE_OPTIONS ?? ""}`,
};

delete env.BSCJ_EMAIL_ALLOWED_RECIPIENTS; // unset, not empty: an empty allowlist would refuse every send
const server = spawn("npx", ["next", "dev", "--port", String(PORT)], {
  env,
  stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
server.stdout.on("data", (d) => (log += d));
server.stderr.on("data", (d) => (log += d));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const state = () => JSON.parse(readFileSync(STATE, "utf8"));
const results = [];
const check = (name, fn) =>
  fn().then(
    () => results.push(`ok   ${name}`),
    (e) => {
      results.push(`FAIL ${name}: ${e.message.replace(/\s+/g," ").slice(0,300)}`);
      process.exitCode = 1;
    },
  );

let ipCounter = 1;
async function req(method, p, body) {
  // A distinct client address per request, so the (real) rate limiter does not
  // throttle a test that is deliberately sending many bad requests.
  const headers = { "x-forwarded-for": `10.9.${Math.floor(ipCounter / 250)}.${ipCounter++ % 250}` };
  if (body) headers["Content-Type"] = "application/json";
  const res = await fetch(BASE + p, {
    method,
    redirect: "manual",
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = await res.clone().json();
  } catch {}
  return { status: res.status, json };
}

try {
  for (let i = 0; i < 90; i++) {
    try {
      if ((await fetch(BASE + "/book")).status === 200) break;
    } catch {}
    await sleep(1000);
  }

  // ---- Boundary: every private surface, method by method -------------------
  const privateGets = [
    "/portal", "/portal/login", "/portal/jobs", "/portal/portfolio/import",
    "/admin", "/admin/login", "/admin/jobs", "/admin/billing",
    "/engineer", "/engineer/jobs", "/engineer/certificate",
    "/schedule", "/schedule/abc", "/schedule/confirmed",
    "/account/forgot", "/account/set-password", "/pay/x", "/pay/x/return",
    "/api/portal/anything", "/api/admin/anything", "/api/engineer/anything",
    "/api/documents/anything", "/api/auth/session", "/api/auth/signin",
    "/api/cron/outbox", "/api/webhooks/stripe", "/schedule/api/confirm",
  ];
  await check("every private GET answers 404 or 401 (never 200, never a redirect)", async () => {
    for (const p of privateGets) {
      const r = await req("GET", p);
      assert.ok([404, 401].includes(r.status), `${p} -> ${r.status}`);
    }
  });
  await check("every private POST (server actions and APIs) is refused", async () => {
    for (const p of ["/portal", "/portal/jobs", "/admin", "/admin/login", "/portal/login", "/engineer/certificate", "/account/forgot", "/account/set-password", "/schedule", "/schedule/api/confirm", "/pay/x", "/api/webhooks/stripe", "/api/cron/outbox", "/api/auth/callback/credentials", "/api/portal/anything", "/api/admin/anything"]) {
      const r = await req("POST", p, { a: 1 });
      assert.ok([404, 401].includes(r.status), `${p} -> ${r.status}`);
    }
  });

  // ---- Public pages stay public -------------------------------------------
  await check("public site, B2B pages and booking page are 200", async () => {
    for (const p of ["/", "/book", "/letting-agents", "/portfolio-management", "/how-it-works", "/agency-login", "/contact", "/terms", "/privacy", "/gas-safety-certificate-wolverhampton", "/sitemap.xml", "/robots.txt"]) {
      const r = await req("GET", p);
      assert.equal(r.status, 200, p);
    }
  });
  await check("agency login names no portal while no destination is approved", async () => {
    const html = await (await fetch(BASE + "/agency-login")).text();
    for (const to of ["/portal/login", "/admin/login", '/login"']) assert.ok(!html.includes(`"${to}`) && !html.includes(`example${to}`), `links to ${to}`);
    assert.ok(html.includes('href="/agency-login"'), "Login should lead to the page that explains access");
    assert.ok(html.includes("by arrangement"), "no by-arrangement wording");
  });

  // ---- Printed QR cards ----------------------------------------------------
  await check("the printed /book address opens the booking page directly, tagged or not", async () => {
    for (const p of ["/book", "/book?src=qr", "/book?product=cp12&src=qr"]) {
      const r = await fetch(BASE + p, { redirect: "manual" });
      assert.equal(r.status, 200, `${p} -> ${r.status}`);
      const html = await r.text();
      assert.match(html, /<h1/, `${p} has no heading`);
      assert.ok(!/type="password"/.test(html), `${p} asks for a password`);
    }
  });
  await check("a trailing slash redirects to /book and keeps the query", async () => {
    const r = await fetch(BASE + "/book/?src=qr", { redirect: "manual" });
    assert.equal(r.status, 308);
    const to = new URL(r.headers.get("location"), BASE);
    assert.equal(to.pathname + to.search, "/book?src=qr");
  });
  await check("every internal link on every public page leads somewhere", async () => {
    const pages = ["/", "/letting-agents", "/portfolio-management", "/how-it-works", "/gas-safety-and-boiler-servicing", "/landlords-and-homeowners", "/request-a-demo", "/commercial-enquiries", "/agency-login", "/about", "/contact", "/gas-safety-certificate-wolverhampton", "/terms", "/terms/2026-08-31", "/privacy", "/book"];
    const links = new Set();
    for (const p of pages) {
      const html = await (await fetch(BASE + p)).text();
      for (const [, href] of html.matchAll(/<a[^>]+href="([^"]+)"/g)) {
        if (href.startsWith("/")) links.add(href.split("#")[0] || "/");
        else if (href.startsWith("tel:")) assert.match(href, /^tel:\+44\d{10}$/, `${p}: ${href}`);
        else if (href.startsWith("mailto:")) assert.match(href, /^mailto:[a-z]+@bscj-solutions\.com(\?|$)/, `${p}: ${href}`);
        else if (href.includes("wa.me")) assert.match(href, /^https:\/\/wa\.me\/44\d{10}/, `${p}: ${href}`);
      }
      assert.ok(html.includes('href="/book"'), `${p} has no way to book`);
    }
    for (const href of links) {
      const r = await fetch(BASE + href, { redirect: "manual" });
      assert.equal(r.status, 200, `${href} -> ${r.status}`);
    }
  });

  // ---- B2C: availability and postcode -------------------------------------
  let slot;
  await check("availability returns bookable days for each product", async () => {
    for (const product of ["cp12", "boiler-service", "cp12-boiler-service"]) {
      const r = await req("GET", `/api/availability?product=${product}`);
      assert.equal(r.status, 200, product);
      assert.ok(Array.isArray(r.json.days) && r.json.days.length > 0, product);
      if (product === "cp12") {
        slot = r.json.days.flatMap((d) => d.slots ?? [])[0];
      }
    }
    assert.ok(slot, "no slot found in the availability payload");
  });
  await check("unknown product is refused", async () => {
    assert.equal((await req("GET", "/api/availability?product=nonsense")).status, 400);
  });
  await check("postcode check: covered, outside area, unknown, malformed", async () => {
    const wv = await req("POST", "/api/address/postcode", { postcode: "WV1 1AA" });
    assert.equal(wv.json.status, "valid", JSON.stringify(wv.json));
    assert.equal(wv.json.covered, true, JSON.stringify(wv.json));
    const sw = await req("POST", "/api/address/postcode", { postcode: "SW1A 1AA" });
    assert.equal(sw.json.status, "valid", JSON.stringify(sw.json));
    assert.equal(sw.json.covered, false, JSON.stringify(sw.json));
    const nf = await req("POST", "/api/address/postcode", { postcode: "ZZ99 9ZZ" });
    assert.equal(nf.json.status, "not_found", JSON.stringify(nf.json));
    assert.equal((await req("POST", "/api/address/postcode", { postcode: "nope" })).json.status, "malformed");
  });

  const slotStart = slot?.startIso;
  const customer = {
    productId: "cp12",
    fullName: "Test Customer",
    email: "customer@example.invalid",
    phone: "07700 900123",
    houseOrName: "1",
    street: "Fictional Street",
    postcode: "WV1 1AA",
    addressConfirmedByCustomer: true,
    termsAccepted: true,
    termsVersion: readFileSync("src/lib/booking/terms.ts", "utf8").match(/TERMS_VERSION = "([\d-]+)"/)[1],
    customerType: "homeowner",
    applianceCount: 3,
    earlyPerformanceRequested: true,
    company: "",
  };

  // ---- B2C: validation failures create nothing ----------------------------
  await check("validation failures: 400 with messages, no calendar event, no email", async () => {
    const base = { ...customer, slotStart, idempotencyKey: "validation-key-000" };
    const bad = [
      { ...base, termsAccepted: false },
      { ...base, email: "not-an-email" },
      { ...base, phone: "12345" },
      { ...base, postcode: "XXXX" },
      { ...base, fullName: "" },
      { ...base, addressConfirmedByCustomer: false },
      { ...base, company: "bot-filled" },
      { ...base, applianceCount: 0 },
      { ...base, slotStart: "tomorrow" },
      // Inside the 14-day cancellation period the early-performance request is required.
      { ...base, earlyPerformanceRequested: false },
    ];
    for (const body of bad) {
      const r = await req("POST", "/api/book", body);
      assert.ok(r.status >= 400 && r.status < 500, `expected 4xx, got ${r.status}`);
    }
    const s = state();
    assert.equal(Object.keys(s.events).length, 0, "an event was created");
    assert.equal((s.mail ?? []).length, 0, "an email was sent");
  });
  await check("a booking without a valid hold is refused and creates nothing", async () => {
    const r = await req("POST", "/api/book", {
      ...customer, slotStart, idempotencyKey: "nohold-key-0001",
      holdToken: "0".repeat(64),
    });
    assert.ok(r.status >= 400, `status ${r.status}`);
    assert.equal(Object.keys(state().events).length, 0);
  });

  // ---- B2C: success --------------------------------------------------------
  let reference;
  await check("hold, book and confirm; price and duration come from the server", async () => {
    const hold = await req("POST", "/api/hold", { slotStart, productId: "cp12" });
    assert.equal(hold.status, 200, JSON.stringify(hold.json));
    const r = await req("POST", "/api/book", {
      ...customer,
      slotStart,
      holdToken: hold.json.token,
      idempotencyKey: "success-key-0001",
      // A browser must not be able to set these; the server ignores them.
      price: 1,
      durationMinutes: 5,
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.ok, true);
    reference = r.json.booking.reference;
    assert.ok(reference);
    assert.match(JSON.stringify(r.json.booking), /45/, "confirmation does not show the £45 price");
  });
  await check("the fake calendar received one event with the expected time, length and details", async () => {
    const events = Object.values(state().events);
    assert.equal(events.length, 1);
    const [e] = events;
    assert.equal(new Date(e.start).toISOString(), new Date(slotStart).toISOString());
    assert.equal((new Date(e.end) - new Date(e.start)) / 60000, 45, "CP12 must be a 45 minute event");
    assert.ok(JSON.stringify(e).includes("Fictional Street") || (e.summary ?? "").length > 0);
    assert.notEqual(e.status, "cancelled");
  });
  // The confirmation email is sent after the response, so wait for it.
  for (let i = 0; i < 20 && !(state().mail ?? []).length; i++) await sleep(500);
  await check("the fake mailbox received a confirmation to the customer and nothing to anyone else", async () => {
    const mail = state().mail ?? [];
    const toCustomer = mail.filter((m) => JSON.stringify(m.to).includes("customer@example.invalid"));
    assert.equal(toCustomer.length, 1, "expected exactly one customer email");
    const m = toCustomer[0];
    assert.match(m.text, /£45/);
    assert.match(m.text, new RegExp(reference));
    assert.match(m.text, /Fictional Street/);
    assert.match(m.text, /cancel/i, "cancellation information missing");
    for (const x of mail) {
      const to = JSON.stringify(x.to);
      assert.ok(to.includes(".invalid"), `email to a non-fixture address: ${to}`);
    }
  });
  await check("repeating the same submission creates no second event and no second customer email", async () => {
    const hold = await req("POST", "/api/hold", { slotStart, productId: "cp12" });
    await req("POST", "/api/book", {
      ...customer, slotStart, holdToken: hold.json?.token, idempotencyKey: "success-key-0001",
    });
    const s = state();
    assert.equal(Object.keys(s.events).length, 1);
    const toCustomer = (s.mail ?? []).filter((m) => JSON.stringify(m.to).includes("customer@example.invalid"));
    assert.equal(toCustomer.length, 1);
  });
  await check("the booked slot is no longer offered", async () => {
    const r = await req("GET", "/api/availability?product=cp12");
    const all = r.json.days.flatMap((d) => d.slots ?? []).map((x) => x.startIso);
    assert.ok(!all.includes(slotStart), "booked slot still offered");
  });

  // ---- Nothing else was contacted -----------------------------------------
  await check("no outbound host other than the fixtures was contacted", async () => {
    assert.deepEqual(state().blocked ?? [], [], JSON.stringify(state().blocked));
  });
} finally {
  server.kill("SIGTERM");
  await sleep(500);
  console.log(results.join("\n"));
  if (process.exitCode) console.log("\n--- server log tail ---\n" + log.slice(-1500));
  rmSync(dir, { recursive: true, force: true });
}
