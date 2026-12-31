process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";
process.env.TZ = "UTC";
process.env.BSCJ_TENANT_REQUESTS = "1";
process.env.GOOGLE_CALENDAR_ID = "office@calendar.example.invalid";
process.env.BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID = process.env.GOOGLE_CALENDAR_ID;
process.env.UPSTASH_REDIS_REST_URL = "https://store.example.invalid";
process.env.BSCJ_WEBSITE_HOLD_STORE = "store.example.invalid";
process.env.BSCJ_WEBSITE_DAY_PLACES = "shared-1";

import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { test, describe, before, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

/**
 * A private landlord asks BSCJ to arrange a time with their tenant, start to finish.
 *
 * The database, the reservations, the rate limits, the outbox and every rule are
 * the real ones. Only the outside world is replaced: the calendar is a list, the
 * reservation store is a map, and "sending" an email appends it to an array.
 */

// The outside world -----------------------------------------------------------
type Entry = { id: string; start: Date; end: Date };
const diary = new Map<string, Entry>();
let calendarDown = false;
let duringWrite: (() => void) | null = null;
const up = <T>(value: T) => { if (calendarDown) throw new Error("calendar down"); return value; };
mock.module("@/lib/google/calendar", {
  namedExports: {
    CalendarNotConfiguredError: class extends Error {},
    CalendarApiError: class extends Error {},
    DuplicateBookingError: class extends Error {},
    isCalendarConfigured: () => true,
    fetchBusyPeriods: async () => [...diary.values()].map(({ start, end }) => ({ start, end })),
    fetchWebsiteBookingEvents: async () => [],
    fetchWebsiteBookingEvent: async () => null,
    fetchEvent: async (id: string) => (diary.has(id) ? { ...diary.get(id)!, status: "confirmed", isBooking: true } : null),
    eventMatchesAppointment: () => true,
    createEvent: async (e: { eventId: string; start: Date; end: Date }) => { up(null); duringWrite?.(); diary.set(e.eventId, { id: e.eventId, start: e.start, end: e.end }); return { id: e.eventId }; },
    replaceEvent: async () => up("absent"),
    deleteEvent: async (id: string) => up(diary.delete(id) ? "deleted" : "absent"),
  },
});

const kept = new Map<string, string>();
const kv = {
  setIfAbsent: async (key: string, value: string) => (kept.has(key) ? false : (kept.set(key, value), true)),
  set: async (key: string, value: string) => void kept.set(key, value),
  get: async (key: string) => kept.get(key) ?? null,
  mget: async (keys: string[]) => keys.map((key) => kept.get(key) ?? null),
  ttl: async (key: string) => (kept.has(key) ? 1800 : -2),
  deleteIfEqual: async (key: string, value: string) => (kept.get(key) === value ? kept.delete(key) : false),
  incrementWithTtl: async (key: string) => { const n = Number(kept.get(key) ?? 0) + 1; kept.set(key, String(n)); return n; },
};
mock.module("@/lib/kv/store", { namedExports: { getKvClient: () => kv, isKvConfigured: () => true, KvUnavailableError: class extends Error {} } });

type Sent = { kind: string; to: string; email: { subject: string; html: string; text: string } };
let sent: Sent[] = [];
let mailDown = false;
mock.module("@/lib/email/send", {
  namedExports: {
    MAX_ATTACHMENT_BYTES: 15 * 1024 * 1024,
    internalNotificationRecipient: () => "office@fixture.example.invalid",
    sendOutboxEmail: async (input: Sent) => { if (mailDown) return { status: "failed", reason: "provider_error", error: "down" }; sent.push(input); return { status: "sent", id: `msg-${sent.length}` }; },
  },
});
mock.module("@/lib/config/origin", { namedExports: { resolveAppOrigin: () => ({ ok: true, origin: "https://fixture.example.invalid" }) } });

let caller = "203.0.113.1";
const jar = new Map<string, string>();
mock.module("next/headers", {
  namedExports: {
    headers: async () => new Headers({ "x-forwarded-for": caller }),
    cookies: async () => ({ get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined), set: (name: string, value: string) => void jar.set(name, value), delete: () => {} }),
  },
});
mock.module("next/navigation", { namedExports: { notFound: () => { throw new Error("NOT_FOUND"); }, redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); } } });
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });

