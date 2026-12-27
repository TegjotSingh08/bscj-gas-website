process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";
process.env.BSCJ_DOCUMENT_STORE = "local";
process.env.BSCJ_DOCUMENT_DIR ??= "/tmp";
process.env.TZ = "UTC";

import { test, describe, before, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

/**
 * The owner's overview against a real database.
 *
 * What these protect: every figure equals the list it opens; booked, completed,
 * issued, outstanding and received are never the same money counted twice or
 * confused; an unreadable block is null rather than nought; only the office
 * sees or records any of it; and a website booking is matched to a job by
 * identity alone, with nothing written.
 */

const NOW = new Date("2026-12-15T10:00:00Z");

const { setDbForTesting } = await import("../../src/lib/db/client");
const { readOverview } = await import("../../src/lib/ops/overview");
const { listJobs, jobTotals } = await import("../../src/lib/jobs/queries");
const { DEFAULT_FILTERS } = await import("../../src/lib/jobs/filters");
const { jobFacts } = await import("../../src/lib/jobs/list-facts");
const { listToArrange, arrangeStepFor, logTenantContact } = await import("../../src/lib/jobs/arrange-queries");
const { persistWebsiteBooking } = await import("../../src/lib/jobs/persist-booking");
const { createAgentJob } = await import("../../src/lib/jobs/create-agent-job");
const { bookingReference } = await import("../../src/lib/booking/reference");
const invoicesLib = await import("../../src/lib/invoices/invoices");
const { readWebsiteBooking, planWebsiteBookings, upcomingUnrecorded } = await import("../../src/lib/ops/website-booking-plan");

let conn: Connection;
let fx: Fixture;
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
  fx = await seed(conn);
  setDbForTesting(conn.db as never);
});

const ALL = { kind: "all" } as never;
const q = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => conn.client.query(sql, params).then((r) => r.rows as T[]);
const session = (role = "admin", id = fx.adminUserId, scope: unknown = { kind: "all" }) => ({ user: { id, email: `${role}@fixture.example.invalid`, role }, scope }) as never;

async function at<T>(instant: string, work: () => Promise<T>): Promise<T> {
  mock.timers.enable({ apis: ["Date"], now: new Date(instant) });
  try {
    return await work();
  } finally {
    mock.timers.reset();
  }
}

async function configure() {
  const setting = (key: string, value: unknown) => q(`insert into business_setting (key, value) values ($1, $2::jsonb) on conflict (key) do update set value = excluded.value`, [key, JSON.stringify(value)]);
  await setting("business.identity", { displayName: "FICTIONAL ISSUER LTD", legalName: "FICTIONAL ISSUER LTD", addressLines: ["1 Fixture Way"], postcode: "WV1 1AA", email: "fixture@fixture.example.invalid", footerText: "Fictional." });
  await setting("invoice.terms", { paymentTerms: "Fictional terms", paymentDueDays: 14, paymentInstructions: "Pay nobody." });
}

let n = 0;
async function booking(start: string, price: 45 | 60 | 90 = 45, completedAt: string | null = null) {
  n += 1;
  const eventId = `bscjfixture${n}`;
  const from = new Date(start);
  const result = await persistWebsiteBooking({
    reference: bookingReference(eventId), idempotencyKey: `owner-${n}`, calendarEventId: eventId, customerType: "homeowner", fullName: `Private Person ${n}`,
    email: `p${n}@fixture.example.invalid`, phone: "07700 900111", houseOrName: String(n), street: "Private Road", town: null, postcode: "WV1 1AA", accessNotes: null,
    productId: price === 45 ? "cp12" : price === 60 ? "boiler-service" : "cp12-boiler-service", applianceCount: price === 60 ? null : 1, extraAppliances: 0, extraAppliancePrice: 15, priceTotal: price,
    appointmentStart: from, appointmentEnd: new Date(from.getTime() + 2_700_000), durationMinutes: 45,
  });
  assert.ok(result.status === "created", JSON.stringify(result));
  await q(`update customer set billing_address_lines = '["1 Billing Way"]'::jsonb, billing_postcode = 'WV1 1AA'`);
  if (completedAt) await q(`update job set lifecycle_status = 'completed', completed_at = $2 where id = $1`, [result.jobId, completedAt]);
  return { jobId: result.jobId, eventId };
}
const invoice = (jobId: string, on: string) =>
  at(on, async () => {
    const made = await invoicesLib.createInvoiceDraft({ session: session(), jobId });
    assert.ok(made.ok && made.invoiceId, JSON.stringify(made));
    const issued = await invoicesLib.issueInvoice({ session: session(), invoiceId: made.invoiceId });
    assert.ok(issued.ok, JSON.stringify(issued));
    return made.invoiceId;
  });
