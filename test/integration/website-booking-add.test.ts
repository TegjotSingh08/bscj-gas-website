process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";
process.env.BSCJ_DOCUMENT_STORE = "local";
process.env.BSCJ_DOCUMENT_DIR ??= "/tmp";
process.env.TZ = "UTC";

import { AsyncLocalStorage } from "node:async_hooks";
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

/**
 * Adding one website booking to the jobs, against a real database.
 *
 * The calendar is handed in, never reached: any network call fails the test.
 * What these protect: the record comes from the entry and not the form; a
 * stale, cancelled, incomplete, recorded or duplicated booking is refused; it
 * is one job however often it is sent; and a finished visit added this way
 * bills nobody, invites nobody and reminds nobody.
 */

const NOW = new Date("2026-12-25T09:00:00Z");

const { setDbForTesting } = await import("../../src/lib/db/client");
const { addWebsiteBooking } = await import("../../src/lib/ops/website-booking-add");
const { readOneWebsiteBooking, readWebsiteBookings } = await import("../../src/lib/ops/website-bookings");
const { runBillingMaintenance } = await import("../../src/lib/billing/maintenance");
const { listOlderJobs, invoiceOlderJobs } = await import("../../src/lib/billing/automation");
const { releaseHold } = await import("../../src/lib/billing/holds");
const { drainOutbox } = await import("../../src/lib/notifications/outbox");
const { bookingReference } = await import("../../src/lib/booking/reference");
const { INTAKE_HOLD_REASON } = await import("../../src/lib/jobs/persist-booking");
const { listEngineers, usualEngineerId } = await import("../../src/lib/jobs/queries");

let conn: Connection;
let fx: Fixture;
let network: string[] = [];
const realFetch = globalThis.fetch;

const backend = new AsyncLocalStorage<Connection>();
/** Each caller in `onSeparateBackends` gets its own connection, as two requests would. */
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
  globalThis.fetch = (async (input: unknown) => {
    network.push(String(input));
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
  network = [];
});

const q = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => conn.client.query(sql, params).then((r) => r.rows as T[]);
const session = (role = "admin", id = fx.adminUserId, scope: unknown = { kind: "all" }) => ({ user: { id, name: "Fixture", email: `${role}@fixture.example.invalid`, role }, scope }) as never;

type Entry = { id: string; status: string; description: string; start: Date; end: Date; createdAt: Date };
const entry = (id: string, { lines: changed, ...rest }: Partial<Entry> & { lines?: Record<string, string | null> } = {}): Entry => {
  const lines: Record<string, string | null> = {
    Service: "CP12 + Annual Boiler Service", Customer: "Synthetic Landlord", Phone: "+447700900555", Email: "synthetic@fixture.example.invalid", "Customer type": "Landlord",
    Property: "7 Private Road, Wolverhampton, WV1 1AB", Tenant: "Synthetic Tenant — 07700 900556", "Access notes": "Ring the top bell", Appliances: "2", Price: "£90 total (£90 base)",
    "Terms accepted": "v2026-08-31", "Booking source": "website", ...changed,
  };
  return {
    id, status: "confirmed", start: new Date("2026-10-14T09:00:00Z"), end: new Date("2026-10-14T10:00:00Z"), createdAt: new Date("2026-10-11T12:00:00Z"),
    description: Object.entries(lines).filter(([, v]) => v !== null).map(([k, v]) => `${k}: ${v}`).join("\n"), ...rest,
  };
};
const UPCOMING = { start: new Date("2026-12-28T11:00:00Z"), end: new Date("2026-12-28T12:00:00Z"), createdAt: new Date("2026-12-23T12:00:00Z") };

const ADDRESS = { houseOrName: "7", street: "Private Road", town: "Wolverhampton", postcode: "WV1 1AB" };
const NOT_YET = { ...ADDRESS, visit: "not_yet", finishedAt: "", engineerId: "", stillToHappen: "" };
const done = (engineerId = fx.engineerUserId) => ({ ...ADDRESS, visit: "completed", finishedAt: "2026-10-14T11:05", engineerId, stillToHappen: "" });

/** Opens the page (one read of the calendar), then sends the form (another). */
async function add(shown: Entry, answers: ReturnType<typeof done>, options: { then?: Entry[]; confirmed?: boolean; as?: never } = {}) {
  const reference = bookingReference(shown.id);
  const page = await readOneWebsiteBooking(reference, NOW, async () => [shown]);
  assert.ok(page.status === "ok");
  return addWebsiteBooking({ session: options.as ?? session(), reference, version: page.version, answers, confirmed: options.confirmed ?? true, now: NOW, readEvents: async () => options.then ?? [shown] });
}
const added = async (...args: Parameters<typeof add>) => {
  const r = await add(...args);
  assert.ok(r.status === "added", JSON.stringify(r));
  return r.jobId;
};
const reasonOf = async (...args: Parameters<typeof add>) => {
  const r = await add(...args);
  assert.ok(r.status === "refused", JSON.stringify(r));
  return r;
};
const TABLES = ["job", "customer", "property", "tenancy", "activity", "audit_event", "billing_hold", "outbound_email", "invoice", "payment", "certificate", "compliance_cycle", "scheduling_token", "billing_attention"];
const counts = async () => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, (await q<{ n: number }>(`select count(*)::int as n from ${t}`))[0]!.n] as const)));

