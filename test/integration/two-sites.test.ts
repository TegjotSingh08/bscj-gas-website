import { generateKeyPairSync } from "node:crypto";

process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";
process.env.TZ = "UTC";
const OUTSIDE = {
  GOOGLE_SERVICE_ACCOUNT_EMAIL: "robot@fixture.example.invalid",
  GOOGLE_PRIVATE_KEY: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  GOOGLE_CALENDAR_ID: "shared@calendar.example.invalid",
  UPSTASH_REDIS_REST_URL: "https://store.example.invalid",
  UPSTASH_REDIS_REST_TOKEN: "fixture",
};
Object.assign(process.env, OUTSIDE);

import { fork, type ChildProcess } from "node:child_process";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

/**
 * The public website and this office, confirming for the same day at the same moment.
 *
 * **Both run their real code**: the website's from its own folder, in its own program,
 * and this office's here against a real database. They share one stand-in calendar and
 * one stand-in store, each answering after a short random wait, as separate services do.
 *
 * Needs the website's folder, so it only runs when told where that is:
 *
 *   BSCJ_WEBSITE_ROOT=../bscj-work-public-day-limit   (then the integration command)
 *
 * Pointed at a website without `day-places.ts` it fails, which is the reason the two
 * have to be released in order: see docs/SHARED_SCHEDULING.md.
 */
const WEBSITE = process.env.BSCJ_WEBSITE_ROOT;
const ROUNDS = 20;

// One calendar and one store ---------------------------------------------------
type Entry = { id: string; start: string; end: string };
const calendar = new Map<string, Entry>();
const store = new Map<string, { value: string; until: number }>();
/** How the calendar treats a new entry. `lost`: it is written, and the answer never arrives. */
let writes: "work" | "refused" | "lost" = "work";

const live = (key: string) => { const held = store.get(key); return held && held.until > Date.now() ? held.value : null; };
function command([name, ...args]: string[]): unknown {
  switch (name) {
    case "GET": return live(args[0]);
    case "MGET": return args.map(live);
    case "TTL": return live(args[0]) === null ? -2 : Math.ceil((store.get(args[0])!.until - Date.now()) / 1000);
    case "SET": {
      if (args.includes("NX") && live(args[0]) !== null) return null;
      store.set(args[0], { value: args[1], until: Date.now() + Number(args.at(-1)) * 1000 });
      return "OK";
    }
    case "EVAL": {
      const [script, , key, value] = args;
      if (script.includes("INCR")) {
        const count = Number(live(key) ?? 0) + 1;
        store.set(key, { value: String(count), until: Date.now() + Number(value) * 1000 });
        return count;
      }
      return live(key) === value && store.delete(key) ? 1 : 0;
    }
  }
  throw new Error(`the stand-in store does not know ${name}`);
}
/** Free/busy as Google gives it: periods that touch are one period. */
function busy() {
  const merged: { start: string; end: string }[] = [];
  for (const { start, end } of [...calendar.values()].sort((a, b) => a.start.localeCompare(b.start))) {
    const last = merged.at(-1);
    if (last && start <= last.end) last.end = end > last.end ? end : last.end;
    else merged.push({ start, end });
  }
  return merged;
}
const pause = () => new Promise((resolve) => setTimeout(resolve, 1 + Math.random() * 8));
async function world(address: string, method: string, body: string | null): Promise<Response> {
  await pause();
  const url = new URL(address);
  let answer: Response;
  if (url.host === "store.example.invalid") answer = Response.json({ result: command(JSON.parse(body!)) });
  else if (url.host === "oauth2.googleapis.com") answer = Response.json({ access_token: "fixture", expires_in: 3600 });
  else if (url.host === "api.postcodes.io") answer = Response.json({ status: 200, result: { postcode: "WV1 1AB", outcode: "WV1", latitude: 52.59, longitude: -2.14, admin_district: "Wolverhampton", region: "West Midlands" } });
  else if (url.pathname.endsWith("/freeBusy")) answer = Response.json({ calendars: { [OUTSIDE.GOOGLE_CALENDAR_ID]: { busy: busy() } } });
  else if (url.pathname.includes("/events")) {
    const id = decodeURIComponent(url.pathname.split("/events/")[1] ?? "");
    if (method === "POST") {
      const event = JSON.parse(body!);
      if (writes === "refused") return Response.json({}, { status: 503 });
      if (calendar.has(event.id)) return Response.json({}, { status: 409 });
      calendar.set(event.id, { id: event.id, start: event.start.dateTime, end: event.end.dateTime });
      if (writes === "lost") return Response.json({}, { status: 504 });
      answer = Response.json({ id: event.id });
    } else if (method === "DELETE") answer = calendar.delete(id) ? new Response(null, { status: 204 }) : Response.json({}, { status: 404 });
    else {
      const found = calendar.get(id);
      answer = found ? Response.json({ id, status: "confirmed", start: { dateTime: found.start }, end: { dateTime: found.end } }) : Response.json({}, { status: 404 });
    }
  } else throw new Error(`nothing stands in for ${url.host}`);
  await pause();
  return answer;
}