const pay = (invoiceId: string, on: string) =>
  at(`${on}T12:00:00Z`, async () => {
    const r = await invoicesLib.markInvoicePaid({ session: session(), invoiceId, paidOn: on, note: null as never });
    assert.ok(r.ok, JSON.stringify(r));
  });
const viewTotal = async (view: string) => (await listJobs(ALL, { ...DEFAULT_FILTERS, view: view as never }, NOW))!.total;

describe("the money figures", () => {
  test("the same work moves through booked, completed, issued and received, and is never two of them by accident", async () => {
    await configure();
    await booking("2026-12-20T10:00:00Z", 90); // booked only
    const done = await booking("2026-12-02T10:00:00Z", 60, "2026-12-02T11:00:00Z"); // done, not invoiced
    const paid = await booking("2026-12-03T10:00:00Z", 45, "2026-12-03T11:00:00Z");
    await pay(await invoice(paid.jobId, "2026-12-03T15:00:00Z"), "2026-12-05");
    const lastMonth = await booking("2026-11-10T10:00:00Z", 90, "2026-11-10T11:00:00Z");
    await invoice(lastMonth.jobId, "2026-11-10T15:00:00Z"); // due 24 November, never paid
    const voided = await booking("2026-12-04T10:00:00Z", 45, "2026-12-04T11:00:00Z");
    const mistake = await invoice(voided.jobId, "2026-12-04T15:00:00Z");
    assert.ok((await invoicesLib.voidInvoice({ session: session(), invoiceId: mistake, reason: "Fixture" })).ok);

    const o = (await readOverview(ALL, NOW))!;
    assert.deepEqual(o.values!.booked, { count: 1, pence: 9000 });
    assert.deepEqual(o.values!.completed, { count: 3, pence: 15000 }, "60 + 45 + 45 finished in December");
    assert.deepEqual(o.values!.toInvoice, { count: 2, pence: 10500 }, "the un-invoiced job and the one whose invoice was voided");
    assert.deepEqual(o.money!.issued, { count: 1, pence: 4500 }, "voided and November invoices are not December's");
    assert.deepEqual(o.money!.outstanding, { count: 1, pence: 9000 });
    assert.deepEqual(o.money!.overdue, { count: 1, pence: 9000 });
    assert.deepEqual(o.money!.received, { count: 1, pence: 4500 }, "only the payment somebody recorded");
    assert.equal(o.money!.receivedByMonth.at(-1)!.pence, 4500);
    assert.equal(o.money!.receivedByMonth.reduce((sum, m) => sum + m.pence, 0), 4500);

    assert.equal(await viewTotal("to_invoice"), o.values!.toInvoice.count);
    assert.equal(await viewTotal("unpaid"), 1);
    const facts = (await jobFacts([done.jobId, paid.jobId, lastMonth.jobId, voided.jobId], NOW))!;
    assert.deepEqual([done, paid, lastMonth, voided].map((j) => [facts.get(j.jobId)!.invoice.label, facts.get(j.jobId)!.payment.label]), [
      ["Not invoiced", "Nothing asked for yet"], ["Issued", "Payment recorded"], ["Issued", "Overdue"], ["Not invoiced", "Nothing asked for yet"],
    ]);
  });

  test("a refunded or test-mode card payment is not income", async () => {
    await configure();
    const card = async (mode: string, amount: number, refunded: number) => {
      const job = await booking("2026-12-02T10:00:00Z", 60, "2026-12-02T11:00:00Z");
      const id = await invoice(job.jobId, "2026-12-02T15:00:00Z");
      n += 1;
      await q(`insert into payment (invoice_id, mode, payment_intent_id, amount_pence, currency, refunded_pence, received_at) values ($1, $2, $3, $4, 'gbp', $5, '2026-12-06T10:00:00Z')`, [id, mode, `pi_${n}`, amount, refunded]);
      await q(`update invoice set status = 'paid', paid_on = '2026-12-06', paid_via = 'stripe' where id = $1`, [id]);
    };
    await card("live", 6000, 2500);
    await card("test", 6000, 0);
    const o = (await readOverview(ALL, NOW))!;
    assert.equal(o.money!.received.pence, 3500);
    assert.equal(o.money!.leftOut.testModePayments, 1);
  });

  test("a job finished at 00:30 London time on 1 July belongs to July", async () => {
    await booking("2026-06-30T20:00:00Z", 45, "2026-06-30T23:30:00Z");
    assert.equal((await readOverview(ALL, new Date("2026-07-15T10:00:00Z")))!.values!.completed.count, 1);
    assert.equal((await readOverview(ALL, new Date("2026-06-30T10:00:00Z")))!.values!.completed.count, 0);
  });
});