async function automaticBilling() {
  const setting = (key: string, value: unknown) => q(`insert into business_setting (key, value) values ($1, $2::jsonb) on conflict (key) do update set value = excluded.value`, [key, JSON.stringify(value)]);
  await setting("business.identity", { displayName: "FICTIONAL ISSUER LTD", legalName: "FICTIONAL ISSUER LTD", addressLines: ["1 Fixture Way"], postcode: "WV1 1AA", email: "fixture@fixture.example.invalid", footerText: "Fictional." });
  await setting("invoice.terms", { paymentTerms: "Fictional terms", paymentDueDays: 14, paymentInstructions: "Pay nobody." });
  const on = (since: string) => setting("billing_automation", { direct: { enabled: true, enabledSince: since, terms: {}, reminderOffsetsDays: [1], remindersSince: since }, agency: {}, directUsePropertyAddress: true });
  return on;
}

describe("who the form starts with", () => {
  test("the engineer on the latest finished job; nobody when it cannot tell; never for an agency", async () => {
    const office = { kind: "all" } as const;
    const engineers = await listEngineers(office);
    assert.equal(engineers.length, 2);
    assert.equal(await usualEngineerId(office, engineers), null);
    assert.equal(await usualEngineerId(office, [{ id: fx.otherEngineerUserId }]), fx.otherEngineerUserId, "the only engineer there is");
    await added(entry("bscjfinished"), done(fx.engineerUserId));
    assert.equal(await usualEngineerId(office, engineers), fx.engineerUserId);
    assert.equal(await usualEngineerId(office, engineers.filter((e) => e.id !== fx.engineerUserId)), fx.otherEngineerUserId, "somebody whose access has stopped is not offered");
    assert.equal(await usualEngineerId({ kind: "organisation", organisationId: fx.organisationId }, engineers), null);
  });
});

describe("what is recorded", () => {
  test("a visit still to come becomes one scheduled job, from the entry and the confirmed address only", async () => {
    const before = await counts();
    const jobId = await added(entry("bscjupcoming", UPCOMING), { ...NOT_YET, houseOrName: "7a" });
    const [job] = await q(`select j.*, p.house_or_name, p.street, p.town, p.postcode, p.access_notes, c.name as customer, c.type as customer_type, t.name as tenant from job j join property p on p.id = j.property_id join customer c on c.id = j.customer_id left join tenancy t on t.id = j.tenancy_id where j.id = $1`, [jobId]);
    assert.deepEqual(
      [job!.reference, job!.calendar_event_id, job!.product_id, job!.price_total_pence, job!.appliance_count, job!.lifecycle_status, job!.completed_at, job!.assigned_engineer_id, job!.source, job!.next_renewal_date],
      [bookingReference("bscjupcoming"), "bscjupcoming", "cp12-boiler-service", 9000, 2, "scheduled", null, null, "website_self", null],
    );
    assert.equal((job!.appointment_start as Date).toISOString(), "2026-12-28T11:00:00.000Z");
    assert.deepEqual([job!.house_or_name, job!.street, job!.town, job!.postcode, job!.access_notes, job!.customer, job!.customer_type, job!.tenant], ["7a", "Private Road", "Wolverhampton", "WV1 1AB", "Ring the top bell", "Synthetic Landlord", "landlord", "Synthetic Tenant"]);
    const after = await counts();
    const more = Object.fromEntries(TABLES.map((t) => [t, after[t]! - before[t]!]).filter(([, n]) => n !== 0));
    assert.deepEqual(more, { job: 1, customer: 1, property: 1, tenancy: 1, activity: 1, audit_event: 1 }, "no message, invoice, payment, certificate, renewal, link or hold");
    assert.deepEqual(network, []);
  });

  test("a finished visit carries its status, finish time and engineer, and the history says where it came from and who added it", async () => {
    const jobId = await added(entry("bscjdone"), done());
    const [job] = await q(`select lifecycle_status, completed_at, assigned_engineer_id from job where id = $1`, [jobId]);
    // 11:05 typed in October is British Summer Time.
    assert.deepEqual([job!.lifecycle_status, (job!.completed_at as Date).toISOString(), job!.assigned_engineer_id], ["completed", "2026-10-14T10:05:00.000Z", fx.engineerUserId]);
    const history = await q<{ kind: string; actor: string; detail: Record<string, unknown> }>(`select kind, actor, detail from activity where job_id = $1 order by kind`, [jobId]);
    assert.deepEqual(history.map((h) => [h.kind, h.actor, h.detail.source]), [["job.completed", `user:${fx.adminUserId}`, "website_calendar"], ["job.created", `user:${fx.adminUserId}`, "website_calendar"]]);
    const audit = await q<{ actor_user_id: string; detail: unknown }>(`select actor_user_id, detail from audit_event where kind = 'job.added_from_website_calendar' and subject_id = $1`, [jobId]);
    assert.deepEqual(audit, [{ actor_user_id: fx.adminUserId, detail: { reference: bookingReference("bscjdone"), visit: "completed", engineerId: fx.engineerUserId } }]);
    assert.doesNotMatch(JSON.stringify([history, audit]), /Synthetic|Private Road|WV1|7700|top bell/);
    const list = await readWebsiteBookings(NOW, async () => [entry("bscjdone")]);
    assert.ok(list.status === "ok" && list.rows[0]!.decision === "recorded" && list.rows[0]!.jobId === jobId);
  });

  test("“Not recorded here” leaves the engineer empty", async () => {
    const jobId = await added(entry("bscjdone"), done("not_recorded"));
    assert.deepEqual(await q(`select lifecycle_status, assigned_engineer_id from job where id = $1`, [jobId]), [{ lifecycle_status: "completed", assigned_engineer_id: null }]);
  });

  test("the first press checks and saves nothing", async () => {
    const before = await counts();
    const r = await add(entry("bscjdone"), done(), { confirmed: false });
    assert.ok(r.status === "ready");
    assert.deepEqual([r.reviewed.address, r.reviewed.engineerName], ["7 Private Road, Wolverhampton, WV1 1AB", "Fixture Engineer"]);
    assert.deepEqual(await counts(), before);
  });

  test("if any part cannot be written, none of it is", async () => {
    const before = await counts();
    await q(`alter table billing_hold rename to billing_hold_hidden`);
    try {
      await reasonOf(entry("bscjdone"), done());
    } finally {
      await q(`alter table billing_hold_hidden rename to billing_hold`);
    }
    assert.deepEqual(await counts(), before);
  });
});

