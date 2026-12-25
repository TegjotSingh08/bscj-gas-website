process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";
process.env.BSCJ_DOCUMENT_STORE = "local";
process.env.BSCJ_DOCUMENT_DIR ??= "/tmp";
process.env.TZ = "UTC";

import { AsyncLocalStorage } from "node:async_hooks";
import { test, describe, before, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

/**
 * Jobs whose appointment is in the website's calendar, on a real database.
 *
 * The office's own calendar is an in-memory diary that counts every write. The
 * defect these guard against: asking that diary to delete an entry it never
 * held, hearing "not there", and reporting the customer's real entry as dealt
 * with. So for such a job the count must stay at zero, and so must the number
 * of messages, whichever door is tried.
 */

type Entry = { id: string; status: string; description: string; start: Date | null; end: Date | null; createdAt: Date | null };
/** The website's calendar. This office only ever reads it. */
let website: Entry[] = [];
let websiteDown = false;
let busyDown = false;
/** This office's own calendar. */
const diary = new Map<string, { id: string; start: Date; end: Date }>();
let writes: string[] = [];

mock.module("@/lib/google/calendar", {
  namedExports: {
    CalendarNotConfiguredError: class extends Error {},
    CalendarApiError: class extends Error {},
    DuplicateBookingError: class extends Error {},
    isCalendarConfigured: () => true,
    fetchBusyPeriods: async (_min: Date, _max: Date, calendar?: string) => {
      if (busyDown) throw new Error("down");
      return calendar === "website@calendar.example.invalid"
        ? website.flatMap((e) => (e.status !== "cancelled" && e.start && e.end ? [{ start: e.start, end: e.end }] : []))
        : [...diary.values()].map((e) => ({ start: e.start, end: e.end }));
    },
    fetchBookingEvents: async () => [...diary.values()].map((e) => ({ id: e.id, start: e.start })),
    fetchEvent: async (id: string) => (diary.has(id) ? { ...diary.get(id)!, status: "confirmed", isBooking: true } : null),
    eventMatchesAppointment: () => true,
    createEvent: async (e: { eventId: string; start: Date; end: Date }) => {
      writes.push(`create ${e.eventId}`);
      diary.set(e.eventId, { id: e.eventId, start: e.start, end: e.end });
      return { id: e.eventId };
    },
    replaceEvent: async (e: { eventId: string }) => (writes.push(`replace ${e.eventId}`), "absent"),
    deleteEvent: async (id: string) => (writes.push(`delete ${id}`), diary.delete(id) ? "deleted" : "absent"),
    fetchWebsiteBookingEvents: async () => {
      if (websiteDown) throw new Error("down");
      return website;
    },
    fetchWebsiteBookingEvent: async (id: string) => {
      if (websiteDown) throw new Error("down");
      return website.find((e) => e.id === id) ?? null;
    },
  },
});
let signedIn: unknown;
mock.module("@/lib/auth/session", { namedExports: { requireAdmin: async () => signedIn } });
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });

const { setDbForTesting } = await import("../../src/lib/db/client");
const { addWebsiteBooking } = await import("../../src/lib/ops/website-booking-add");
const { readOneWebsiteBooking, readWebsiteBookings } = await import("../../src/lib/ops/website-bookings");
const { checkWebsiteEntry, applyWebsiteEntry } = await import("../../src/lib/ops/website-booking-check");
const { markWebsiteBookingAsTest, restoreWebsiteBooking } = await import("../../src/lib/ops/website-booking-marks");
const { runReconciliation } = await import("../../src/lib/ops/reconcile");
const { calendarKey } = await import("../../src/lib/google/calendar-identity");
const { bookingReference } = await import("../../src/lib/booking/reference");
const { zonedTimeToUtc } = await import("../../src/lib/booking/time");
const office = await import("../../src/lib/scheduling/office");
const confirm = await import("../../src/lib/scheduling/confirm");
const { loadAppointmentSource } = await import("../../src/lib/scheduling/appointment-source");
const { accessByReference, accessByToken, loadTenantJob } = await import("../../src/lib/scheduling/access");
const { hashToken } = await import("../../src/lib/scheduling/token");
const { resendInvitationAction } = await import("../../src/app/admin/jobs/actions");
const { assignEngineer, startWork, completeWork } = await import("../../src/lib/jobs/work-actions");

const OURS = "office@calendar.example.invalid";
const THEIRS = "website@calendar.example.invalid";
const NOW = new Date("2026-12-25T09:00:00Z");

let conn: Connection;
let fx: Fixture;
let clients = 0;
const realFetch = globalThis.fetch;
const backend = new AsyncLocalStorage<Connection>();
const db = new Proxy({} as Record<string, unknown>, {
  get(_t, property) {
    const target = (backend.getStore() ?? conn).db as unknown as Record<string, unknown>;
    const value = target[property as string];
    return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
  },
});