describe("every count is the list it opens", () => {
  test("a job whose message failed is counted in the totals as well as listed", async () => {
    await q(`update job set lifecycle_status = 'awaiting_tenant', complete_by_date = null, calendar_sync_state = 'not_required', calendar_previous_event_id = null where id = $1`, [fx.jobId]);
    assert.equal(await viewTotal("attention"), 0, "nothing else about this job needs anybody");
    assert.equal((await jobTotals(ALL, NOW))!.attention, 0);
    await q(`insert into outbound_email (job_id, kind, recipient, idempotency_key, state) values ($1, 'tenant-scheduling-invitation', 'x@fixture.example.invalid', 'owner-failed', 'failed')`, [fx.jobId]);
    const listed = await viewTotal("attention");
    assert.equal(listed, 1);
    assert.equal((await jobTotals(ALL, NOW))!.attention, listed);
    assert.equal((await readOverview(ALL, NOW))!.attention!.total, listed);
  });

  test("a record sent back to the engineer is not one to review", async () => {
    const before = await viewTotal("certificate_review");
    assert.equal(before, 1);
    await q(`update document set returned_at = now(), returned_by = $2, return_reason = 'Fixture' where job_id = $1 and kind = 'certificate'`, [fx.jobId, fx.adminUserId]);
    assert.equal(await viewTotal("certificate_review"), 0);
    assert.equal((await readOverview(ALL, NOW))!.certificatesToReview, 0);
  });

  test("the schedule is the next seven London days, without cancelled visits", async () => {
    await booking("2026-12-15T09:00:00Z");
    await booking("2026-12-21T09:00:00Z");
    await booking("2026-12-22T09:00:00Z");
    const gone = await booking("2026-12-16T09:00:00Z");
    await q(`update job set lifecycle_status = 'cancelled' where id = $1`, [gone.jobId]);
    const starts = (await readOverview(ALL, NOW))!.schedule!.map((s) => s.start.toISOString().slice(0, 10));
    assert.deepEqual(starts.filter((d) => d !== undefined && d >= "2026-12-15"), ["2026-12-15", "2026-12-21"]);
  });
});

describe("unavailable is not nought", () => {
  test("with a table that cannot be read, that block is null and the others stand", async () => {
    await q(`alter table payment rename to payment_hidden`);
    try {
      const o = (await readOverview(ALL, NOW))!;
      assert.equal(o.money, null);
      assert.notEqual(o.values, null);
      assert.notEqual(o.schedule, null);
    } finally {
      await q(`alter table payment_hidden rename to payment`);
    }
  });
  test("any scope but the whole office gets nothing", async () => {
    assert.equal(await readOverview({ kind: "organisation", organisationId: fx.organisationId } as never, NOW), null);
    assert.equal(await readOverview({ kind: "assigned", engineerId: fx.engineerUserId } as never, NOW), null);
  });
});