describe("what is refused", () => {
  test("a past appointment is never assumed finished, nor assumed not to have happened", async () => {
    const before = await counts();
    for (const visit of ["", "not_yet"]) {
      const r = await add(entry("bscjdone"), { ...NOT_YET, visit });
      assert.equal(r.status, "invalid");
    }
    assert.deepEqual(await counts(), before);
    const jobId = await added(entry("bscjdone"), { ...NOT_YET, stillToHappen: "yes" });
    assert.deepEqual(await q(`select lifecycle_status, completed_at from job where id = $1`, [jobId]), [{ lifecycle_status: "scheduled", completed_at: null }]);
  });

  test("an entry that was moved, edited, cancelled, removed or left incomplete after the page was shown", async () => {
    const shown = entry("bscjdone");
    const before = await counts();
    const cases: [Entry[], RegExp][] = [
      [[entry("bscjdone", { start: new Date("2026-10-15T09:00:00Z"), end: new Date("2026-10-15T10:00:00Z") })], /changed since this page/],
      [[entry("bscjdone", { lines: { Customer: "Somebody Else" } })], /changed since this page/],
      [[entry("bscjdone", { status: "cancelled" })], /cancelled/],
      [[], /no longer in the website calendar/],
      [[entry("bscjdone", { lines: { Phone: null } })], /missing something/],
      [[entry("bscjdone", { lines: { Price: "£45 total (£45 base)" } })], /not what the price list gives/],
    ];
    for (const [then, why] of cases) assert.match((await reasonOf(shown, done(), { then })).reason, why);
    assert.deepEqual(await counts(), before);
  });

  test("a calendar that cannot be read adds nothing and does not say there is none", async () => {
    const r = await addWebsiteBooking({ session: session(), reference: bookingReference("bscjdone"), version: "x", answers: done(), confirmed: true, now: NOW, readEvents: async () => { throw new Error("down"); } });
    assert.ok(r.status === "refused" && /could not be read/.test(r.reason));
  });

  test("a job at the same postcode and time, including one only a corrected postcode reveals", async () => {
    const first = await added(entry("bscjfirst"), done());
    const same = await reasonOf(entry("bscjsecond"), done());
    assert.match(same.reason, /may already be recorded/);
    assert.equal(same.jobId, first);
    const typo = entry("bscjthird", { lines: { Property: "7 Private Road, Wolverhampton, WV1 1AC" } });
    assert.equal((await reasonOf(typo, done())).jobId, first);
  });

  test("an engineer who is not an active engineer account", async () => {
    await q(`update app_user set is_active = false where id = $1`, [fx.otherEngineerUserId]);
    for (const id of [fx.otherEngineerUserId, fx.agentUserId, fx.adminUserId, "someone"]) {
      const r = await add(entry("bscjdone"), done(id));
      assert.ok(r.status === "invalid" && r.errors.engineerId, id);
    }
  });

  test("engineers and agency users, whatever they send", async () => {
    const before = await counts();
    const callers = [
      session("engineer", fx.engineerUserId, { kind: "assigned", engineerId: fx.engineerUserId }),
      session("agent_owner", fx.agentUserId, { kind: "organisation", organisationId: fx.organisationId }),
      session("agent_member", fx.otherAgentUserId, { kind: "organisation", organisationId: fx.otherOrganisationId }),
    ];
    for (const as of callers) await assert.rejects(add(entry("bscjdone"), done(), { as }));
    assert.deepEqual(await counts(), before);
  });
});