// The two sites ---------------------------------------------------------------
const { setDbForTesting } = await import("../../src/lib/db/client");
const { confirmTenantAppointment } = await import("../../src/lib/scheduling/confirm");
const { settleAppointment } = await import("../../src/lib/scheduling/settle");
const { runReconciliation } = await import("../../src/lib/ops/reconcile");
const { acquireHold } = await import("../../src/lib/booking/holds");
const { DAY_PLACES_VERSION } = await import("../../src/lib/booking/day-places");
const { loadAvailability } = await import("../../src/lib/booking/availability");
const { zonedTimeToUtc } = await import("../../src/lib/booking/time");
const { TERMS_VERSION } = await import("../../src/lib/booking/terms");
const officeBook = (await import("../../src/app/api/book/route")).POST;

let conn: Connection;
let second: Connection;
let fx: Fixture;
let server: Server;
let website: ChildProcess;
const realFetch = globalThis.fetch;
const backend = new AsyncLocalStorage<Connection>();
const db = new Proxy({} as Record<string, unknown>, {
  get(_t, property) {
    const target = (backend.getStore() ?? conn).db as unknown as Record<string, unknown>;
    const value = target[property as string];
    return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
  },
});
const q = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => conn.client.query(sql, params).then((r) => r.rows as T[]);

type Answer = { status: number; body: { error?: string; days?: { date: string; slots: unknown[] }[]; token?: string } };
const waiting = new Map<string, (answer: Answer) => void>();
let websiteTerms = "";
let visitor = 0;
const onWebsite = (name: string, body?: unknown) =>
  new Promise<Answer>((resolve) => {
    const id = randomUUID();
    waiting.set(id, resolve);
    visitor += 1;
    website.send({ id, name, body, from: `198.51.${Math.floor(visitor / 250)}.${visitor % 250}` });
  });

const day = (() => {
  const base = new Date(Date.now() + 16 * 86_400_000);
  while ([0, 6].includes(base.getUTCDay())) base.setTime(base.getTime() + 86_400_000);
  return base;
})();
const at = (hour: number) => zonedTimeToUtc({ year: day.getUTCFullYear(), month: day.getUTCMonth() + 1, day: day.getUTCDate(), hour, minute: 0 }, "Europe/London").toISOString();
const isoDate = day.toISOString().slice(0, 10);