const { setDbForTesting } = await import("../../src/lib/db/client");
const { requestTenantArrangementAction } = await import("../../src/app/(request)/arrange-with-tenant/actions");
const { acceptTenantRequest, correctRequestTenant, otherOpenWork } = await import("../../src/lib/jobs/tenant-request");
const { prepareTenantMessage } = await import("../../src/lib/jobs/tenant-message");
const { arrangeStepFor, listTenantBooked, listToArrange, logTenantContact } = await import("../../src/lib/jobs/arrange-queries");
const { drainOutbox } = await import("../../src/lib/notifications/outbox");
const { accessByReference, accessByToken, tokenProblem } = await import("../../src/lib/scheduling/access");
const { confirmTenantAppointment } = await import("../../src/lib/scheduling/confirm");
const { settleAppointment } = await import("../../src/lib/scheduling/settle");
const { acquireHold } = await import("../../src/lib/booking/holds");
const { loadAvailability } = await import("../../src/lib/booking/availability");
const { cancelJob } = await import("../../src/lib/scheduling/office");
const { zonedTimeToUtc } = await import("../../src/lib/booking/time");

let conn: Connection;
let fx: Fixture;
const realFetch = globalThis.fetch;
/* Things done at once each get their own connection, as separate requests would. */
const backend = new AsyncLocalStorage<Connection>();
const db = new Proxy({} as Record<string, unknown>, {
  get(_t, property) {
    const target = (backend.getStore() ?? conn).db as unknown as Record<string, unknown>;
    const value = target[property as string];
    return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
  },
});
const spare: Connection[] = [];
const atOnce = <T>(...work: (() => Promise<T>)[]) => Promise.all(work.map((run, i) => backend.run(spare[i], run)));
before(async () => { await start(); conn = await connect(); for (let i = 0; i < 3; i += 1) spare.push(await connect()); });
after(async () => { globalThis.fetch = realFetch; setDbForTesting(null); await stop(); });
beforeEach(async () => {
  await reset(conn);
  fx = await seed(conn);
  setDbForTesting(db as never);
  diary.clear(); kept.clear(); jar.clear();
  sent = []; mailDown = false; calendarDown = false; duringWrite = null; caller = "203.0.113.1";
  process.env.BSCJ_TENANT_REQUESTS = "1";
  process.env.BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID = process.env.GOOGLE_CALENDAR_ID;
  process.env.BSCJ_WEBSITE_HOLD_STORE = "store.example.invalid";
  process.env.BSCJ_WEBSITE_DAY_PLACES = "shared-1";
  globalThis.fetch = (async (url: string) => {
    const code = decodeURIComponent(String(url).split("/").pop()!);
    if (code.startsWith("ZZ")) return new Response("{}", { status: 404 });
    const far = code.startsWith("EH");
    return Response.json({ status: 200, result: { postcode: code, outcode: code.split(" ")[0], latitude: far ? 55.95 : 52.59, longitude: far ? -3.19 : -2.14, admin_district: "Wolverhampton", region: "West Midlands" } });
  }) as typeof fetch;
});

const q = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => conn.client.query(sql, params).then((r) => r.rows as T[]);
const admin = () => ({ user: { id: fx.adminUserId, name: "Fixture", email: "admin@fixture.example.invalid", role: "admin" }, scope: { kind: "all" } }) as never;

const ANSWERS = {
  productId: "cp12", applianceCount: "1", houseOrName: "7", street: "Private Road", postcode: "wv1 1ab",
  landlordName: "Lena Landlord", landlordEmail: "lena@fixture.example.invalid", landlordPhone: "07700 900111",
  tenantName: "Tom Tenant", tenantEmail: "tom@fixture.example.invalid", tenantPhone: "07700 900222",
  addressConfirmed: "on", tenantTold: "on", termsAccepted: "on", earlyRequested: "on", website: "",
};
function form(over: Record<string, string> = {}) {
  const data = new FormData();
  for (const [k, v] of Object.entries({ ...ANSWERS, submissionKey: randomUUID(), ...over })) data.set(k, v);
  return data;
}
const ask = (over: Record<string, string> = {}) => requestTenantArrangementAction({}, form(over));
const requests = () => q<{ id: string; reference: string; lifecycle_status: string }>(`select id, reference, lifecycle_status from job where source = 'website_landlord' order by created_at`);
async function asked(over: Record<string, string> = {}) {
  const state = await ask(over);
  assert.ok(state.saved, JSON.stringify(state));
  return (await requests()).at(-1)!;
}
async function invited(over: Record<string, string> = {}) {
  const job = await asked(over);
  assert.equal((await acceptTenantRequest({ session: admin(), jobId: job.id })).status, "accepted");
  await drainOutbox();
  return job;
}
const toTenant = () => sent.filter((m) => m.to === ANSWERS.tenantEmail);
const linkIn = (m: Sent) => /\/schedule\/([A-Za-z0-9_-]{40,})/.exec(m.email.text)![1];
const step = async (id: string) => (await arrangeStepFor({ kind: "all" }, id))?.step.code ?? null;
function slot(hour: number) {
  const base = new Date(Date.now() + 9 * 86_400_000);
  while (base.getUTCDay() === 0 || base.getUTCDay() === 6) base.setTime(base.getTime() + 86_400_000);
  return zonedTimeToUtc({ year: base.getUTCFullYear(), month: base.getUTCMonth() + 1, day: base.getUTCDate(), hour, minute: 0 }, "Europe/London").toISOString();
}
async function held(at: string) {
  const hold = await acquireHold(at, "cp12");
  assert.equal(hold.status, "acquired", JSON.stringify(hold));
  return hold.status === "acquired" ? hold.token : "";
}
async function choose(jobId: string, at: string) {
  const holdToken = await held(at);
  const result = await confirmTenantAppointment({ jobId, slotStart: at, holdToken });
  await settleAppointment({ jobId, slotStart: at, holdToken });
  return { result, holdToken };
}