describe("one booking, one job", () => {
  test("sent again, it is refused and points at the job", async () => {
    const jobId = await added(entry("bscjdone"), done());
    const before = await counts();
    const again = await reasonOf(entry("bscjdone"), done());
    assert.match(again.reason, /already recorded/);
    assert.equal(again.jobId, jobId);
    assert.deepEqual(await counts(), before);
  });

  test("sent twice at the same moment, one adds it and nothing is left over from the other", async () => {
    const before = await counts();
    const extra = [await connect(), await connect()];
    try {
      const results = await Promise.all(extra.map((c) => backend.run(c, () => add(entry("bscjdone"), done()))));
      assert.deepEqual(results.map((r) => r.status).sort(), ["added", "refused"], JSON.stringify(results));
      const [won, lost] = [results.find((r) => r.status === "added")!, results.find((r) => r.status === "refused")!];
      assert.ok(lost.status === "refused" && won.status === "added" && lost.jobId === won.jobId, "the other is told, and shown the job");
    } finally {
      for (const c of extra) await c.close();
    }
    const after = await counts();
    assert.deepEqual([after.job! - before.job!, after.customer! - before.customer!, after.property! - before.property!, after.billing_hold! - before.billing_hold!, after.audit_event! - before.audit_event!], [1, 1, 1, 1, 1]);
  });
});

describe("a finished visit added this way stays quiet", () => {
  const quiet = async () => {
    const c = await counts();
    return [c.outbound_email, c.invoice, c.payment, c.certificate, c.scheduling_token, c.billing_attention];
  };

  test("automatic invoicing leaves it alone until a person releases the hold, before or after it was switched on", async () => {
    const on = await automaticBilling();
    await on("2026-10-01T00:00:00Z"); // on before the visit finished: the sweep looks at this job
    const before = await quiet();
    const jobId = await added(entry("bscjdone"), done());
    assert.deepEqual(await q(`select source, reason, created_by from billing_hold where subject_id = $1 and released_at is null`, [jobId]), [{ source: "admin", reason: INTAKE_HOLD_REASON, created_by: fx.adminUserId }]);

    const swept = await runBillingMaintenance();
    assert.equal(swept.invoicing!.considered, 1, "the sweep did see it");
    assert.equal(swept.invoicing!.invoiced, 0);
    await drainOutbox();
    assert.deepEqual(await quiet(), before);

    await on("2026-12-01T00:00:00Z"); // switched on after the visit: only ever invoiced by choice
    assert.equal((await runBillingMaintenance()).invoicing!.considered, 0);
    assert.ok((await listOlderJobs()).some((j) => j.id === jobId));
    const chosen = await invoiceOlderJobs({ actor: { userId: fx.adminUserId, description: "fixture" } as never, jobIds: [jobId] });
    assert.deepEqual(chosen.outcomes, [{ jobId, outcome: "held" }]);
    assert.deepEqual(await quiet(), before);

    // The control. Without the hold this same job is invoiced and an email is queued.
    await on("2026-10-01T00:00:00Z");
    await releaseHold({ subjectType: "job", subjectId: jobId, source: "admin", by: fx.adminUserId });
    const released = await runBillingMaintenance();
    assert.equal(released.invoicing!.invoiced, 1);
    assert.equal(released.invoicing!.emailsQueued, 1);
    assert.deepEqual(network, []);
  });

  test("a visit still to come is not looked at by billing at all, and carries no hold", async () => {
    const on = await automaticBilling();
    await on("2026-10-01T00:00:00Z");
    const before = await quiet();
    await added(entry("bscjupcoming", UPCOMING), NOT_YET);
    assert.equal((await runBillingMaintenance()).invoicing!.considered, 0);
    await drainOutbox();
    assert.deepEqual(await quiet(), before);
  });
});