before(async () => {
  await start();
  conn = await connect();
  globalThis.fetch = (async () => {
    throw new Error("no network in this test");
  }) as typeof fetch;
});
after(async () => {
  globalThis.fetch = realFetch;
  setDbForTesting(null);
  await stop();
});
beforeEach(async () => {
  await reset(conn);
  fx = await seed(conn);
  setDbForTesting(db as never);
  process.env.GOOGLE_CALENDAR_ID = OURS;
  process.env.BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID = THEIRS;
  website = [];
  websiteDown = false;
  busyDown = false;
  diary.clear();
  writes = [];
  signedIn = session();
});

const q = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => conn.client.query(sql, params).then((r) => r.rows as T[]);
const session = (role = "admin", id = fx.adminUserId, scope: unknown = { kind: "all" }) => ({ user: { id, name: "Fixture", email: `${role}@fixture.example.invalid`, role }, scope }) as never;
const outsiders = () => [
  session("engineer", fx.engineerUserId, { kind: "assigned", userId: fx.engineerUserId }),
  session("agent_owner", fx.agentUserId, { kind: "organisation", organisationId: fx.organisationId }),
  session("agent_member", fx.otherAgentUserId, { kind: "organisation", organisationId: fx.otherOrganisationId }),
];

const entry = (id: string, changed: Record<string, string> = {}, rest: Partial<Entry> = {}): Entry => ({
  id,
  status: "confirmed",
  start: new Date("2026-12-29T11:00:00Z"),
  end: new Date("2026-12-29T11:45:00Z"),
  createdAt: new Date("2026-12-23T12:00:00Z"),
  description: Object.entries({
    Service: "Gas Safety Certificate (CP12)", Customer: "Synthetic Landlord", Phone: "+447700900555", Email: "synthetic@fixture.example.invalid", "Customer type": "Landlord",
    Property: "7 Private Road, Wolverhampton, WV1 1AB", Tenant: "Synthetic Tenant — 07700 900556", "Access notes": "Ring the top bell", Appliances: "1", Price: "£45 total (£45 base)",
    "Terms accepted": "v2026-08-31", "Booking source": "website", ...changed,
  }).map(([k, v]) => `${k}: ${v}`).join("\n"),
  ...rest,
});
const LATER = { start: new Date("2026-12-30T14:00:00Z"), end: new Date("2026-12-30T14:45:00Z") };
const ANSWERS = { houseOrName: "7", street: "Private Road", town: "Wolverhampton", postcode: "WV1 1AB", visit: "not_yet", finishedAt: "", engineerId: "", stillToHappen: "" };

async function add(shown = entry("bscjsite")) {
  if (!website.some((e) => e.id === shown.id)) website.push(shown);
  const reference = bookingReference(shown.id);
  const page = await readOneWebsiteBooking(reference, NOW);
  assert.ok(page.status === "ok");
  return addWebsiteBooking({ session: session(), reference, version: page.version, answers: ANSWERS, confirmed: true, now: NOW });
}
const added = async (shown?: Entry) => {
  const r = await add(shown);
  assert.ok(r.status === "added", JSON.stringify(r));
  return r.jobId;
};
const jobRow = async (id: string) => (await q(`select * from job where id = $1`, [id]))[0]!;
const source = async (id: string) => (await q(`select * from website_booking_source where job_id = $1`, [id]))[0]!;
const messages = async () => (await q<{ n: number }>(`select count(*)::int as n from outbound_email`))[0]!.n;
/** Everything that must not move: the job, its source, its history, messages, and the diary. */
const everything = async (id: string) => JSON.stringify([await jobRow(id), await source(id), await q(`select kind from activity where job_id = $1 order by created_at, kind`, [id]), await messages(), writes]);

const check = async (jobId: string) => {
  const r = await checkWebsiteEntry({ session: session(), jobId, now: NOW });
  assert.ok(r.status === "checked", JSON.stringify(r));
  return r;
};
const apply = (jobId: string, shown: Awaited<ReturnType<typeof check>>, over: Partial<Parameters<typeof applyWebsiteEntry>[0]> = {}) =>
  applyWebsiteEntry({ session: session(), jobId, act: shown.comparison.act ?? "time", version: shown.comparison.version ?? "", seen: shown.seen, now: NOW, ...over });
const change = (id: string, changed: Record<string, string>, rest: Partial<Entry> = {}) => {
  website = website.map((e) => (e.id === id ? entry(id, changed, rest) : e));
};

/** A bookable weekday a week or so out. */
function slot(hour: number): string {
  const base = new Date(Date.now() + 9 * 86_400_000);
  while (base.getUTCDay() === 6) base.setTime(base.getTime() + 86_400_000);
  return zonedTimeToUtc({ year: base.getUTCFullYear(), month: base.getUTCMonth() + 1, day: base.getUTCDate(), hour, minute: 0 }, "Europe/London").toISOString();
}
let tokens = 0;
const holdToken = () => (++tokens).toString(16).padStart(64, "0");