const customer = (hour: number, termsVersion: string, holdToken?: string) => ({
  slotStart: at(hour), fullName: "Wendy Website", email: "wendy@fixture.example.invalid", phone: "07700 900123",
  houseOrName: "24", street: "Example Road", postcode: "WV1 1AB", addressConfirmedByCustomer: true,
  termsAccepted: true, termsVersion, earlyPerformanceRequested: true, customerType: "landlord",
  applianceCount: 1, idempotencyKey: randomUUID(), holdToken,
});
async function websiteCustomer(hour: number) {
  const hold = await onWebsite("hold", { slotStart: at(hour) });
  return () => onWebsite("book", customer(hour, websiteTerms, hold.body.token));
}
/** The fixture's job, waiting for its tenant to choose. */
async function tenant(hour: number) {
  await q(`update job set lifecycle_status = 'awaiting_tenant', assigned_engineer_id = null, appointment_start = null, appointment_end = null, calendar_event_id = null, calendar_previous_event_id = null, calendar_sync_state = 'not_required', complete_by_date = null, product_id = 'cp12' where id = $1`, [fx.jobId]);
  const hold = await acquireHold(at(hour), "cp12");
  assert.equal(hold.status, "acquired");
  const holdToken = hold.status === "acquired" ? hold.token : "";
  return () => backend.run(second, async () => {
    const result = await confirmTenantAppointment({ jobId: fx.jobId, slotStart: at(hour), holdToken });
    if (result.status === "confirmed") await settleAppointment({ jobId: fx.jobId, slotStart: at(hour), holdToken });
    return result.status;
  });
}
/** Entries of the engineer's own, before opening time. */
function fill(count: number) {
  calendar.clear(); store.clear();
  for (let i = 0; i < count; i += 1) {
    const from = new Date(`${isoDate}T00:30:00.000Z`).getTime() + i * 3_600_000;
    calendar.set(`own-${i}`, { id: `own-${i}`, start: new Date(from).toISOString(), end: new Date(from + 1_800_000).toISOString() });
  }
}
const pending = () => q(`select calendar_sync_state as state, lifecycle_status as status from job where id = $1`, [fx.jobId]).then((r) => r[0]);