describe("asking", () => {
  test("one request: a reference, the landlord paying, a separate tenant, no time, and nobody contacted", async () => {
    const state = await ask({ applianceCount: "4" });
    const [job] = await q(`select * from job where source = 'website_landlord'`);
    assert.equal(state.saved!.reference, job.reference);
    assert.equal(state.saved!.total, "£60");
    assert.equal(job.price_total_pence, 6000);
    assert.equal(job.lifecycle_status, "draft");
    assert.equal(job.customer_id, job.billing_customer_id);
    assert.equal(job.appointment_start, null);
    assert.equal(diary.size, 0);
    assert.equal([...kept.keys()].some((key) => key.includes("hold")), false);
    const [payer] = await q(`select email from customer where id = $1`, [job.billing_customer_id]);
    assert.equal(payer.email, ANSWERS.landlordEmail);
    assert.equal((await q(`select 1 from customer where email = $1`, [ANSWERS.tenantEmail])).length, 0);

    await drainOutbox();
    assert.deepEqual(sent.map((m) => m.to), ["office@fixture.example.invalid"]);
    for (const secret of ["Tom", "Lena", "Private Road", "WV1", "07700"]) assert.ok(!sent[0].email.text.includes(secret), secret);
    assert.deepEqual(await accessByReference(String(job.reference), "WV1 1AB", "c1"), { status: "denied" });
  });

  test("a price sent by the browser is ignored", async () => {
    await asked({ price: "1", totalPence: "1", lifecycleStatus: "scheduled" });
    assert.deepEqual(await q(`select price_total_pence, lifecycle_status from job where source = 'website_landlord'`), [{ price_total_pence: 4500, lifecycle_status: "draft" }]);
  });

  test("the same form sent twice, even at once, is one request with one reference", async () => {
    const submissionKey = randomUUID();
    const again = () => ask({ submissionKey });
    const states = [...(await atOnce(again, again, again)), await again()];
    assert.equal(new Set(states.map((s) => s.saved?.reference)).size, 1, JSON.stringify(states));
    assert.equal((await requests()).length, 1);
    assert.equal((await q(`select 1 from outbound_email where kind = 'tenant-request-received'`)).length, 1);
  });

  test("a fresh form for work already asked for is refused, without giving the reference away", async () => {
    const job = await asked();
    const attempts: Record<string, string>[] = [{}, { street: " private  ROAD " }, { productId: "cp12-boiler-service" }];
    for (const over of attempts) {
      const again = await ask(over);
      assert.match(again.error ?? "", /already have an open request/);
      assert.ok(!JSON.stringify(again).includes(job.reference));
    }
    assert.equal((await requests()).length, 1);
    caller = "203.0.113.2";
    await asked({ productId: "boiler-service" });
    await asked({ houseOrName: "8" });
    const fresh = () => ask({ houseOrName: "10" });
    assert.deepEqual((await atOnce(fresh, fresh, fresh)).filter((state) => state.saved).length, 1);
  });

  test("a returning landlord's record is reused and an existing tenant is never overwritten", async () => {
    await asked();
    await asked({ productId: "boiler-service", tenantName: "Somebody Else", tenantPhone: "07700 900333" });
    assert.equal((await q(`select 1 from customer where email = $1`, [ANSWERS.landlordEmail])).length, 1);
    assert.deepEqual((await q<{ name: string; ended_on: string | null }>(`select t.name, t.ended_on from tenancy t join property p on p.id = t.property_id where p.postcode = 'WV1 1AB' and p.street = 'Private Road' order by t.name`)), [{ name: "Somebody Else", ended_on: null }, { name: "Tom Tenant", ended_on: null }]);
  });

  test("bad answers save nothing and say which box", async () => {
    const cases: [Record<string, string>, string][] = [
      [{ tenantEmail: "", tenantPhone: "" }, "tenantEmail"], [{ tenantEmail: "nonsense" }, "tenantEmail"], [{ tenantEmail: ANSWERS.landlordEmail }, "tenantEmail"],
      [{ tenantPhone: ANSWERS.landlordPhone }, "tenantPhone"], [{ tenantTold: "" }, "tenantTold"], [{ termsAccepted: "" }, "termsAccepted"],
      [{ productId: "free" }, "productId"], [{ applianceCount: "99" }, "applianceCount"], [{ postcode: "ZZ1 1ZZ" }, "postcode"], [{ postcode: "EH1 1AA" }, "postcode"], [{ website: "spam" }, "website"],
    ];
    for (const [over, box] of cases) {
      caller = `203.0.113.${50 + cases.findIndex((c) => c[0] === over)}`;
      const state = await ask(over);
      assert.ok(!state.saved && state.errors?.[box], `${box}: ${JSON.stringify(state)}`);
    }
    assert.equal((await requests()).length, 0);
  });

  test("one caller, and everybody together, run out of requests", async () => {
    for (let i = 0; i < 5; i += 1) await asked({ houseOrName: `${20 + i}` });
    assert.match((await ask({ houseOrName: "99" })).error ?? "", /cannot take any more/);
    for (let i = 0; i < 60; i += 1) { caller = `198.51.100.${i}`; await ask({ houseOrName: `A${i}` }); }
    assert.ok((await requests()).length <= 40);
    await drainOutbox(200);
    assert.ok(sent.every((m) => m.to === "office@fixture.example.invalid"));
  });

  test("closed unless switched on, and closed while the website keeps a different calendar or a different store of held times", async () => {
    delete process.env.BSCJ_TENANT_REQUESTS;
    await assert.rejects(ask(), /NOT_FOUND/);
    process.env.BSCJ_TENANT_REQUESTS = "1";
    process.env.BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID = "website@calendar.example.invalid";
    await assert.rejects(ask(), /NOT_FOUND/);
    process.env.BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID = process.env.GOOGLE_CALENDAR_ID;
    process.env.BSCJ_WEBSITE_HOLD_STORE = "other.example.invalid";
    await assert.rejects(ask(), /NOT_FOUND/);
    assert.equal((await requests()).length, 0);
  });
});

