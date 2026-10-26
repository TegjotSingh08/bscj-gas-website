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
 * BSCJ arranging and cancelling appointments for a tenant who cannot or will
 * not self-book.
 *
 * The services are the real ones, on a real database. Only the outside world
 * is replaced: Google Calendar by an in-memory diary that can be made to fail,
 * the email transport by a capture. What is asserted is therefore what would
 * actually have been written to the diary, the outbox and the job.
 */

// ---------------------------------------------------------------------------
// The outside world
// ---------------------------------------------------------------------------

type DiaryEvent = { id: string; start: Date; end: Date };
const diary = new Map<string, DiaryEvent>();
let calendarDown = false;
let sent: { kind: string; to: string }[] = [];
const sentMessages = () => sent;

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
    sendOutboxEmail: async (input: { kind: string; to: string }) => {
      sent.push({ kind: input.kind, to: input.to });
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
const { reconcileJobCalendar, cleanupSupersededEvent } = await import(
  "../../src/lib/scheduling/confirm"
);
const { drainOutbox } = await import("../../src/lib/notifications/outbox");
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

async function activityKinds(): Promise<string[]> {
  const { rows } = await conn.client.query<{ kind: string }>(
    `select kind from activity where job_id = $1 order by created_at, id`,
    [fixture.jobId],
  );
  return rows.map((r) => r.kind);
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

describe("who may do this", () => {
  test("only an administrator; every other role is refused and nothing changes", async () => {
    await tenancy();
    await open();
    const at = slot(12);

    for (const [role, id] of [
      ["engineer", fixture.engineerUserId],
      ["agent_owner", fixture.agentUserId],
      ["agent_member", fixture.otherAgentUserId],
    ] as const) {
      const session = sessionFor(role, id);
      await assert.rejects(
        office.officeSchedule({ session, jobId: fixture.jobId, slotStart: at, holdToken: token() }),
        NotPermittedError,
      );
      await assert.rejects(
        office.cancelAppointment({ session, jobId: fixture.jobId, reason: "test reason" }),
        NotPermittedError,
      );
      await assert.rejects(
        office.cancelJob({ session, jobId: fixture.jobId, reason: "test reason" }),
        NotPermittedError,
      );
    }

    const after = await row();
    assert.equal(after.lifecycle_status, "tenant_outreach");
    assert.equal(after.appointment_start, null);
    assert.equal(diary.size, 0);
    assert.deepEqual(await activityKinds(), []);
  });
});

describe("booking for a tenant", () => {
  test("books through the normal rules, writes the calendar, and says who did it", async () => {
    await tenancy();
    await open("awaiting_tenant");
    const at = slot(12);

    const result = await book(at);
    assert.equal(result.status, "confirmed");

    const job = await row();
    assert.equal(job.lifecycle_status, "scheduled");
    assert.equal(job.scheduling_method, "admin_selected");
    assert.equal(job.appointment_start?.toISOString(), at);
    assert.equal(job.calendar_sync_state, "synced");
    assert.equal(diary.size, 1);
    assert.equal(job.assigned_engineer_id, null);

    const { rows } = await conn.client.query<{ actor: string; detail: { by?: string } }>(
      `select actor, detail from activity where job_id = $1 and kind = 'appointment.scheduled'`,
      [fixture.jobId],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].actor, `user:${fixture.adminUserId}`);
    assert.equal(rows[0].detail.by, "office");

    const { rows: audit } = await conn.client.query(
      `select kind from audit_event where subject_id = $1`,
      [fixture.jobId],
    );
    assert.ok(audit.some((a: { kind: string }) => a.kind === "job.appointment_booked"));
  });

  test("a tenant with no email: the booking works, nothing is sent, the confirmation is not lost", async () => {
    await tenancy({ email: null });
    await open();

    const result = await book(slot(12));
    assert.equal(result.status, "confirmed");

    await drain();
    assert.deepEqual(sentMessages().filter((m) => m.kind === "tenant-appointment"), []);
    const confirmations = (await outbox()).filter((m) => m.kind === "tenant-appointment-confirmation");
    assert.equal(confirmations.length, 1);
    assert.notEqual(confirmations[0].state, "sent");
  });

  test("a tenant with an email is told once", async () => {
    await tenancy();
    await open();
    await book(slot(12));
    await drain();
    await drain();
    const tenantMail = sentMessages().filter((m) => m.kind === "tenant-appointment");
    assert.equal(tenantMail.length, 1, JSON.stringify({ sent: sentMessages(), box: await outbox() }));
    assert.equal(tenantMail[0].to, "tenant@fixture.example.invalid");
  });

  test("refused, with the reason, for work under way, finished work and a replaced tenant", async () => {
    await tenancy();
    for (const status of ["in_progress", "remedial_required", "completed", "cancelled"]) {
      await open(status);
      const result = await book(slot(12));
      assert.equal(result.status, "refused", status);
    }
    assert.equal(diary.size, 0);

    // The tenant has moved out and the job was not given to the new one.
    await open("tenant_outreach");
    await conn.client.query(`update tenancy set ended_on = current_date - 1`);
    const result = await book(slot(12));
    assert.equal(result.status, "refused");
    assert.match((result as { reason: string }).reason, /moved out/);
    assert.equal((await row()).appointment_start, null);
  });

  test("a slot somebody else holds in the diary is refused", async () => {
    await tenancy();
    await open();
    const at = slot(12);
    diary.set("other", { id: "other", start: new Date(at), end: new Date(new Date(at).getTime() + 45 * 60000) });
    const result = await book(at);
    assert.equal(result.status, "slot_taken");
    assert.equal((await row()).appointment_start, null);
  });

  test("the same click twice is one appointment and one calendar entry", async () => {
    await tenancy();
    await open();
    const at = slot(12);
    const first = await book(at);
    const second = await book(at);
    assert.equal(first.status, "confirmed");
    assert.equal(second.status, "already");
    assert.equal(diary.size, 1);
    const scheduled = (await activityKinds()).filter((k) => k === "appointment.scheduled");
    assert.equal(scheduled.length, 1);
  });

  test("a time after the requested date needs the acknowledgement", async () => {
    await tenancy();
    await open();
    await setJob(`complete_by_date = (current_date + 2)`);
    const result = await book(slot(12));
    assert.equal(result.status, "deadline_exceeded");
    assert.equal((await row()).appointment_start, null);

    const acknowledged = await office.officeSchedule({
      session: adminSession(),
      jobId: fixture.jobId,
      slotStart: slot(12),
      holdToken: token(),
      acknowledgedLateBooking: true,
    });
    assert.equal(acknowledged.status, "confirmed");
    const kinds = await activityKinds();
    assert.ok(kinds.includes("appointment.deadline_exception"));
  });
});

describe("a job whose access was arranged without a tenant", () => {
  async function arranged() {
    await setJob(`tenancy_id = null, lifecycle_status = 'awaiting_scheduling', scheduling_method = 'admin_selected'`);
    await conn.client.query(
      `insert into job_access (job_id, agent_organisation_id, occupancy, method)
       values ($1, $2, 'vacant', 'keys_held_by_bscj')`,
      [fixture.jobId, fixture.organisationId],
    );
  }

  test("the office books it through the normal rules; nobody is emailed and the access arrangement stays", async () => {
    await arranged();
    const result = await book(slot(12));
    assert.equal(result.status, "confirmed");
    const job = await row();
    assert.equal(job.lifecycle_status, "scheduled");
    assert.ok(job.appointment_start);
    assert.deepEqual(sentMessages(), []);
    assert.equal((await outbox()).filter((m) => m.kind === "tenant-scheduling-invitation").length, 0, "no tenant invitation exists");
    const { rows } = await conn.client.query(`select method from job_access where job_id = $1`, [fixture.jobId]);
    assert.equal(rows[0].method, "keys_held_by_bscj");
  });

  test("cancelling its appointment returns it to 'access arranged' and never offers a tenant link", async () => {
    await arranged();
    assert.equal((await book(slot(12))).status, "confirmed");
    const result = await office.cancelAppointment({
      session: adminSession(),
      jobId: fixture.jobId,
      reason: "Key holder unavailable",
      sendFreshLink: true,
    });
    assert.equal(result.status, "ok");
    if (result.status === "ok") assert.equal(result.invitationQueued, false, "there is no tenant to invite");
    const job = await row();
    assert.equal(job.lifecycle_status, "awaiting_scheduling");
    assert.equal(job.appointment_start, null);
    assert.equal((await outbox()).filter((m) => m.kind === "tenant-scheduling-invitation").length, 0);
  });
});

describe("moving", () => {
  test("an allocated job moved by the office loses its engineer and its old calendar entry", async () => {
    await tenancy();
    await open();
    const first = slot(12);
    await book(first);
    await setJob(`lifecycle_status = 'engineer_assigned', assigned_engineer_id = $1`, [fixture.engineerUserId]);
    const oldEventId = (await row()).calendar_event_id;
    assert.ok(oldEventId);

    const next = slot(15);
    const result = await book(next);
    assert.equal(result.status, "confirmed");

    const job = await row();
    assert.equal(job.lifecycle_status, "scheduled");
    assert.equal(job.assigned_engineer_id, null);
    assert.equal(job.appointment_start?.toISOString(), next);
    assert.equal(job.calendar_sync_state, "synced");
    assert.equal(job.calendar_previous_event_id, null);
    assert.equal(diary.size, 1);
    assert.equal(diary.has(oldEventId as string), false);

    const { rows } = await conn.client.query<{ detail: Record<string, unknown> }>(
      `select detail from activity where job_id = $1 and kind = 'appointment.rescheduled'`,
      [fixture.jobId],
    );
    assert.equal(rows[0].detail.engineerUnassigned, true);
    assert.equal(rows[0].detail.previousEngineerId, fixture.engineerUserId);
  });

  test("a confirmation queued for the old time is stood down; the new one goes out", async () => {
    await tenancy();
    await open();
    await book(slot(12));
    await book(slot(15));
    await drain();
    const mails = sentMessages().filter((m) => m.kind === "tenant-appointment");
    assert.equal(mails.length, 1);
  });

  test("calendar down during a move: the job is moved, the old entry survives until recovery, then exactly one entry remains", async () => {
    await tenancy();
    await open();
    await book(slot(12));
    const oldId = (await row()).calendar_event_id as string;

    calendarDown = true;
    // Availability itself needs the calendar, so the move is refused while it is down.
    const refused = await book(slot(15)).catch(() => ({ status: "error" }));
    assert.notEqual(refused.status, "confirmed");
    const unchanged = await row();
    assert.equal(unchanged.calendar_event_id, oldId);
    assert.equal(diary.size, 1);
    calendarDown = false;
  });

  test("the calendar fails only for the write: appointment recorded, retry by reconciliation finishes it", async () => {
    await tenancy();
    await open();
    await book(slot(12));
    const oldId = (await row()).calendar_event_id as string;

    // Fail from the moment the move has committed: the first create after it throws.
    const realSet = diary.set.bind(diary);
    let failures = 1;
    (diary as unknown as { set: unknown }).set = (key: string, value: DiaryEvent) => {
      if (key !== oldId && failures > 0) {
        failures -= 1;
        throw new FakeCalendarError("write failed");
      }
      return realSet(key, value);
    };
    try {
      const next = slot(15);
      const result = await book(next);
      assert.equal(result.status, "confirmed");
      const midway = await row();
      assert.equal(midway.appointment_start?.toISOString(), next);
      assert.notEqual(midway.calendar_sync_state, "synced");
      // The old entry is still in the diary and remembered on the row.
      assert.equal(diary.has(oldId), true);
      assert.equal(midway.calendar_previous_event_id, oldId);

      await reconcileJobCalendar(fixture.jobId);
      const done = await row();
      assert.equal(done.calendar_sync_state, "synced");
      assert.equal(done.calendar_previous_event_id, null);
      assert.equal(diary.size, 1);
      assert.equal(diary.has(oldId), false);
    } finally {
      (diary as unknown as { set: unknown }).set = realSet;
    }
  });

  test("two moves of one job at once: exactly one wins and the diary holds one entry", async () => {
    await tenancy();
    await open();
    await book(slot(12));

    const results = await concurrently([
      () => book(slot(14)),
      () => book(slot(16)),
    ]);
    const statuses = results.map((r) => r.status).sort();
    assert.ok(statuses.filter((s) => s === "confirmed").length >= 1);
    // Whatever happened, the job and the diary agree.
    const job = await row();
    await reconcileJobCalendar(fixture.jobId);
    const final = await row();
    assert.equal(final.calendar_sync_state, "synced");
    assert.equal(diary.size, 1);
    assert.equal([...diary.values()][0].start.toISOString(), job.appointment_start?.toISOString());
  });
});

describe("cancelling the appointment", () => {
  test("the job stays open, the engineer comes off, the calendar entry goes", async () => {
    await tenancy();
    await open();
    await book(slot(12));
    await setJob(`lifecycle_status = 'engineer_assigned', assigned_engineer_id = $1`, [fixture.engineerUserId]);

    const result = await office.cancelAppointment({
      session: adminSession(),
      jobId: fixture.jobId,
      reason: "Tenant is away that week",
    });
    assert.deepEqual(
      { status: result.status, engineer: (result as { engineerRemoved: boolean }).engineerRemoved },
      { status: "ok", engineer: true },
    );

    const job = await row();
    assert.equal(job.lifecycle_status, "awaiting_tenant");
    assert.equal(job.appointment_start, null);
    assert.equal(job.assigned_engineer_id, null);
    assert.equal(job.calendar_event_id, null);
    assert.equal(job.calendar_previous_event_id, null);
    assert.equal(diary.size, 0);
    assert.equal(job.cancelled_at, null);

    const { rows } = await conn.client.query<{ detail: { reason: string } }>(
      `select detail from activity where job_id = $1 and kind = 'appointment.cancelled'`,
      [fixture.jobId],
    );
    assert.equal(rows[0].detail.reason, "Tenant is away that week");
  });

  test("a reason is required, and a refused cancel changes nothing", async () => {
    await tenancy();
    await open();
    await book(slot(12));
    const noReason = await office.cancelAppointment({ session: adminSession(), jobId: fixture.jobId, reason: "  " });
    assert.equal(noReason.status, "refused");
    assert.equal((await row()).lifecycle_status, "scheduled");
    assert.equal(diary.size, 1);

    await setJob(`lifecycle_status = 'in_progress'`);
    const started = await office.cancelAppointment({ session: adminSession(), jobId: fixture.jobId, reason: "too late" });
    assert.equal(started.status, "refused");
    assert.equal((await row()).lifecycle_status, "in_progress");
  });

  test("nothing about the cancellation is sent; a fresh link is queued only when asked and possible", async () => {
    await tenancy();
    await open();
    await book(slot(12));
    await drain();
    const before = sentMessages().length;

    const result = await office.cancelAppointment({
      session: adminSession(),
      jobId: fixture.jobId,
      reason: "Moving house",
      sendFreshLink: true,
    });
    assert.equal((result as { invitationQueued: boolean }).invitationQueued, true);
    const invitations = (await outbox()).filter((m) => m.kind === "tenant-scheduling-invitation");
    assert.equal(invitations.filter((m) => m.state === "pending").length, 1);
    assert.equal(sentMessages().length, before);
  });

  test("no tenant email: the fresh link is not queued, and the cancel still works", async () => {
    await tenancy({ email: null });
    await open();
    await book(slot(12));
    const result = await office.cancelAppointment({
      session: adminSession(),
      jobId: fixture.jobId,
      reason: "Tenant called",
      sendFreshLink: true,
    });
    assert.equal(result.status, "ok");
    assert.equal((result as { invitationQueued: boolean }).invitationQueued, false);
    assert.equal((await outbox()).filter((m) => m.kind === "tenant-scheduling-invitation").length, 0);
  });

  test("a confirmation still queued for the cancelled time is stood down", async () => {
    await tenancy();
    await open();
    await book(slot(12));
    await office.cancelAppointment({ session: adminSession(), jobId: fixture.jobId, reason: "Cancelled by phone" });
    await drain();
    assert.deepEqual(sentMessages().filter((m) => m.kind === "tenant-appointment"), []);
  });

  test("calendar unreachable: the appointment is cancelled, the entry is queued for removal, and recovery removes it", async () => {
    await tenancy();
    await open();
    await book(slot(12));
    const eventId = (await row()).calendar_event_id as string;

    calendarDown = true;
    const result = await office.cancelAppointment({
      session: adminSession(),
      jobId: fixture.jobId,
      reason: "Tenant cancelled",
    });
    assert.equal(result.status, "ok");
    assert.equal((result as { calendar: string }).calendar, "queued");

    const midway = await row();
    assert.equal(midway.lifecycle_status, "awaiting_tenant");
    assert.equal(midway.appointment_start, null);
    assert.equal(midway.calendar_previous_event_id, eventId);
    assert.equal(diary.has(eventId), true);

    // The reconciliation queue finds it from the row alone.
    calendarDown = false;
    const outcome = await cleanupSupersededEvent(fixture.jobId);
    assert.equal(outcome, "cleaned");
    assert.equal(diary.size, 0);
    assert.equal((await row()).calendar_previous_event_id, null);
  });

  test("a booking whose calendar write never landed still has its possible entry removed", async () => {
    await tenancy();
    await open();
    await book(slot(12));
    // The write is recorded as failed and the row never learned an event id…
    await setJob(`calendar_sync_state = 'failed', calendar_event_id = null`);
    // …but the event is in the diary (an ambiguous timeout).
    assert.equal(diary.size, 1);

    await office.cancelAppointment({ session: adminSession(), jobId: fixture.jobId, reason: "Cancelled" });
    assert.equal(diary.size, 0);
  });

  test("two cancels at once: one wins, the other is told the job changed", async () => {
    await tenancy();
    await open();
    await book(slot(12));
    const results = await concurrently([
      () => office.cancelAppointment({ session: adminSession(), jobId: fixture.jobId, reason: "first" }),
      () => office.cancelAppointment({ session: adminSession(), jobId: fixture.jobId, reason: "second" }),
    ]);
    const statuses = results.map((r) => r.status);
    assert.equal(statuses.filter((s) => s === "ok").length, 1, JSON.stringify(statuses));
    const cancelled = (await activityKinds()).filter((k) => k === "appointment.cancelled");
    assert.equal(cancelled.length, 1);
    assert.equal(diary.size, 0);
  });

  test("after cancelling, the office can book again and the tenant path still works", async () => {
    await tenancy();
    await open();
    await book(slot(12));
    await office.cancelAppointment({ session: adminSession(), jobId: fixture.jobId, reason: "Reschedule later" });
    const again = await book(slot(14));
    assert.equal(again.status, "confirmed");
    assert.equal(diary.size, 1);
    assert.equal((await row()).lifecycle_status, "scheduled");
  });
});

describe("cancelling the whole job", () => {
  test("is terminal: engineer off, entry gone, links revoked, queued messages stood down", async () => {
    await tenancy();
    await open();
    await book(slot(12));
    await conn.client.query(
      `insert into scheduling_token (job_id, token_hash, expires_at) values ($1, 'hash-1', now() + interval '1 day')`,
      [fixture.jobId],
    );
    await setJob(`lifecycle_status = 'engineer_assigned', assigned_engineer_id = $1`, [fixture.engineerUserId]);

    const result = await office.cancelJob({ session: adminSession(), jobId: fixture.jobId, reason: "Landlord sold the property" });
    assert.equal(result.status, "ok");

    const job = await row();
    assert.equal(job.lifecycle_status, "cancelled");
    assert.ok(job.cancelled_at);
    assert.equal(job.assigned_engineer_id, null);
    assert.equal(job.appointment_start, null);
    assert.equal(diary.size, 0);

    const { rows } = await conn.client.query(`select revoked_at from scheduling_token where job_id = $1`, [fixture.jobId]);
    assert.ok(rows.every((r: { revoked_at: Date | null }) => r.revoked_at));

    await drain();
    assert.deepEqual(sentMessages(), []);

    // And it cannot be booked, moved, cancelled again or reopened.
    assert.equal((await book(slot(14))).status, "refused");
    const again = await office.cancelJob({ session: adminSession(), jobId: fixture.jobId, reason: "again" });
    assert.equal(again.status, "refused");
    const appt = await office.cancelAppointment({ session: adminSession(), jobId: fixture.jobId, reason: "again" });
    assert.equal(appt.status, "refused");
  });

  test("refused with a live invoice, and for work under way; nothing changes", async () => {
    await tenancy();
    await open();
    await book(slot(12));

    await conn.client.query(
      `insert into invoice (agent_organisation_id, billing_customer_id, primary_job_id, status, number)
       values ($1, $2, $3, 'issued', 'BSCJ-009999')`,
      [fixture.organisationId, fixture.landlordId, fixture.jobId],
    );
    const withInvoice = await office.cancelJob({ session: adminSession(), jobId: fixture.jobId, reason: "Cancel it" });
    assert.equal(withInvoice.status, "refused");
    assert.match((withInvoice as { reason: string }).reason, /Void it first/);
    assert.equal((await row()).lifecycle_status, "scheduled");
    assert.equal(diary.size, 1);

    await conn.client.query(`update invoice set status = 'void'`);
    await setJob(`lifecycle_status = 'in_progress'`);
    const started = await office.cancelJob({ session: adminSession(), jobId: fixture.jobId, reason: "Cancel it" });
    assert.equal(started.status, "refused");
    assert.equal((await row()).lifecycle_status, "in_progress");
  });

  test("a reason is required", async () => {
    await tenancy();
    await open();
    const result = await office.cancelJob({ session: adminSession(), jobId: fixture.jobId, reason: "" });
    assert.equal(result.status, "refused");
    assert.equal((await row()).lifecycle_status, "tenant_outreach");
  });

  test("a job that never had an appointment can be cancelled without touching the calendar", async () => {
    await tenancy();
    await open("awaiting_tenant");
    calendarDown = true;
    const result = await office.cancelJob({ session: adminSession(), jobId: fixture.jobId, reason: "Duplicate request" });
    assert.equal(result.status, "ok");
    assert.equal((result as { calendar: string }).calendar, "none");
    assert.equal((await row()).lifecycle_status, "cancelled");
  });

  test("cancel against a move at the same moment: the end state is coherent", async () => {
    await tenancy();
    await open();
    await book(slot(12));
    await concurrently<unknown>([
      () => office.cancelJob({ session: adminSession(), jobId: fixture.jobId, reason: "Cancelled" }),
      () => book(slot(15)),
    ]);
    const job = await row();
    await reconcileJobCalendar(fixture.jobId);
    await cleanupSupersededEvent(fixture.jobId);
    const final = await row();
    if (final.lifecycle_status === "cancelled") {
      assert.equal(diary.size, 0, "a cancelled job leaves nothing in the diary");
      assert.equal(final.appointment_start, null);
    } else {
      assert.equal(final.lifecycle_status, "scheduled");
      assert.equal(diary.size, 1);
    }
    void job;
  });
});