describe("two sites, one day", { skip: WEBSITE ? false : "set BSCJ_WEBSITE_ROOT to the website's folder" }, () => {
  before(async () => {
    server = createServer((request, response) => {
      let raw = "";
      request.on("data", (part) => (raw += part)).on("end", async () => {
        const { url, method, body } = JSON.parse(raw);
        const answer = await world(url, method, body);
        response.writeHead(answer.status, { "Content-Type": "application/json" }).end(answer.status === 204 ? undefined : await answer.text());
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    website = fork(path.resolve("test/support/website-worker.mjs"), {
      cwd: path.resolve(WEBSITE!),
      execArgv: ["--conditions=react-server", "--import", "./scripts/test-resolver.mjs"],
      env: { PATH: process.env.PATH, TZ: "UTC", ...OUTSIDE, TWO_SITES_WORLD: `http://127.0.0.1:${(server.address() as AddressInfo).port}` } as unknown as NodeJS.ProcessEnv,
    });
    await new Promise<void>((resolve, reject) => {
      website.once("exit", () => reject(new Error("the website did not start")));
      website.on("message", (message: { ready?: true; terms: string; id: string } & Answer) => {
        if (!message.ready) return waiting.get(message.id)!(message);
        websiteTerms = message.terms;
        resolve();
      });
    });
    await start(); conn = await connect(); second = await connect();
    await reset(conn); fx = await seed(conn); setDbForTesting(db as never);
    globalThis.fetch = ((url: string, init: RequestInit = {}) => world(String(url), init.method ?? "GET", init.body ? String(init.body) : null)) as typeof fetch;
  });
  after(async () => { globalThis.fetch = realFetch; website?.removeAllListeners("exit"); website?.kill(); server?.close(); setDbForTesting(null); await stop(); });
  beforeEach(() => { writes = "work"; });

  test("seven taken: a tenant and a website customer confirm different times together, and one succeeds", async () => {
    const wins = { tenant: 0, website: 0 };
    for (let round = 0; round < ROUNDS; round += 1) {
      fill(7);
      const [choose, buy] = [await tenant(12), await websiteCustomer(16)];
      // The website looks up the postcode first, so the tenant is held back by anything up to that long.
      const [office, site] = await Promise.all([new Promise((go) => setTimeout(go, Math.random() * 120)).then(choose), buy()]);
      const won = [office === "confirmed", site.status === 200];
      assert.deepEqual(won.filter(Boolean).length, 1, `round ${round}: ${office}, ${site.status} ${site.body.error ?? ""}, ${calendar.size} entries`);
      assert.equal(calendar.size, 8);
      assert.ok(won[0] ? ["day_full", "day_busy"].includes(site.body.error!) : ["day_full", "day_busy"].includes(office), `refused for another reason: ${office}, ${JSON.stringify(site.body)}`);
      wins[won[0] ? "tenant" : "website"] += 1;
    }
    console.log(`${ROUNDS} rounds: tenant ${wins.tenant}, website customer ${wins.website}, never both`);
  });

  test("seven taken: two on the website, or one on each site's public form, and one succeeds", async () => {
    for (let round = 0; round < ROUNDS / 2; round += 1) {
      fill(7);
      const both = await Promise.all([await websiteCustomer(12), await websiteCustomer(16)].map((buy) => buy()));
      assert.deepEqual(both.map((r) => r.status).sort(), [200, 409], JSON.stringify(both));
      assert.equal(calendar.size, 8);

      fill(7);
      const office = () => officeBook(new Request("http://office.example.invalid/api/book", { method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": `192.0.2.${round}` }, body: JSON.stringify(customer(12, TERMS_VERSION)) }));
      const pair = await Promise.all([office(), (await websiteCustomer(16))()]);
      assert.deepEqual(pair.map((r) => r.status).sort(), [200, 409]);
      assert.equal(calendar.size, 8);
    }
  });

  test("six taken: both succeed, and the day is then full on both sites", async () => {
    fill(6);
    const [choose, buy] = [await tenant(12), await websiteCustomer(16)];
    const [office, site] = await Promise.all([choose(), buy()]);
    assert.deepEqual([office, site.status], ["confirmed", 200], JSON.stringify(site.body));
    assert.equal(calendar.size, 8);
    const seen = (await onWebsite("availability")).body.days!.find((d) => d.date === isoDate);
    const here = await loadAvailability({ productId: "cp12" });
    assert.deepEqual(seen!.slots, []);
    assert.deepEqual(here.status === "ok" && here.days.find((d) => d.date === isoDate)!.slots, []);
  });

  test("a tenant's visit the calendar would not take still counts on the website, and is counted once when it is written", async () => {
    fill(6);
    const choose = await tenant(12);
    const [buy, late] = [await websiteCustomer(16), await websiteCustomer(18)];
    writes = "refused";
    assert.equal(await choose(), "confirmed");
    assert.equal((await pending()).state, "failed");
    assert.equal(calendar.size, 6);
    writes = "work";

    // Seven really: one more is right, and a ninth is not.
    assert.equal((await buy()).status, 200);
    const refused = await late();
    assert.deepEqual([refused.status, refused.body.error], [409, "day_full"]);

    // An engineer put on it while it was owed must not stop it being written.
    await q(`update job set lifecycle_status = 'engineer_assigned', assigned_engineer_id = $2 where id = $1`, [fx.jobId, fx.engineerUserId]);
    await runReconciliation();
    assert.deepEqual(await pending(), { state: "synced", status: "engineer_assigned" });
    assert.equal(calendar.size, 8);
    assert.equal([...store.keys()].filter((key) => key === `booking-place:${at(12)}`).length, 0, "the place was not given back");
    calendar.delete("own-0");
    assert.equal((await late()).status, 200, "one visit was counted twice");
  });

  test("a website booking whose answer was lost still counts here", async () => {
    fill(7);
    const buy = await websiteCustomer(16);
    writes = "lost";
    assert.equal((await buy()).status, 502);
    writes = "work";
    assert.equal(await (await tenant(12))(), "day_full");
    // Even while the calendar has yet to show it.
    calendar.delete([...calendar.keys()].at(-1)!);
    assert.equal(await (await tenant(18))(), "day_full");
  });

  test("both sites say they use the same rules", () => assert.equal(DAY_PLACES_VERSION, "shared-1"));
});