/* The same rules the public website books by: see docs/SHARED_SCHEDULING.md. */
describe("the tenant is held to the website's own rules", () => {
  const entry = (at: string, minutes = 45) => { const start = new Date(at); const id = randomUUID(); diary.set(id, { id, start, end: new Date(start.getTime() + minutes * 60_000) }); };
  const offered = async (at: string, productId: "cp12" | "boiler-service" | "cp12-boiler-service" = "cp12") => {
    const result = await loadAvailability({ productId });
    assert.ok(result.status === "ok");
    return result.days.find((day) => day.slots.some((s) => s.startIso.slice(0, 10) === at.slice(0, 10)))?.slots.map((s) => s.label) ?? [];
  };
  const statusOf = (id: string) => q<{ lifecycle_status: string }>(`select lifecycle_status from job where id = $1`, [id]).then((r) => r[0].lifecycle_status);

  test("19:00 is the last time they can have, for every service; 20:00 and 21:00 are refused", async () => {
    for (const [i, productId] of (["cp12", "boiler-service", "cp12-boiler-service"] as const).entries()) {
      diary.clear(); kept.clear();
      const job = await invited({ productId, houseOrName: `${30 + i}` });
      assert.equal((await offered(slot(12), productId)).at(-1), "19:00", productId);
      for (const hour of [9, 20, 21]) assert.equal((await choose(job.id, slot(hour))).result.status, "slot_taken", `${productId} ${hour}`);
      assert.equal(diary.size, 0);
      assert.equal((await choose(job.id, slot(19))).result.status, "confirmed", productId);
      const [visit] = [...diary.values()];
      assert.equal((visit.end.getTime() - visit.start.getTime()) / 60_000, productId === "cp12" ? 45 : 60);
    }
  });

  test("seven entries of any kind leave room for one more; with eight the day is full", async () => {
    const job = await invited();
    const waiting = await statusOf(job.id);
    // Early-morning entries: nothing a customer could book, so only the count can stop this.
    for (let i = 0; i < 7; i += 1) entry(slot(i), 30);
    assert.ok((await offered(slot(12))).length > 0);
    entry(slot(7), 30);
    assert.deepEqual(await offered(slot(12)), []);
    assert.equal((await choose(job.id, slot(12))).result.status, "day_full");
    assert.equal(await statusOf(job.id), waiting);
    diary.delete([...diary.keys()][0]);
    kept.clear();
    assert.equal((await choose(job.id, slot(12))).result.status, "confirmed");
    assert.equal(diary.size, 8);
  });

  test("a visit whose calendar entry failed still takes a place, and only one once it is written", async () => {
    const first = await invited();
    const second = await invited({ houseOrName: "8" });
    for (let i = 0; i < 7; i += 1) entry(slot(i), 30);
    calendarDown = true;
    assert.equal((await choose(first.id, slot(11))).result.status, "confirmed");
    assert.equal(diary.size, 7);
    assert.deepEqual(await offered(slot(12)), []);
    assert.equal((await choose(second.id, slot(14))).result.status, "day_full");

    // It did reach Google after all, and one of the others was removed: seven, not eight.
    entry(slot(11));
    diary.delete([...diary.keys()][0]);
    assert.ok((await offered(slot(12))).length > 0);
  });

  test("on a full day the last check still lets a visit move within it, but nobody else gets in", async () => {
    const job = await invited();
    const other = await invited({ houseOrName: "8" });
    assert.equal((await choose(job.id, slot(12))).result.status, "confirmed");
    for (let i = 0; i < 7; i += 1) entry(slot(i), 30);
    assert.equal((await choose(other.id, slot(16))).result.status, "day_full");
    const at = slot(18);
    const moved = await confirmTenantAppointment({ jobId: job.id, slotStart: at, holdToken: await held(at) });
    assert.equal(moved.status, "confirmed", JSON.stringify(moved));
  });
});

