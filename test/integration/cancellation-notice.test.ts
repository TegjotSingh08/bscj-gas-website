import { test, describe, before, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";

import {
  connect,
  reset,
  start,
  stop,
  type Connection,
} from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

/**
 * Telling somebody the office has cancelled their appointment.
 *
 * Real services on a real database; the diary and the email transport are
 * stand-ins, and nothing leaves the machine. The stand-in transport keeps the
 * provider's idempotency rule, because "sent" for a message the provider
 * silently dropped is the failure these tests are here to catch.
 */

// ---------------------------------------------------------------------------
// The outside world
// ---------------------------------------------------------------------------

type DiaryEvent = { id: string; start: Date; end: Date };
const diary = new Map<string, DiaryEvent>();
let calendarDown = false;
let sent: { kind: string; to: string; key: string; subject: string; text: string }[] = [];
let mailDown = false;

class FakeCalendarError extends Error {}
class FakeDuplicate extends Error {}

mock.module("@/lib/google/calendar", {
  namedExports: {
    CalendarNotConfiguredError: class extends Error {},
    CalendarApiError: FakeCalendarError,
    DuplicateBookingError: FakeDuplicate,
    isCalendarConfigured: () => true,
    fetchBusyPeriods: async () => {
      if (calendarDown) throw new FakeCalendarError("down");
      return [...diary.values()].map((e) => ({ start: e.start, end: e.end }));
    },
    fetchBookingEvents: async () => {
      if (calendarDown) throw new FakeCalendarError("down");
      return [...diary.values()].map((e) => ({ id: e.id, start: e.start }));
    },
    createEvent: async (input: { eventId: string; start: Date; end: Date }) => {
      if (calendarDown) throw new FakeCalendarError("down");
      if (diary.has(input.eventId)) throw new FakeDuplicate("exists");
      diary.set(input.eventId, { id: input.eventId, start: input.start, end: input.end });
      return { id: input.eventId };
    },
    fetchEvent: async (id: string) => {
      if (calendarDown) throw new FakeCalendarError("down");
      const event = diary.get(id);
      return event
        ? { id, status: "confirmed", start: event.start, end: event.end, isBooking: true }
        : null;
    },
    eventMatchesAppointment: (
      existing: { status: string; start: Date | null; end: Date | null },
      want: { start: Date; end: Date },
    ) =>
      existing.status === "confirmed" &&
      existing.start?.getTime() === want.start.getTime() &&
      existing.end?.getTime() === want.end.getTime(),
    replaceEvent: async (input: { eventId: string; start: Date; end: Date }) => {
      if (calendarDown) throw new FakeCalendarError("down");
      const had = diary.has(input.eventId);
      diary.set(input.eventId, { id: input.eventId, start: input.start, end: input.end });
      return had ? "replaced" : "absent";
    },
    deleteEvent: async (id: string) => {
      if (calendarDown) throw new FakeCalendarError("down");
      return diary.delete(id) ? "deleted" : "absent";
    },
  },
});
mock.module("@/lib/email/send", {
  namedExports: {
    sendOutboxEmail: async (input: {
      kind: string; to: string; reference: string; idempotencySuffix: string;
      email: { subject: string; text: string };
    }) => {
      if (mailDown) return { status: "failed", reason: "rejected" };
      const key = `${input.kind}-${input.reference}-${input.idempotencySuffix}`;
      const before = sent.find((m) => m.key === key);
      if (before) {
        return before.text === input.email.text
          ? { status: "sent", id: "deduplicated" }
          : { status: "failed", reason: "idempotency_conflict" };
      }
      sent.push({ kind: input.kind, to: input.to, key, subject: input.email.subject, text: input.email.text });
      return { status: "sent", id: `msg-${sent.length}` };
    },
    internalNotificationRecipient: () => "bscj@fixture.example.invalid",
    MAX_ATTACHMENT_BYTES: 15 * 1024 * 1024,
  },
});
mock.module("@/lib/config/origin", {
  namedExports: {
    resolveAppOrigin: () => ({ ok: true, origin: "https://fixture.example.invalid" }),
  },
});

const { setDbForTesting } = await import("../../src/lib/db/client");
const office = await import("../../src/lib/scheduling/office");
const { drainOutbox, retryFailedNotification, fetchNotificationStates } = await import("../../src/lib/notifications/outbox");
const { reassignJobTenant } = await import("../../src/lib/portfolio/mutations");
const { getAgencyJob } = await import("../../src/lib/jobs/portal-queries");
const { zonedTimeToUtc } = await import("../../src/lib/booking/time");
const { NotPermittedError } = await import("../../src/lib/auth/roles");

let conn: Connection;
let fixture: Fixture;

before(async () => {
  await start();
  conn = await connect();
  setDbForTesting(conn.db as never);
});
after(async () => {
  setDbForTesting(null);
  await stop();
});
beforeEach(async () => {
  await reset(conn);
  fixture = await seed(conn);
  diary.clear();
  calendarDown = false;
  sent = [];
  mailDown = false;
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const adminSession = () =>
  ({
    user: { id: fixture.adminUserId, email: "admin@fixture.example.invalid", role: "admin" },
    scope: {},
  }) as never;
const sessionFor = (role: string, id: string) =>
  ({ user: { id, email: `${role}@fixture.example.invalid`, role }, scope: {} }) as never;

/** A bookable weekday, a week or so out, at the given London hour. */
function slot(hour: number, dayOffset = 8): string {
  const base = new Date(Date.now() + dayOffset * 86400000);
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(base.getTime() + i * 86400000);
    const weekday = d.getUTCDay();
    if (weekday === 6) continue; // BSCJ is closed on Saturdays
    return zonedTimeToUtc(
      { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour, minute: 0 },
      "Europe/London",
    ).toISOString();
  }
  throw new Error("no weekday found");
}

let tokenCounter = 0;
/** A well-formed hold token. KV is not configured in the harness, so a hold is not enforced, like production without Redis. */
const token = () => (++tokenCounter).toString(16).padStart(64, "0");

async function setJob(sql: string, params: unknown[] = []) {
  await conn.client.query(`update job set ${sql} where id = $${params.length + 1}`, [
    ...params,
    fixture.jobId,
  ]);
}

async function tenancy(over: { email?: string | null; endedOn?: string | null } = {}) {
  const { rows } = await conn.client.query<{ id: string }>(
    `insert into tenancy (property_id, name, email, phone, ended_on)
     values ($1, 'T One', $2, '+447000000001', $3) returning id`,
    [fixture.propertyId, "email" in over ? over.email : "tenant@fixture.example.invalid", over.endedOn ?? null],
  );
  await setJob(`tenancy_id = $1`, [rows[0].id]);
  return rows[0].id;
}

async function open(status = "tenant_outreach") {
  await setJob(`lifecycle_status = $1`, [status]);
}

async function row() {
  const { rows } = await conn.client.query(
    `select lifecycle_status, appointment_start, appointment_end, assigned_engineer_id,
            calendar_event_id, calendar_previous_event_id, calendar_sync_state,
            scheduling_method, cancelled_at
       from job where id = $1`,
    [fixture.jobId],
  );
  return rows[0] as {
    lifecycle_status: string;
    appointment_start: Date | null;
    appointment_end: Date | null;
    assigned_engineer_id: string | null;
    calendar_event_id: string | null;
    calendar_previous_event_id: string | null;
    calendar_sync_state: string;
    scheduling_method: string;
    cancelled_at: Date | null;
  };
}

async function outbox() {
  const { rows } = await conn.client.query<{ kind: string; state: string; recipient: string; last_error: string | null }>(
    `select kind, state, recipient, last_error from outbound_email where job_id = $1 order by created_at, id`,
    [fixture.jobId],
  );
  return rows;
}

/** The worker will not look at a row inside its two-minute lease. */
async function drain() {
  await conn.client.query(`update outbound_email set updated_at = now() - interval '10 minutes'`);
  return drainOutbox();
}

async function book(at: string) {
  return office.officeSchedule({
    session: adminSession(),
    jobId: fixture.jobId,
    slotStart: at,
    holdToken: token(),
  });
}

async function concurrently<T>(calls: (() => Promise<T>)[]): Promise<T[]> {
  const extra: Connection[] = [];
  try {
    const started = [];
    for (const call of calls) {
      const c = await connect();
      extra.push(c);
      setDbForTesting(c.db as never);
      started.push(call());
    }
    setDbForTesting(conn.db as never);
    return await Promise.all(started);
  } finally {
    setDbForTesting(conn.db as never);
    for (const c of extra) await c.close();
  }
}

// ---------------------------------------------------------------------------

const CANCELLED = "tenant-appointment-cancelled";
const notices = async () => (await outbox()).filter((m) => m.kind === CANCELLED);
const cancelMail = () => sent.filter((m) => m.kind === "appointment-cancelled");
const confirmMail = () => sent.filter((m) => m.kind === "tenant-appointment");
const london = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { timeZone: "Europe/London", dateStyle: "full", timeStyle: "short" });

const cancelAppt = (over: Partial<Parameters<typeof office.cancelAppointment>[0]> = {}) =>
  office.cancelAppointment({ session: adminSession(), jobId: fixture.jobId, reason: "INTERNAL engineer is ill", tellThem: true, ...over });
const cancelWhole = (over: Partial<Parameters<typeof office.cancelJob>[0]> = {}) =>
  office.cancelJob({ session: adminSession(), jobId: fixture.jobId, reason: "INTERNAL landlord sold up", tellThem: true, ...over });
const offered = async () => (await office.loadCancellationNotice(fixture.jobId))!.decision;

/** A tenant who has been told their time by an accepted confirmation. */
async function told(at = slot(12)) {
  const id = await tenancy();
  await open();
  assert.equal((await book(at)).status, "confirmed");
  await drain();
  assert.equal(confirmMail().length, 1);
  return id;
}

describe("the office chooses to tell the tenant", () => {
  test("cancelling the appointment sends one email naming the cancelled time, with nobody's reason in it", async () => {
    const at = slot(12);
    await told(at);
    assert.equal((await offered()).offer, true);
    const result = await cancelAppt();
    assert.equal(result.status === "ok" && result.notice?.status, "queued");

    await drain();
    await drain();
    const [mail, ...more] = cancelMail();
    assert.equal(more.length, 0);
    assert.equal(mail.to, "tenant@fixture.example.invalid");
    assert.ok(mail.subject.includes(london(at)) && mail.text.includes(london(at)));
    assert.match(mail.text, /14, Fixture Street/);
    assert.doesNotMatch(mail.text, /INTERNAL|engineer is ill|Ada|Northgate|£|booking link/);
    const listed = (await fetchNotificationStates(fixture.jobId)).find((n) => n.kind === CANCELLED);
    assert.equal(listed?.state, "sent");
  });

  test("cancelling the whole job sends it too, although everything else about a cancelled job is stood down", async () => {
    await told();
    assert.equal((await cancelWhole()).status, "ok");
    await drain();
    assert.equal(cancelMail().length, 1);
    assert.equal(sent.length, 2, "the confirmation, then the cancellation, and nothing else");
  });

  test("unticked, nothing is queued and the office is given the number", async () => {
    await told();
    const result = await cancelAppt({ tellThem: undefined });
    assert.deepEqual(result.status === "ok" && result.notice, { status: "not_asked", audience: "tenant", phone: "+447000000001" });
    await drain();
    assert.deepEqual([(await notices()).length, cancelMail().length], [0, 0]);
  });

  test("with a fresh link, the two agree: the cancellation says a link is coming, and it comes", async () => {
    await told();
    const result = await cancelAppt({ sendFreshLink: true });
    assert.equal(result.status === "ok" && result.invitationQueued, true);
    await drain();
    assert.match(cancelMail()[0].text, /sending you a booking link separately/);
    assert.equal(sent.filter((m) => m.kind === "tenant-invitation").length, 1);
  });

  test("a tenant who picked the time themselves knows it, whether or not the confirmation has gone", async () => {
    await tenancy();
    await open();
    const at = slot(12);
    await book(at);
    await conn.client.query(`update activity set actor = 'tenant' where kind = 'appointment.scheduled'`);
    assert.equal((await offered()).offer, true);
    await cancelAppt();
    await drain();
    assert.deepEqual([confirmMail().length, cancelMail().length], [0, 1], "the waiting confirmation never goes");
  });
});

describe("who is not emailed, whatever the box says", () => {
  test("a tenant never told the time; the confirmation still waiting is not sent afterwards either", async () => {
    await tenancy();
    await open();
    await book(slot(12));
    const result = await cancelAppt();
    assert.ok(result.status === "ok" && result.notice?.status === "not_possible");
    if (result.status === "ok" && result.notice?.status === "not_possible") {
      assert.match(result.notice.reason, /no record of telling/);
      assert.equal(result.notice.phone, "+447000000001");
    }
    await drain();
    assert.deepEqual(sent, []);
  });

  test("no email, text-message and office-contact tenants, a tenant who has left, and a job with no tenant", async () => {
    await told();
    const q = (text: string) => conn.client.query(text);
    const reasons: [string, RegExp][] = [
      [`update tenancy set email = null`, /no email address/],
      [`update tenancy set email = 'tenant@fixture.example.invalid', message_channel = 'sms'`, /chose text/],
      [`update tenancy set message_channel = 'office'`, /contacted by the office/],
      [`update tenancy set message_channel = 'email', ended_on = current_date`, /moved out/],
      [`update job set tenancy_id = null`, /no tenant on this job/],
    ];
    for (const [change, reason] of reasons) {
      await q(change);
      const d = await offered();
      assert.ok(!d.offer && reason.test(d.reason), `${change}: ${JSON.stringify(d)}`);
    }
    assert.equal((await cancelWhole()).status, "ok");
    await drain();
    assert.equal(cancelMail().length, 0);
  });

  test("a tenant told Tuesday whose job was moved before they heard: the office is told to ring", async () => {
    await told();
    await book(slot(15));
    const d = await offered();
    assert.ok(!d.offer && /a different one/.test(d.reason) && d.phone);
  });

  test("a new tenant given the job after the old one was told", async () => {
    const first = await told();
    await conn.client.query(`update tenancy set ended_on = current_date where id = $1`, [first]);
    await conn.client.query(
      `insert into tenancy (property_id, name, email) values ($1, 'T Two', 'second@fixture.example.invalid')`, [fixture.propertyId]);
    assert.equal((await reassignJobTenant(fixture.organisationId, fixture.jobId, fixture.agentUserId)).status, "ok");
    const d = await offered();
    assert.ok(!d.offer && /no record of telling/.test(d.reason));
  });

  test("engineers and agencies cannot cancel or ask for it", async () => {
    await told();
    for (const [role, id] of [["engineer", fixture.engineerUserId], ["agent_owner", fixture.agentUserId]] as const) {
      await assert.rejects(cancelAppt({ session: sessionFor(role, id) }), NotPermittedError);
      await assert.rejects(cancelWhole({ session: sessionFor(role, id) }), NotPermittedError);
    }
    assert.deepEqual([(await notices()).length, (await row()).lifecycle_status], [0, "scheduled"]);
  });
});

describe("exactly once, and only if the cancellation happened", () => {
  test("pressed twice at the same moment: one cancellation, one email", async () => {
    await told();
    const results = await concurrently([() => cancelAppt(), () => cancelAppt()]);
    assert.equal(results.filter((r) => r.status === "ok").length, 1);
    await cancelAppt();
    await drain();
    assert.deepEqual([(await notices()).length, cancelMail().length], [1, 1]);
  });

  test("the loser's tick queues nothing when the winner did not ask", async () => {
    await told();
    const [quiet, asked] = await concurrently([() => cancelAppt({ tellThem: false }), () => cancelAppt()]);
    const won = [quiet, asked].filter((r) => r.status === "ok");
    assert.equal(won.length, 1);
    assert.equal((await notices()).length, asked.status === "ok" ? 1 : 0);
  });

  test("a page showing an older time is refused and nothing is cancelled or queued", async () => {
    const first = slot(12);
    await told(first);
    await book(slot(15));
    await drain();
    assert.equal((await cancelAppt({ expectedStart: first })).status, "conflict");
    assert.equal((await cancelWhole({ expectedStart: first })).status, "conflict");
    assert.equal((await row()).appointment_start?.toISOString(), slot(15));
    assert.equal((await notices()).length, 0);
    assert.equal((await cancelAppt({ expectedStart: slot(15) })).status, "ok");
  });

  test("a refused cancellation queues nothing", async () => {
    await told();
    assert.equal((await cancelAppt({ reason: "" })).status, "refused");
    await setJob(`lifecycle_status = 'in_progress'`);
    assert.equal((await cancelAppt()).status, "refused");
    assert.equal((await notices()).length, 0);
  });
});

describe("things that change before it is sent", () => {
  test("rebooked at another time: the cancellation still goes, names only the old time, and the new one is confirmed", async () => {
    const [first, next] = [slot(12), slot(15)];
    await told(first);
    await cancelAppt();
    await book(next);
    await drain();
    assert.equal(cancelMail().length, 1);
    assert.ok(cancelMail()[0].text.includes(london(first)));
    assert.ok(!cancelMail()[0].text.includes(london(next)));
    assert.match(cancelMail()[0].text, /another time with us, that one still stands/);
    assert.ok(confirmMail().some((m) => m.text.includes(london(next))));
  });

  test("the same time booked again: the cancellation is stood down and a new confirmation goes", async () => {
    const at = slot(12);
    await told(at);
    await cancelAppt();
    await book(at);
    await drain();
    assert.equal(cancelMail().length, 0);
    assert.deepEqual([(await notices())[0].state, (await notices())[0].last_error], ["cancelled", "appointment_reinstated"]);
    assert.equal(confirmMail().length, 2);
  });

  test("cancelled and emailed, then the same time booked again: the tenant is told it is back on, and can be told again if it goes", async () => {
    const at = slot(12);
    await told(at);
    await cancelAppt();
    await drain();
    await book(at);
    await drain();
    assert.deepEqual([cancelMail().length, confirmMail().length], [1, 2]);
    await cancelAppt();
    await drain();
    assert.equal(cancelMail().length, 2, "a second cancelled appointment is a second message");
  });

  test("the tenant is replaced: neither the old nor the new one is written to", async () => {
    const first = await told();
    await cancelAppt();
    await conn.client.query(`update tenancy set ended_on = current_date where id = $1`, [first]);
    await conn.client.query(
      `insert into tenancy (property_id, name, email) values ($1, 'T Two', 'second@fixture.example.invalid')`, [fixture.propertyId]);
    await reassignJobTenant(fixture.organisationId, fixture.jobId, fixture.agentUserId);
    await drain();
    assert.equal(cancelMail().length, 0);
    assert.equal((await notices())[0].last_error, "told_tenant_replaced");
  });

  test("their address is corrected: the corrected one is used", async () => {
    await told();
    await cancelAppt();
    await conn.client.query(`update tenancy set email = 'right@fixture.example.invalid'`);
    await drain();
    assert.equal(cancelMail()[0].to, "right@fixture.example.invalid");
  });

  test("it fails for good, shows as failed, and the existing retry sends it once, even for a cancelled job", async () => {
    await told();
    await cancelWhole();
    mailDown = true;
    for (let i = 0; i < 5; i += 1) await drain();
    assert.equal((await notices())[0].state, "failed");
    mailDown = false;
    const { rows } = await conn.client.query<{ id: string }>(`select id from outbound_email where kind = $1`, [CANCELLED]);
    assert.equal((await retryFailedNotification({ id: rows[0].id, actorUserId: fixture.adminUserId })).ok, true);
    await drain();
    await drain();
    assert.equal(cancelMail().length, 1);
  });
});

describe("a moved appointment", () => {
  test("the confirmation of the new time is a new message to the provider, not a refused repeat of the first", async () => {
    await told();
    await book(slot(15));
    await drain();
    assert.equal(confirmMail().length, 2);
    assert.ok(confirmMail()[1].text.includes(london(slot(15))));
  });
});

describe("a private customer who booked on the website", () => {
  async function websiteBooking(at: string) {
    await conn.client.query(
      `update customer set agent_organisation_id = null, email = 'private@fixture.example.invalid' where id = $1`, [fixture.landlordId]);
    await setJob(
      `agent_organisation_id = null, source = 'website_self', scheduling_method = 'self_booked', lifecycle_status = 'scheduled',
       appointment_start = $1::timestamptz, appointment_end = $1::timestamptz + interval '45 minutes', calendar_sync_state = 'synced'`, [at]);
  }

  test("is emailed at the address they booked with, not any tenant they named", async () => {
    await websiteBooking(slot(12));
    await tenancy();
    const d = await offered();
    assert.ok(d.offer && d.audience === "customer");
    assert.equal((await cancelAppt()).status, "ok");
    await drain();
    assert.deepEqual(cancelMail().map((m) => m.to), ["private@fixture.example.invalid"]);
  });

  test("once the office has moved it, we have not told them, so it is not offered", async () => {
    await websiteBooking(slot(12));
    await setJob(`scheduling_method = 'admin_selected'`);
    const d = await offered();
    assert.ok(!d.offer && /no record of telling the customer/.test(d.reason) && d.phone);
  });
});

describe("what the agency sees", () => {
  test("the cancelled visit and its time, never the office's reason; another agency sees nothing", async () => {
    const at = slot(12);
    await told(at);
    assert.equal((await getAgencyJob(fixture.organisationId, fixture.jobId))!.cancelledAppointment, null);
    await cancelAppt();
    const seen = await getAgencyJob(fixture.organisationId, fixture.jobId);
    assert.equal(seen!.cancelledAppointment?.toISOString(), at);
    assert.doesNotMatch(JSON.stringify(seen), /INTERNAL/);
    assert.equal(await getAgencyJob(fixture.otherOrganisationId, fixture.jobId), null);

    await book(slot(15));
    assert.equal((await getAgencyJob(fixture.organisationId, fixture.jobId))!.cancelledAppointment, null);
    await cancelWhole();
    assert.equal((await getAgencyJob(fixture.organisationId, fixture.jobId))!.cancelledAppointment?.toISOString(), slot(15));
  });
});