describe("where the appointment is", () => {
  test("adding a booking keeps the entry, a fingerprint of its calendar, and who added it", async () => {
    const id = await added();
    const s = await source(id);
    assert.deepEqual([s.calendar_event_id, s.calendar_key, s.added_by, s.entry_cancelled], ["bscjsite", calendarKey(THEIRS), fx.adminUserId, false]);
    assert.deepEqual([(s.entry_start as Date).toISOString(), (s.entry_end as Date).toISOString(), (s.checked_at as Date).toISOString()], ["2026-12-29T11:00:00.000Z", "2026-12-29T11:45:00.000Z", NOW.toISOString()]);
    assert.doesNotMatch(JSON.stringify(s), /calendar\.example/, "the calendar's address is not stored");
    assert.equal(await loadAppointmentSource(id), "external");
  });

  test("own only with evidence: no source row, or the same calendar. A calendar that was not kept is unknown", async () => {
    assert.equal(await loadAppointmentSource(fx.jobId), "own");
    const id = await added();
    await q(`update website_booking_source set calendar_key = null`);
    assert.equal(await loadAppointmentSource(id), "external_unknown");
    await q(`update website_booking_source set calendar_key = $1`, [calendarKey(OURS)]);
    assert.equal(await loadAppointmentSource(id), "own");
    delete process.env.GOOGLE_CALENDAR_ID;
    assert.equal(await loadAppointmentSource(id), "external");
  });
});

describe("every way of changing it is refused before anything is written", () => {
  for (const kind of ["external", "external_unknown"] as const) {
    test(`${kind}: the office, the tenant, the calendar functions and the sweep`, async () => {
      const id = await added();
      if (kind === "external_unknown") await q(`update website_booking_source set calendar_key = null`);
      const raw = "a".repeat(43);
      await q(`insert into scheduling_token (job_id, token_hash, expires_at) values ($1, $2, now() + interval '5 days')`, [id, hashToken(raw)]);
      await q(`update tenancy set email = 'tenant@fixture.example.invalid' where id = (select tenancy_id from job where id = $1)`, [id]);
      const before = await everything(id);
      const why = /Speak to the customer, change the entry in the website calendar/;

      const expectedStart = "2026-12-29T11:00:00.000Z";
      const moved = await office.officeSchedule({ session: session(), jobId: id, slotStart: slot(10), holdToken: holdToken() });
      assert.ok(moved.status === "refused" && why.test(moved.reason));
      for (const cancel of [office.cancelAppointment, office.cancelJob]) {
        const r = await cancel({ session: session(), jobId: id, reason: "Customer rang", expectedStart, tellThem: true, sendFreshLink: true });
        assert.ok(r.status === "refused" && why.test(r.reason), JSON.stringify(r));
      }
      for (const who of [undefined, { userId: fx.adminUserId }]) {
        assert.equal((await confirm.confirmTenantAppointment({ jobId: id, slotStart: slot(10), holdToken: holdToken(), office: who })).status, "not_schedulable");
      }
      assert.equal(await loadTenantJob(id), null);
      assert.equal(await accessByToken(raw), null);
      assert.deepEqual(await accessByReference(bookingReference("bscjsite"), "WV1 1AB", `client-${++clients}`), { status: "denied" });

      const form = new FormData();
      form.set("jobId", id);
      const invited = await resendInvitationAction({}, form);
      assert.match(invited.error ?? "", why);

      assert.equal(await confirm.syncJobToCalendar(id), "external");
      assert.deepEqual(await confirm.reconcileJobCalendar(id, { sweepHistory: true }), { sync: "external", cleanup: "external", orphansRemoved: 0 });
      assert.equal(await everything(id), before);
    });
  }

  test("a job the old behaviour already damaged: the sweep neither writes, deletes nor calls it cleaned", async () => {
    const id = await added();
    await q(`update job set calendar_event_id = null, calendar_previous_event_id = 'bscjsite', calendar_sync_state = 'pending' where id = $1`, [id]);
    await q(`insert into activity (job_id, kind, actor, detail) values ($1, 'appointment.rescheduled', 'system', '{"previousStart":"2026-12-27T11:00:00.000Z"}')`, [id]);
    assert.equal(await confirm.cleanupSupersededEvent(id), "external");
    assert.deepEqual(await confirm.orphanedEventIdsForJob(id), []);
    const report = await runReconciliation();
    assert.deepEqual([report.calendarSync.synced, report.calendarSync.skipped, report.calendarCleanup.cleaned, report.calendarCleanup.pending, report.calendarCleanup.orphansRemoved], [0, 1, 0, 1, 0]);
    assert.deepEqual(writes, []);
    assert.equal((await jobRow(id)).calendar_previous_event_id, "bscjsite", "still on the record for a person");
  });

  test("the visit itself still runs: engineer, start and finish", async () => {
    const id = await added();
    assert.equal((await assignEngineer({ session: session(), jobId: id, engineerId: fx.engineerUserId })).ok, true);
    const engineer = session("engineer", fx.engineerUserId, { kind: "assigned", userId: fx.engineerUserId });
    assert.equal((await startWork({ session: engineer, jobId: id })).ok, true);
    assert.equal((await completeWork({ session: engineer, jobId: id, notes: "Attended." })).ok, true);
    assert.equal((await jobRow(id)).lifecycle_status, "completed");
    assert.deepEqual(writes, []);
  });

  test("a job booked here is booked, moved and cancelled exactly as before", async () => {
    await q(`update job set lifecycle_status = 'awaiting_tenant', assigned_engineer_id = null, appointment_start = null, appointment_end = null, calendar_event_id = null where id = $1`, [fx.jobId]);
    const [from, to] = [slot(10), slot(14)];
    assert.equal((await office.officeSchedule({ session: session(), jobId: fx.jobId, slotStart: from, holdToken: holdToken() })).status, "confirmed");
    const first = (await jobRow(fx.jobId)).calendar_event_id as string;
    assert.equal((await office.officeSchedule({ session: session(), jobId: fx.jobId, slotStart: to, holdToken: holdToken() })).status, "confirmed");
    const second = (await jobRow(fx.jobId)).calendar_event_id as string;
    assert.deepEqual(writes, [`create ${first}`, `create ${second}`, `delete ${first}`]);
    const r = await office.cancelAppointment({ session: session(), jobId: fx.jobId, reason: "Tenant rang", expectedStart: to });
    assert.ok(r.status === "ok" && r.calendar === "cleaned");
    assert.equal(diary.size, 0);
  });

  test("a website booking in this office's own calendar is still ours to move", async () => {
    delete process.env.BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID;
    const id = await added();
    diary.set("bscjsite", { id: "bscjsite", start: website[0]!.start!, end: website[0]!.end! });
    assert.equal((await office.officeSchedule({ session: session(), jobId: id, slotStart: slot(10), holdToken: holdToken() })).status, "confirmed");
    assert.ok(writes.includes("delete bscjsite"));
    assert.equal((await checkWebsiteEntry({ session: session(), jobId: id })).status, "refused");
  });
});