describe("the office's check", () => {
  test("accepting contacts the tenant once and tells the landlord once, however often it is pressed", async () => {
    const job = await asked();
    assert.equal(await step(job.id), "check_request");
    const accept = () => acceptTenantRequest({ session: admin(), jobId: job.id });
    const results = await atOnce(accept, accept, accept);
    assert.equal(results.filter((r) => r.status === "accepted").length, 1);
    await atOnce(drainOutbox, drainOutbox, drainOutbox); await drainOutbox();
    assert.deepEqual(sent.map((m) => m.to).sort(), [ANSWERS.landlordEmail, ANSWERS.tenantEmail]);
    assert.equal(await step(job.id), "waiting_on_tenant");
  });

  test("a cancelled request contacts nobody", async () => {
    const job = await asked();
    assert.equal((await cancelJob({ session: admin(), jobId: job.id, reason: "Not genuine" })).status, "ok");
    assert.equal((await acceptTenantRequest({ session: admin(), jobId: job.id })).status, "refused");
    await drainOutbox();
    assert.deepEqual(sent, []);
  });

  test("other open work at the address is pointed out", async () => {
    const job = await asked();
    const second = await asked({ landlordEmail: "other@fixture.example.invalid", street: "PRIVATE road" });
    assert.deepEqual((await otherOpenWork(second.id)).map((j) => j.reference), [job.reference]);
  });

  test("only the office may accept, prepare a message or change a tenant", async () => {
    const job = await asked();
    for (const [role, scope] of [["engineer", { kind: "assigned", userId: fx.engineerUserId }], ["agent_owner", { kind: "organisation", organisationId: fx.organisationId }]] as const) {
      const session = { user: { id: fx.agentUserId, name: "x", email: "x@fixture.example.invalid", role }, scope } as never;
      for (const act of [() => acceptTenantRequest({ session, jobId: job.id }), () => prepareTenantMessage({ session, jobId: job.id }), () => correctRequestTenant({ session, jobId: job.id, name: "x", email: "", phone: "07700900999", seenAt: new Date().toISOString() })]) {
        const outcome = await act().then((r) => r, () => ({ status: "refused" }));
        assert.ok("status" in outcome ? outcome.status === "refused" : !outcome.ok, `${role}: ${JSON.stringify(outcome)}`);
      }
    }
    assert.equal((await requests())[0].lifecycle_status, "draft");
  });
});