describe("arranging a visit", () => {
  async function request(tenant: { phone?: string; email?: string } | null, access?: Record<string, unknown>) {
    n += 1;
    const [p] = await q<{ id: string }>(`insert into property (agent_organisation_id, customer_id, house_or_name, street, postcode) values ($1, $2, $3, 'Agency Street', 'WV1 1AA') returning id`, [fx.organisationId, fx.landlordId, String(n)]);
    if (tenant) await q(`insert into tenancy (property_id, name, phone, email) values ($1, 'Fixture Tenant', $2, $3)`, [p.id, tenant.phone ?? null, tenant.email ?? null]);
    const made = await createAgentJob(fx.organisationId, { propertyId: p.id, productId: "cp12", applianceCount: 1, requestedAsap: true, completeByDate: null, notes: null, submissionKey: `own-${n}`, access: access as never }, fx.agentUserId);
    assert.ok(made.status === "created", JSON.stringify(made));
    return made.jobId;
  }
  const SAFE = { occupancy: "vacant", method: "key_safe", safeLocation: "Synthetic grey box", safeCode: "90210", accessHours: "Any weekday" };

  test("each access choice becomes the office's next step, and no key-safe detail is in the list", async () => {
    const phone = await request({ phone: "07700 900222" });
    const safe = await request(null, SAFE);
    const keys = await request(null, { occupancy: "vacant", method: "collect_keys", contactName: "Desk", contactPhone: "07700 900333", collectionAddress: "1 Fixture Way", collectionHours: "Weekdays 9 to 5", returnInstructions: "Back to the desk" });
    const rows = (await listToArrange(ALL))!;
    const code = (id: string) => rows.find((r) => r.jobId === id)?.step.code;
    assert.deepEqual([code(phone), code(safe), code(keys)], ["phone_tenant", "book_visit", "confirm_collection"]);
    assert.ok(!/90210|grey box/i.test(JSON.stringify(rows)));
    assert.ok(!/90210|grey box/i.test(JSON.stringify([...(await jobFacts([safe]))!.values(), await readOverview(ALL, NOW)])));
  });

  test("the list keeps to its scope", async () => {
    const id = await request({ phone: "07700 900222" });
    const rival = { kind: "organisation", organisationId: fx.otherOrganisationId } as never;
    assert.ok(!(await listToArrange(rival))!.some((r) => r.jobId === id));
    assert.equal(await arrangeStepFor(rival, id), null);
  });

  test("a call is recorded once, says only how it went, and sends nothing", async () => {
    const id = await request({ phone: "07700 900222" });
    const queued = (await q(`select id from outbound_email`)).length;
    assert.deepEqual(await logTenantContact({ session: session(), jobId: id, outcome: "no_answer" }), { ok: true, repeated: false });
    assert.deepEqual(await logTenantContact({ session: session(), jobId: id, outcome: "no_answer" }), { ok: true, repeated: true });
    const log = await q<{ detail: unknown }>(`select detail from activity where job_id = $1 and kind = 'tenant.contact_logged'`, [id]);
    assert.deepEqual(log.map((l) => l.detail), [{ outcome: "no_answer" }]);
    assert.equal((await q(`select id from outbound_email`)).length, queued);
    assert.equal((await arrangeStepFor(ALL, id))!.lastContact, "no_answer");
  });

  test("free text, an unknown job, a job with its own way in and a finished job are refused", async () => {
    const phone = await request({ phone: "07700 900222" });
    const safe = await request(null, SAFE);
    for (const [jobId, outcome] of [[phone, "code is 90210"], ["not-a-job", "no_answer"], [safe, "no_answer"]] as const)
      assert.equal((await logTenantContact({ session: session(), jobId, outcome })).ok, false);
    await q(`update job set lifecycle_status = 'completed' where id = $1`, [phone]);
    assert.equal((await logTenantContact({ session: session(), jobId: phone, outcome: "no_answer" })).ok, false);
  });

  test("an engineer or an agency user cannot record a call, even on their own job", async () => {
    const id = await request({ phone: "07700 900222" });
    await q(`update job set assigned_engineer_id = $2 where id = $1`, [id, fx.engineerUserId]);
    const callers = [
      session("engineer", fx.engineerUserId, { kind: "assigned", engineerId: fx.engineerUserId }),
      session("agent_owner", fx.agentUserId, { kind: "organisation", organisationId: fx.organisationId }),
      session("agent_member", fx.otherAgentUserId, { kind: "organisation", organisationId: fx.otherOrganisationId }),
    ];
    for (const caller of callers) await assert.rejects(logTenantContact({ session: caller, jobId: id, outcome: "no_answer" }));
    assert.equal((await q(`select id from activity where kind = 'tenant.contact_logged'`)).length, 0);
  });
});