describe("check the website calendar", () => {
  test("looking writes nothing, whatever it finds", async () => {
    const id = await added();
    const before = await everything(id);
    const now = async () => (await check(id)).comparison;

    assert.deepEqual([(await now()).entry, (await now()).act], ["live", null]);
    change("bscjsite", {}, LATER);
    let c = await now();
    assert.equal(c.act, "time");
    assert.deepEqual(c.time!.there, LATER);
    assert.equal(c.otherDetails, false, "only the time was edited");
    change("bscjsite", { Customer: "Somebody Else" }, LATER);
    assert.equal((await now()).otherDetails, true);
    change("bscjsite", { Phone: "+447700900999" });
    c = await now();
    assert.deepEqual([c.time, c.otherDetails, c.act], [null, true, "agree"]);
    change("bscjsite", { Service: "Annual Boiler Service", Price: "£60 total (£60 base)" });
    c = await now();
    assert.deepEqual([c.needsPerson.length, c.act], [2, null], "a service or price is never applied");
    change("bscjsite", {}, { status: "cancelled" });
    assert.equal((await now()).act, "cancel");
    website = [];
    c = await now();
    assert.deepEqual([c.entry, c.act, c.version], ["gone", null, null], "gone offers nothing");
    assert.equal(await everything(id), before);
  });

  test("a calendar that cannot be read is not “no change”, and applies nothing", async () => {
    const id = await added();
    change("bscjsite", {}, LATER);
    const shown = await check(id);
    const before = await everything(id);
    websiteDown = true;
    for (const r of [await checkWebsiteEntry({ session: session(), jobId: id }), await apply(id, shown)]) assert.ok(r.status === "could_not_check" && /could not be read/.test(r.reason));
    websiteDown = false;
    process.env.BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID = "another@calendar.example.invalid";
    assert.equal((await checkWebsiteEntry({ session: session(), jobId: id })).status, "could_not_check", "another calendar cannot say the entry is gone");
    assert.equal(await everything(id), before);
  });

  test("applying a new time changes the job, its source, its history and the audit, and nothing else", async () => {
    const id = await added();
    await assignEngineer({ session: session(), jobId: id, engineerId: fx.engineerUserId });
    change("bscjsite", {}, LATER);
    const queued = await messages();
    const r = await apply(id, await check(id));
    assert.deepEqual(r, { status: "applied", act: "time", engineer: { engineerId: fx.engineerUserId, name: (await q<{ name: string }>(`select name from app_user where id = $1`, [fx.engineerUserId]))[0]!.name, stays: true, reasons: [] } });
    const [job, s] = [await jobRow(id), await source(id)];
    assert.deepEqual([(job.appointment_start as Date).toISOString(), (job.appointment_end as Date).toISOString()], [LATER.start.toISOString(), LATER.end.toISOString()]);
    assert.deepEqual([job.calendar_event_id, job.calendar_previous_event_id, job.calendar_sync_state, job.lifecycle_status, job.assigned_engineer_id], ["bscjsite", null, "synced", "engineer_assigned", fx.engineerUserId]);
    assert.equal((s.entry_start as Date).toISOString(), LATER.start.toISOString());
    assert.deepEqual(await q(`select actor, detail->>'previousStart' as was from activity where job_id = $1 and kind = 'appointment.matched_to_website'`, [id]), [{ actor: `user:${fx.adminUserId}`, was: "2026-12-29T11:00:00.000Z" }]);
    assert.equal((await q(`select 1 from audit_event where subject_id = $1 and kind = 'job.matched_to_website_time'`, [id])).length, 1);
    assert.equal(await messages(), queued);
    assert.deepEqual(writes, []);
    assert.equal((await check(id)).comparison.act, null, "now they agree");
  });

  describe("the engineer already on it", () => {
    const onIt = async () => {
      const id = await added();
      await assignEngineer({ session: session(), jobId: id, engineerId: fx.engineerUserId });
      return id;
    };
    /** Another visit of the same engineer's, in this office's own books. */
    const alsoOn = (start: Date, minutes = 45) =>
      q(`update job set lifecycle_status = 'engineer_assigned', assigned_engineer_id = $2, appointment_start = $3, appointment_end = $4, calendar_sync_state = 'synced' where id = $1`, [fx.jobId, fx.engineerUserId, start, new Date(start.getTime() + minutes * 60_000)]);

    test("comes off, visibly and on the record, for every reason they could not be kept", async () => {
      const cases: [string, RegExp, () => Promise<unknown> | void, Partial<Entry>?][] = [
        ["another visit at that time", /They are on job/, () => alsoOn(LATER.start)],
        ["another visit inside the usual gap", /too close to it/, () => alsoOn(new Date(LATER.end.getTime() + 10 * 60_000))],
        ["something in this office's calendar", /Something else is in the calendar/, () => void diary.set("x", { id: "x", start: LATER.start, end: LATER.end })],
        ["something else in the website's calendar", /Something else is in the calendar/, () => void website.push(entry("other", {}, { start: LATER.start, end: new Date(LATER.end.getTime() + 60_000) }))],
        ["outside working hours", /not a time this office books/, () => {}, { start: new Date("2026-12-30T07:00:00Z"), end: new Date("2026-12-30T07:45:00Z") }],
        ["their access stopped", /access has been stopped/, () => q(`update app_user set is_active = false where id = $1`, [fx.engineerUserId])],
        ["a calendar that cannot be read", /could not be checked/, () => void (busyDown = true)],
      ];
      for (const [name, why, arrange, when = LATER] of cases) {
        await reset(conn);
        fx = await seed(conn);
        [website, busyDown] = [[], false];
        diary.clear();
        const id = await onIt();
        change("bscjsite", {}, when);
        await arrange();
        const shown = await check(id);
        assert.ok(shown.engineer && !shown.engineer.stays, name);
        assert.match(shown.engineer.reasons.join(" "), why, name);
        assert.equal((await jobRow(id)).assigned_engineer_id, fx.engineerUserId, "looking changes nothing");
        const queued = await messages();
        const r = await apply(id, shown);
        assert.ok(r.status === "applied", name);
        const job = await jobRow(id);
        assert.deepEqual([job.lifecycle_status, job.assigned_engineer_id, (job.appointment_start as Date).toISOString()], ["scheduled", null, when.start!.toISOString()], name);
        const [kept] = await q<{ detail: Record<string, unknown> }>(`select detail from activity where job_id = $1 and kind = 'appointment.matched_to_website'`, [id]);
        assert.equal(kept!.detail.previousEngineerId, fx.engineerUserId, name);
        assert.match((kept!.detail.engineerReasons as string[]).join(" "), why, name);
        assert.equal((await q(`select 1 from activity where job_id = $1 and kind = 'job.engineer_assigned'`, [id])).length, 1, "the first allocation is still in the history");
        assert.equal(await messages(), queued, "nobody is written to");
        assert.deepEqual(writes, [], "no calendar is written");
        assert.ok(!(await startWork({ session: session("engineer", fx.engineerUserId, { kind: "assigned", userId: fx.engineerUserId }), jobId: id })).ok, "it cannot be started by somebody who is no longer on it");
      }
    });

    test("a visit that is cancelled, finished, somebody else's or clear of the gap is no reason", async () => {
      const id = await onIt();
      change("bscjsite", {}, LATER);
      await alsoOn(LATER.start);
      for (const sql of [`lifecycle_status = 'cancelled'`, `lifecycle_status = 'completed'`, `lifecycle_status = 'scheduled', assigned_engineer_id = null`, `lifecycle_status = 'engineer_assigned', assigned_engineer_id = '${fx.engineerUserId}', appointment_start = '2026-12-30T15:00:00Z', appointment_end = '2026-12-30T15:45:00Z'`]) {
        await q(`update job set ${sql} where id = $1`, [fx.jobId]);
        assert.deepEqual((await check(id)).engineer, { ...(await check(id)).engineer!, stays: true, reasons: [] }, sql);
      }
    });

    test("only a longer visit counts too, and a job with nobody on it has nobody to check", async () => {
      const id = await onIt();
      change("bscjsite", {}, { end: new Date("2026-12-29T13:00:00Z") });
      await alsoOn(new Date("2026-12-29T12:30:00Z"));
      assert.match((await check(id)).engineer!.reasons.join(" "), /They are on job/);
      await q(`update job set assigned_engineer_id = null, lifecycle_status = 'scheduled' where id = $1`, [id]);
      const shown = await check(id);
      assert.equal(shown.engineer, null);
      assert.ok((await apply(id, shown)).status === "applied");
    });

    test("a clash that appears after it was shown stops it; checked again, they come off", async () => {
      const id = await onIt();
      change("bscjsite", {}, LATER);
      const shown = await check(id);
      assert.ok(shown.engineer?.stays);
      await alsoOn(LATER.start);
      const r = await apply(id, shown);
      assert.ok(r.status === "refused" && /changed while you were looking/.test(r.reason));
      assert.equal((await jobRow(id)).assigned_engineer_id, fx.engineerUserId);
      assert.ok((await apply(id, await check(id))).status === "applied");
      assert.equal((await jobRow(id)).assigned_engineer_id, null);
    });

    test("two visits moved onto one time at the same moment cannot both keep the same engineer", async () => {
      const second = await connect();
      const a = await onIt();
      const b = await added(entry("bscjsitetwo", {}, { start: new Date("2026-12-29T15:00:00Z"), end: new Date("2026-12-29T15:45:00Z") }));
      await assignEngineer({ session: session(), jobId: b, engineerId: fx.engineerUserId });
      // Each is looked at while the other's entry is out of the way, so both are told the engineer can stay.
      change("bscjsite", {}, LATER);
      const shownA = await check(a);
      website = website.map((e) => (e.id === "bscjsitetwo" ? { ...e, ...LATER } : { ...e, start: new Date("2026-12-29T11:00:00Z"), end: new Date("2026-12-29T11:45:00Z") }));
      const shownB = await check(b);
      assert.ok(shownA.engineer?.stays && shownB.engineer?.stays);
      const alone = (keep: string) => async (id: string) => (id === keep ? { ...entry(id), ...LATER } : null);
      const busyBefore = website;
      website = [];
      const results = await Promise.all([apply(a, shownA, { readEntry: alone("bscjsite") }), backend.run(second, () => apply(b, shownB, { readEntry: alone("bscjsitetwo") }))]);
      website = busyBefore;
      const kept = await q(`select id from job where assigned_engineer_id = $1 and appointment_start = $2`, [fx.engineerUserId, LATER.start]);
      assert.equal(kept.length, 1, JSON.stringify(results));
      assert.equal(results.filter((r) => r.status === "applied").length, 1);
    });
  });

  test("refused when the entry or the job moved after it was shown, or when the form asks for something else", async () => {
    const id = await added();
    change("bscjsite", {}, LATER);
    const shown = await check(id);
    const before = await everything(id);
    for (const over of [{ act: "cancel" }, { act: "agree" }, { version: "x" }, { seen: "x" }]) assert.equal((await apply(id, shown, over)).status, "refused", JSON.stringify(over));
    change("bscjsite", {}, { start: new Date("2026-12-31T09:00:00Z"), end: new Date("2026-12-31T09:45:00Z") });
    const stale = await apply(id, shown);
    assert.ok(stale.status === "refused" && /entry has changed since/.test(stale.reason));
    change("bscjsite", {}, LATER);
    assert.equal(await everything(id), before);

    await assignEngineer({ session: session(), jobId: id, engineerId: fx.engineerUserId });
    const jobMoved = await apply(id, shown);
    assert.ok(jobMoved.status === "refused" && /job changed/.test(jobMoved.reason));
    // The job moves in the moment between being read and being written.
    const fresh = await check(id);
    const raced = await apply(id, fresh, {
      readEntry: async () => {
        await q(`update job set lifecycle_status = 'in_progress' where id = $1`, [id]);
        return website[0]!;
      },
    });
    assert.ok(raced.status === "refused" && /job changed/.test(raced.reason), JSON.stringify(raced));
    assert.equal(((await jobRow(id)).appointment_start as Date).toISOString(), "2026-12-29T11:00:00.000Z");
    assert.equal(((await source(id)).entry_start as Date).toISOString(), "2026-12-29T11:00:00.000Z", "nothing half written");
    assert.deepEqual(writes, []);
  });

  test("confirmed twice, once after the other and both at once, it is applied once", async () => {
    const id = await added();
    change("bscjsite", {}, LATER);
    const shown = await check(id);
    const extra = [await connect(), await connect()];
    try {
      const results = await Promise.all(extra.map((c) => backend.run(c, () => apply(id, shown))));
      assert.deepEqual(results.map((r) => r.status).sort(), ["applied", "refused"], JSON.stringify(results));
    } finally {
      for (const c of extra) await c.close();
    }
    assert.equal((await apply(id, shown)).status, "refused");
    assert.equal((await q(`select 1 from activity where job_id = $1 and kind = 'appointment.matched_to_website'`, [id])).length, 1);
    assert.equal((await q(`select 1 from audit_event where subject_id = $1 and kind = 'job.matched_to_website_time'`, [id])).length, 1);
  });

  test("a cancelled entry cancels the job here, once, with no message, refund or calendar write", async () => {
    const id = await added();
    change("bscjsite", {}, { status: "cancelled" });
    const queued = await messages();
    assert.deepEqual(await apply(id, await check(id)), { status: "applied", act: "cancel", engineer: null });
    const job = await jobRow(id);
    assert.deepEqual([job.lifecycle_status, job.appointment_start, job.calendar_event_id, job.calendar_previous_event_id], ["cancelled", null, null, null]);
    assert.ok(job.cancelled_at);
    const s = await source(id);
    assert.deepEqual([s.entry_cancelled, s.calendar_event_id], [true, "bscjsite"], "where it came from is kept");
    assert.equal(await messages(), queued);
    assert.equal((await q(`select 1 from payment`)).length, 0);
    assert.deepEqual(writes, []);
    assert.equal((await checkWebsiteEntry({ session: session(), jobId: id })).status, "refused");
    const list = await readWebsiteBookings(NOW);
    assert.ok(list.status === "ok" && list.rows[0]!.decision === "recorded", "it does not come back as a booking to add");
  });

  test("a job already started, finished or invoiced is not changed by the calendar", async () => {
    const id = await added();
    for (const status of ["in_progress", "remedial_required", "completed"]) {
      await q(`update job set lifecycle_status = $2 where id = $1`, [id, status]);
      for (const rest of [{ status: "cancelled" }, LATER]) {
        change("bscjsite", {}, rest);
        const { comparison } = await check(id);
        assert.deepEqual([comparison.act, Boolean(comparison.blocked)], [null, true], status);
      }
    }
    await q(`update job set lifecycle_status = 'scheduled' where id = $1`, [id]);
    change("bscjsite", {}, { status: "cancelled" });
    const shown = await check(id);
    const [{ id: invoice }] = await q<{ id: string }>(
      `insert into invoice (billing_customer_id, number, status, primary_job_id, subtotal_pence, vat_pence, total_pence, issued_at, due_date, billing_snapshot)
       select billing_customer_id, 'FX-1', 'issued', id, 4500, 0, 4500, now(), current_date + 14, '{}' from job where id = $1 returning id`,
      [id],
    );
    await q(`insert into invoice_job (job_id, invoice_id) values ($1, $2)`, [id, invoice]);
    const r = await apply(id, shown);
    assert.ok(r.status === "refused" && /invoice/i.test(r.reason), JSON.stringify(r));
    assert.equal((await jobRow(id)).lifecycle_status, "scheduled");
  });

  test("an older job: with an entry id the check records its calendar, without one it explains", async () => {
    const id = await added();
    await q(`update website_booking_source set calendar_key = null, entry_version = null, entry_start = null, entry_end = null, checked_at = null`);
    assert.deepEqual(await apply(id, await check(id)), { status: "applied", act: "agree", engineer: null });
    assert.equal((await source(id)).calendar_key, calendarKey(THEIRS));
    assert.equal(await loadAppointmentSource(id), "external");
    await q(`update website_booking_source set calendar_key = null, calendar_event_id = null`);
    const r = await checkWebsiteEntry({ session: session(), jobId: id });
    assert.ok(r.status === "refused" && /was not recorded/.test(r.reason));
  });

  test("added by an earlier build with no source row at all: still not ours to move, cancel or delete", async () => {
    const id = await added();
    await q(`delete from website_booking_source`);
    assert.equal(await loadAppointmentSource(id), "external_unknown");
    assert.equal(await confirm.cleanupSupersededEvent(id), "external");
    assert.deepEqual(await confirm.orphanedEventIdsForJob(id), []);
    const r = await checkWebsiteEntry({ session: session(), jobId: id });
    assert.ok(r.status === "refused" && /was not recorded/.test(r.reason));
    assert.deepEqual(writes, []);
  });

  test("engineers and agency users can neither check nor apply", async () => {
    const id = await added();
    change("bscjsite", {}, LATER);
    const shown = await check(id);
    const before = await everything(id);
    for (const as of outsiders()) {
      await assert.rejects(checkWebsiteEntry({ session: as, jobId: id }));
      await assert.rejects(apply(id, shown, { session: as }));
    }
    assert.equal(await everything(id), before);
  });
});