describe("what the tenant is shown", () => {
  test("the email says who asked, for what, the reference, the link and what happens to their details, and no price", async () => {
    const job = await invited();
    const [message] = toTenant();
    for (const body of [message.email.text, message.email.html]) {
      for (const wanted of ["Your landlord, Lena Landlord,", "Private Road", "Gas Safety Certificate", job.reference, "/schedule/", "/schedule/privacy", "gave us your contact details"]) assert.ok(body.includes(wanted), wanted);
      for (const banned of [/£/, /&pound;/, /invoice/i, /\bprice/i, /07700 ?900111/, /lena@/i, /key ?safe/i, /access code/i]) assert.ok(!banned.test(body), String(banned));
    }
  });

  test("the job a tenant is given carries no price, no contact details and no key details", async () => {
    await invited();
    const view = await accessByToken(linkIn(toTenant()[0]));
    assert.equal(view!.requestedBy, "Your landlord, Lena Landlord,");
    assert.ok(!/price|pence|£|total|invoice|payer|billing|@|07700|\+44|accessNotes|keySafe/i.test(JSON.stringify(view)), JSON.stringify(view));
  });

  test("a reference alone is never enough, and guessing is limited", async () => {
    const job = await invited();
    assert.deepEqual(await accessByReference(job.reference, "", "g1"), { status: "denied" });
    assert.deepEqual(await accessByReference(job.reference, "WV9 9ZZ", "g1"), { status: "denied" });
    assert.equal((await accessByReference(job.reference, "WV1 1AB", "g2")).status, "ok");
    const later = [];
    for (let i = 0; i < 8; i += 1) later.push((await accessByReference(job.reference, "WV1 1AB", `g-${i}`)).status);
    assert.ok(later.at(-1) !== "ok");
  });

  test("a genuine link says why it has closed; an invented or withdrawn one says nothing", async () => {
    const job = await invited();
    const token = linkIn(toTenant()[0]);
    assert.equal(await tokenProblem(token), "unknown");
    const past = new Date(Date.now() + 91 * 86_400_000);
    assert.equal(await tokenProblem(token, past), "expired");
    assert.equal(await tokenProblem("x".repeat(43)), "unknown");
    await q(`update job set lifecycle_status = 'engineer_assigned' where id = $1`, [job.id]);
    assert.equal(await tokenProblem(token), "arranged");
    await q(`update job set lifecycle_status = 'awaiting_tenant' where id = $1`, [job.id]);
    await q(`update scheduling_token set revoked_at = now()`);
    assert.equal(await tokenProblem(token), "unknown");
    await q(`update scheduling_token set revoked_at = null`);
    await cancelJob({ session: admin(), jobId: job.id, reason: "Changed mind" });
    assert.equal(await tokenProblem(token), "cancelled");
    assert.equal(await accessByToken(token), null);
  });
});

describe("choosing a time", () => {
  test("it books once, leaves the landlord paying, and tells each of them once with no price for the tenant", async () => {
    const job = await invited();
    const before = await q(`select customer_id, billing_customer_id, price_total_pence from job where id = $1`, [job.id]);
    sent = [];
    const at = slot(10);
    const { result, holdToken } = await choose(job.id, at);
    assert.equal(result.status, "confirmed");
    assert.equal((await confirmTenantAppointment({ jobId: job.id, slotStart: at, holdToken })).status, "already");
    await drainOutbox(); await drainOutbox();
    assert.equal(diary.size, 1);
    assert.deepEqual(await q(`select customer_id, billing_customer_id, price_total_pence from job where id = $1`, [job.id]), before);
    assert.deepEqual(sent.map((m) => m.to).sort(), [ANSWERS.landlordEmail, ANSWERS.tenantEmail]);
    assert.ok(!/£|price|invoice/i.test(toTenant()[0].email.html));
    assert.match(sent.find((m) => m.to === ANSWERS.landlordEmail)!.email.text, /£45/);
    assert.equal(await step(job.id), null);
  });

  test("two tenants cannot both have one time", async () => {
    const a = await invited();
    const b = await invited({ houseOrName: "9", landlordEmail: "second@fixture.example.invalid" });
    const at = slot(10);
    const token = await held(at);
    assert.notEqual((await acquireHold(at, "cp12")).status, "acquired");
    const [first, second, repeat] = await atOnce(
      () => confirmTenantAppointment({ jobId: a.id, slotStart: at, holdToken: token }),
      () => confirmTenantAppointment({ jobId: b.id, slotStart: at, holdToken: "f".repeat(64) }),
      () => confirmTenantAppointment({ jobId: a.id, slotStart: at, holdToken: token }),
    );
    // One tenant pressing twice at once: either press may be the one that lands.
    assert.ok([first, repeat].some((press) => press.status === "confirmed"), `${first.status}, ${repeat.status}`);
    for (const press of [first, repeat]) assert.ok(!["hold_expired", "slot_taken"].includes(press.status), press.status);
    assert.notEqual(second.status, "confirmed");
    await settleAppointment({ jobId: a.id, slotStart: at, holdToken: token });
    assert.equal((await confirmTenantAppointment({ jobId: b.id, slotStart: at, holdToken: await held(at) })).status, "slot_taken");
    assert.equal(diary.size, 1);
  });

  test("an entry already in the calendar wins, and is not touched", async () => {
    const job = await invited();
    const at = new Date(slot(10));
    const genuine = { id: "genuine", start: at, end: new Date(at.getTime() + 45 * 60_000) };
    diary.set("genuine", genuine);
    assert.equal((await choose(job.id, at.toISOString())).result.status, "slot_taken");
    assert.deepEqual([...diary.values()], [genuine]);
  });

  test("the reservation outlasts the calendar write, and stays if the write fails", async () => {
    const job = await invited();
    const at = slot(10);
    let reservedDuringWrite = false;
    duringWrite = () => { reservedDuringWrite = [...kept.values()].some((v) => v.length === 64); };
    await choose(job.id, at);
    assert.equal(reservedDuringWrite, true);
    assert.equal((await kv.mget([...kept.keys()])).some((v) => v?.length === 64), false, "given back afterwards");

    const second = await invited({ houseOrName: "9" });
    calendarDown = true;
    assert.equal((await choose(second.id, slot(14))).result.status, "confirmed");
    assert.notEqual((await acquireHold(slot(14), "cp12")).status, "acquired", "nobody else can take it meanwhile");
  });
});