describe("website bookings against recorded jobs", () => {
  const event = (id: string, start: string, price = "£45 total (£45 base)", service = "Gas Safety Certificate (CP12)") => ({
    id, status: "confirmed", start: new Date(start), end: null, createdAt: new Date("2026-12-01T09:00:00Z"),
    description: `Service: ${service}\n\nCustomer: Synthetic Person\nPhone: +447700900000\nEmail: s@fixture.example.invalid\n\nProperty: 1 Private Road, WV9 9ZZ\n\nPrice: ${price}\n\nBooking source: website`,
  });

  test("identity decides, price and date alone never do, and nothing is written", async () => {
    const known = await booking("2026-12-20T10:00:00Z");
    const recorded = async () => (await q<Record<string, never>>(`select j.id, j.reference, j.calendar_event_id as "calendarEventId", j.calendar_previous_event_id as "calendarPreviousEventId", j.appointment_start as "appointmentStart", j.price_total_pence as "pricePence", j.product_id as "productId", p.postcode from job j left join property p on p.id = j.property_id`)) as never;
    const count = async () => (await q<{ n: string }>(`select (select count(*) from job) || '/' || (select count(*) from customer) || '/' || (select count(*) from activity) || '/' || (select count(*) from outbound_email) as n`))[0].n;
    const before = await count();
    const plan = planWebsiteBookings([event(known.eventId, "2026-12-20T10:00:00Z"), event("bscjstranger1", "2026-12-20T10:00:00Z")].map((e) => readWebsiteBooking(e as never)), await recorded());
    const decision = (id: string) => plan.find((p) => p.booking.eventId === id)!;
    assert.equal(decision(known.eventId).decision, "recorded");
    assert.equal(decision(known.eventId).jobId, known.jobId);
    assert.notEqual(decision("bscjstranger1").decision, "recorded");
    assert.equal(await count(), before);
  });

  test("the overview lists only coming website visits that no job stands for", async () => {
    const plan = planWebsiteBookings([event("bscjsoon1", "2026-12-16T10:00:00Z"), event("bscjpast1", "2026-12-14T10:00:00Z"), event("bscjlater1", "2026-12-30T10:00:00Z"), event("bscjtoday1", "2026-12-15T11:00:00Z")].map((e) => readWebsiteBooking(e as never)), []);
    assert.deepEqual(upcomingUnrecorded(plan, NOW, 7).map((r) => r.booking.eventId), ["bscjtoday1", "bscjsoon1"]);
    assert.deepEqual(upcomingUnrecorded(plan.map((r) => ({ ...r, decision: "recorded" as const })), NOW, 7), []);
    assert.deepEqual(upcomingUnrecorded(plan.map((r) => ({ ...r, decision: "cancelled" as const })), NOW, 7), []);
  });

  test("a prepared booking is accepted by the normal recording code once, with no message, invoice or certificate", async () => {
    const { prepareWebsiteBooking } = await import("../../src/lib/ops/website-booking-prepare");
    const source = { ...event("bscjprepared1", "2026-10-14T09:00:00Z"), end: new Date("2026-10-14T09:45:00Z") };
    source.description = source.description.replace("Email:", "Customer type: Homeowner\nEmail:").replace("Price:", "Appliances: 1\nPrice:");
    const { draft } = prepareWebsiteBooking(planWebsiteBookings([readWebsiteBooking(source as never)], [])[0]!, NOW);
    assert.ok(draft);
    const made = (table: string) => q<{ n: number }>(`select count(*)::int as n from ${table}`).then((r) => r[0].n);
    const others = ["outbound_email", "invoice", "certificate", "payment"];
    const before = await Promise.all(others.map(made));
    const first = await persistWebsiteBooking(draft);
    assert.equal(first.status, "created");
    assert.equal((await persistWebsiteBooking(draft)).status, "exists");
    assert.deepEqual(await Promise.all(others.map(made)), before);
    const [job] = await q<{ reference: string; lifecycle_status: string; completed_at: null }>(`select reference, lifecycle_status, completed_at from job where calendar_event_id = 'bscjprepared1'`);
    assert.deepEqual([job.reference, job.lifecycle_status, job.completed_at], [bookingReference("bscjprepared1"), "scheduled", null], "a past date is not a finished visit");
  });
});