describe("test marks", () => {
  const decision = async (id: string) => {
    const list = await readWebsiteBookings(NOW);
    assert.ok(list.status === "ok");
    return list.rows.find((r) => r.booking.eventId === id)!;
  };
  const markIt = (eventId: string, reason: unknown = "Made while trying the site", as = session()) => markWebsiteBookingAsTest({ session: as, eventId, reason, now: NOW });

  test("marked by its exact id, it cannot be added until restored, and both are audited", async () => {
    website = [entry("bscjtest"), entry("bscjtest2", {}, LATER)];
    assert.deepEqual(await markIt("bscjtest"), { status: "ok" });
    const marked = await decision("bscjtest");
    assert.deepEqual([marked.decision, marked.mark?.reason], ["marked_test", "Made while trying the site"]);
    assert.equal((await decision("bscjtest2")).decision, "needs_review", "one that looks the same is not marked");

    const r = await add(website[0]);
    assert.ok(r.status === "refused" && /marked as a test/.test(r.reason));
    assert.equal((await q(`select 1 from job where calendar_event_id = 'bscjtest'`)).length, 0);
    assert.equal((await markIt("bscjtest")).status, "refused", "a second press changes nothing");

    assert.deepEqual(await restoreWebsiteBooking({ session: session(), eventId: "bscjtest" }), { status: "ok" });
    assert.equal((await restoreWebsiteBooking({ session: session(), eventId: "bscjtest" })).status, "refused");
    assert.equal((await decision("bscjtest")).decision, "needs_review");
    assert.deepEqual(await markIt("bscjtest", "Second thoughts"), { status: "ok" });
    await restoreWebsiteBooking({ session: session(), eventId: "bscjtest" });
    await added(website[0]);
    const kinds = await q<{ kind: string }>(`select kind from audit_event where kind like 'website_booking.%' order by created_at`);
    assert.deepEqual(kinds.map((k) => k.kind), ["website_booking.marked_test", "website_booking.restored", "website_booking.marked_test", "website_booking.restored"]);
    assert.deepEqual(writes, []);
  });

  test("refused for a recorded booking, one that is not there, no reason, an unreadable calendar, and the wrong role", async () => {
    await added();
    website.push(entry("bscjother", {}, LATER));
    for (const [id, reason] of [["bscjsite", "A test"], ["bscjnothing", "A test"], ["bscjother", " "], ["bscjother", undefined]] as const) {
      const r = await markWebsiteBookingAsTest({ session: session(), eventId: id, reason, now: NOW });
      assert.equal(r.status, "refused", id);
    }
    for (const as of outsiders()) {
      await assert.rejects(markIt("bscjother", "A test", as));
      await assert.rejects(restoreWebsiteBooking({ session: as, eventId: "bscjother" }));
    }
    websiteDown = true;
    assert.equal((await markIt("bscjother")).status, "refused");
    assert.equal((await q(`select 1 from website_booking_mark`)).length, 0);
  });

  test("marked and added at the same moment, only one of them happens", async () => {
    for (let i = 0; i < 6; i += 1) {
      const start = new Date(LATER.start.getTime() + i * 86_400_000);
      const shown = entry(`bscjrace${i}`, {}, { start, end: new Date(start.getTime() + 45 * 60_000) });
      website = [shown];
      const extra = [await connect(), await connect()];
      try {
        const [a, m] = await Promise.all([backend.run(extra[0]!, () => add(shown)), backend.run(extra[1]!, () => new Promise((go) => setTimeout(go, i * 8)).then(() => markIt(shown.id)))]);
        const jobs = (await q(`select 1 from job where calendar_event_id = $1`, [shown.id])).length;
        const marks = (await q(`select 1 from website_booking_mark where calendar_event_id = $1`, [shown.id])).length;
        assert.equal(jobs + marks, 1, JSON.stringify([a, m]));
        assert.deepEqual([a.status === "added", m.status === "ok"], [jobs === 1, marks === 1]);
      } finally {
        for (const c of extra) await c.close();
      }
    }
  });
});