describe("the office's follow-up list", () => {
  test("no email: a person makes contact, and preparing a message is not sending it", async () => {
    const job = await invited({ tenantEmail: "" });
    assert.equal(toTenant().length, 0);
    assert.equal(await step(job.id), "phone_tenant");
    const message = await prepareTenantMessage({ session: admin(), jobId: job.id });
    assert.ok(message.ok);
    assert.ok(message.text.includes(job.reference) && !/£|price|WV1/i.test(message.text), message.text);
    assert.ok(await accessByToken(/schedule\/([A-Za-z0-9_-]+)/.exec(message.text)![1]));
    assert.equal(await step(job.id), "phone_tenant", "still waiting for somebody to send it");
    assert.equal(toTenant().length, 0);

    assert.equal((await logTenantContact({ session: admin(), jobId: job.id, outcome: "sent_message" })).ok, true);
    const row = await arrangeStepFor({ kind: "all" }, job.id);
    assert.equal(row!.step.code, "waiting_on_tenant");
    assert.ok(row!.lastContactAt && Date.now() - row!.lastContactAt.getTime() < 60_000);
    assert.ok(!JSON.stringify(await q(`select detail from activity where job_id = $1`, [job.id])).includes("schedule/"), "the link is not kept");
  });

  test("no reply after three days comes back to the office", async () => {
    const job = await invited();
    await q(`update outbound_email set sent_at = now() - interval '4 days' where kind = 'tenant-scheduling-invitation'`);
    assert.equal(await step(job.id), "no_response");
    assert.equal((await listToArrange({ kind: "all" }))!.find((r) => r.jobId === job.id)!.step.owner, "office");
    await logTenantContact({ session: admin(), jobId: job.id, outcome: "left_message" });
    assert.equal(await step(job.id), "waiting_on_tenant");
  });

  test("a failed email is shown, never called sent, and retries send it once", async () => {
    const job = await asked();
    await acceptTenantRequest({ session: admin(), jobId: job.id });
    mailDown = true;
    await drainOutbox();
    assert.equal(sent.length, 0);
    assert.equal((await q(`select 1 from outbound_email where kind = 'tenant-scheduling-invitation' and state = 'sent'`)).length, 0);
    await q(`update outbound_email set state = 'failed' where kind = 'tenant-scheduling-invitation'`);
    assert.equal(await step(job.id), "invitation_failed");
    await q(`update outbound_email set state = 'pending', attempts = 0, updated_at = now() - interval '1 day' where kind = 'tenant-scheduling-invitation'`);
    mailDown = false;
    await atOnce(drainOutbox, drainOutbox);
    await drainOutbox();
    assert.equal(toTenant().length, 1);
  });

  test("the office can tell every stage apart, from request to appointment", async () => {
    const job = await asked();
    assert.equal(await step(job.id), "check_request");
    await acceptTenantRequest({ session: admin(), jobId: job.id });
    assert.equal(await step(job.id), "invitation_waiting");
    await q(`update outbound_email set state = 'failed' where kind = 'tenant-scheduling-invitation'`);
    assert.equal(await step(job.id), "invitation_failed");
    await logTenantContact({ session: admin(), jobId: job.id, outcome: "no_answer" });
    assert.equal(await step(job.id), "invitation_failed", "nobody has been reached yet");
    await logTenantContact({ session: admin(), jobId: job.id, outcome: "sent_message" });
    const contacted = (await arrangeStepFor({ kind: "all" }, job.id))!;
    assert.equal(contacted.step.code, "waiting_on_tenant");
    assert.match(contacted.step.next, /email could not be delivered/);
    assert.deepEqual(await listTenantBooked({ kind: "all" }), []);

    const at = slot(10);
    await choose(job.id, at);
    assert.equal(await step(job.id), null);
    const booked = (await listTenantBooked({ kind: "all" }))!;
    assert.deepEqual(booked.map((r) => [r.jobId, r.start.toISOString(), r.diary]), [[job.id, at, "synced"]]);
    assert.ok(!/@|07700|pence|price/i.test(JSON.stringify(booked)));
    assert.deepEqual(await listTenantBooked({ kind: "all" }, new Date(new Date(at).getTime() + 1)), [], "a visit that has been is not still to come");
    assert.equal((await listTenantBooked({ kind: "organisation", organisationId: fx.organisationId } as never))!.length, 0, "a private landlord's request is not an agency's");
  });

  test("while the website keeps its own diary nobody is invited, given a link or booked, and it all carries on afterwards", async () => {
    const waiting = await invited({ houseOrName: "11" });
    const at = slot(10);
    const holdToken = await held(at);
    sent = [];
    process.env.BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID = "website@calendar.example.invalid";
    await q(`insert into outbound_email (job_id, kind, recipient, idempotency_key) select job_id, kind, recipient, 'held-one' from outbound_email where job_id = $1 and kind = 'tenant-scheduling-invitation' limit 1`, [waiting.id]);
    await drainOutbox(); await drainOutbox();
    assert.equal(sent.length, 0);
    assert.deepEqual(await q(`select state, attempts from outbound_email where idempotency_key = 'held-one'`), [{ state: "pending", attempts: 0 }]);
    assert.equal((await prepareTenantMessage({ session: admin(), jobId: waiting.id })).ok, false);
    assert.equal((await confirmTenantAppointment({ jobId: waiting.id, slotStart: at, holdToken })).status, "unavailable");
    assert.equal(diary.size, 0);

    process.env.BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID = process.env.GOOGLE_CALENDAR_ID;
    await drainOutbox();
    assert.equal(toTenant().length, 1);
    assert.equal((await confirmTenantAppointment({ jobId: waiting.id, slotStart: at, holdToken })).status, "confirmed");
  });

  test("a time chosen while Google is down is not called confirmed", async () => {
    const job = await invited();
    calendarDown = true;
    await choose(job.id, slot(10));
    assert.notEqual((await listTenantBooked({ kind: "all" }))![0].diary, "synced");
  });

  test("the message to send by hand says who asked, that nothing is booked, and holds no price or address beyond the street", async () => {
    const job = await invited();
    const message = await prepareTenantMessage({ session: admin(), jobId: job.id });
    assert.ok(message.ok);
    assert.match(message.text, /Your landlord, Lena Landlord, has asked us to visit 7 Private Road/);
    assert.match(message.text, /No appointment is booked yet/);
    assert.match(message.text, new RegExp(job.reference));
    assert.ok(!/£|price|pay|confirmed|WV1/i.test(message.text), message.text);
    const email = toTenant()[0].email;
    for (const body of [email.html, email.text]) assert.match(body, /No appointment is booked yet/);
    assert.ok(!/confirmed/i.test(email.text + email.subject));
  });

  test("wrong details are corrected here, once, and the job moves on", async () => {
    const job = await invited({ tenantEmail: "" });
    await logTenantContact({ session: admin(), jobId: job.id, outcome: "wrong_details" });
    assert.equal(await step(job.id), "ask_agency_details");
    const { request } = (await arrangeStepFor({ kind: "all" }, job.id))!;
    const change = { session: admin(), jobId: job.id, name: "Tom Tenant", email: "", phone: "07700 900444", seenAt: request!.tenant!.seenAt };
    assert.deepEqual(await correctRequestTenant(change), { ok: true, changed: true });
    assert.equal((await correctRequestTenant({ ...change, phone: "07700 900555" })).ok, false, "a stale page cannot overwrite it");
    assert.equal(await step(job.id), "phone_tenant");
    assert.ok(!JSON.stringify(await q(`select detail from activity where job_id = $1`, [job.id])).includes("900444"));
  });

  test("an agency's tenant cannot be changed from here", async () => {
    await q(`update job set lifecycle_status = 'awaiting_tenant' where id = $1`, [fx.jobId]);
    assert.equal((await correctRequestTenant({ session: admin(), jobId: fx.jobId, name: "x y", email: "", phone: "07700900999", seenAt: new Date().toISOString() })).ok, false);
  });
});
