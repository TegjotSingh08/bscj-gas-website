process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";
process.env.TZ = "UTC";

import { randomUUID } from "node:crypto";
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

/**
 * Further work, from found to agreed to done, against a real database.
 *
 * What these protect: only the engineer on the job records it, only that job's
 * agency answers, an answer is for the figure that was on screen and is given
 * once, a job never closes over something unsettled, and what is written to the
 * logs is the item and the decision, never anybody's words.
 */

const { setDbForTesting } = await import("../../src/lib/db/client");
const r = await import("../../src/lib/jobs/remedial-actions");
const { completeWork } = await import("../../src/lib/jobs/work-actions");
const { listJobs, jobTotals, getJob } = await import("../../src/lib/jobs/queries");
const { DEFAULT_FILTERS } = await import("../../src/lib/jobs/filters");
const { uploadRefusal } = await import("../../src/lib/documents/release");
const { NotPermittedError } = await import("../../src/lib/auth/roles");

let conn: Connection;
let second: Connection;
let fx: Fixture;
before(async () => {
  await start();
  conn = await connect();
  second = await connect();
});
after(async () => {
  setDbForTesting(null);
  await stop();
});
beforeEach(async () => {
  await reset(conn);
  fx = await seed(conn);
  setDbForTesting(conn.db as never);
  await q(`update job set assigned_engineer_id = $1, complete_by_date = null, calendar_sync_state = 'not_required' where id = $2`, [fx.engineerUserId, fx.jobId]);
});

const q = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => conn.client.query(sql, params).then((x) => x.rows as T[]);
const session = (role: string, id: string, scope: unknown) => ({ user: { id, email: `${role}@fixture.example.invalid`, role }, scope }) as never;
const admin = () => session("admin", fx.adminUserId, { kind: "all" });
const engineer = (id = fx.engineerUserId) => session("engineer", id, { kind: "assigned", userId: id });
const agent = (role = "agent_owner") => session(role, fx.agentUserId, { kind: "organisation", organisationId: fx.organisationId });
const rival = () => session("agent_owner", fx.otherAgentUserId, { kind: "organisation", organisationId: fx.otherOrganisationId });

const WORDS = "Flexi hose worn SECRETWORDS";
const NOTES = "Tenant said it drips SECRETNOTES";
const REASON = "Landlord has own plumber SECRETREASON";

const record = (over: Record<string, unknown> = {}) =>
  r.recordRemedial({ session: engineer(), jobId: fx.jobId, itemId: randomUUID(), description: WORDS, notes: NOTES, outcome: "further_work", ...over } as never);
const row = async (id: string) => (await q<{ status: string; estimated_cost_pence: number | null; approved_by: string | null; approved_at: Date | null; declined_reason: string | null; completed_on_visit: boolean; authority_pence: number; notes: string | null }>(`select * from remedial where id = $1`, [id]))[0]!;
const status = async () => (await q<{ s: string }>(`select lifecycle_status::text s from job where id = $1`, [fx.jobId]))[0]!.s;
const count = async () => Number((await q<{ n: string }>(`select count(*) n from remedial`))[0]!.n);
const ok = (result: { ok: boolean }) => assert.ok(result.ok, JSON.stringify(result));
const refused = (result: { ok: boolean; error?: string }, pattern: RegExp) => {
  assert.equal(result.ok, false, JSON.stringify(result));
  assert.match(result.error ?? "", pattern);
};

async function found(): Promise<string> {
  const id = randomUUID();
  ok(await record({ itemId: id }));
  return id;
}
async function asked(pounds = "120"): Promise<string> {
  const id = await found();
  ok(await r.setRemedialEstimate({ session: admin(), remedialId: id, pounds }));
  ok(await r.askAgency({ session: admin(), remedialId: id, shownPence: String(Number(pounds) * 100) }));
  return id;
}
const answer = (id: string, over: Record<string, unknown> = {}) => r.answerAsAgency({ session: agent(), remedialId: id, decision: "approved", shownPence: "12000", ...over } as never);
async function makePrivate() {
  await q(`update job set agent_organisation_id = null where id = $1`, [fx.jobId]);
}

describe("the whole loop", () => {
  test("found, priced, asked, approved, done, and the job completes", async () => {
    const id = await found();
    assert.equal(await status(), "remedial_required");
    assert.equal(uploadRefusal(await status()), null, "the gas safety record can still be sent in");
    refused(await completeWork({ session: engineer(), jobId: fx.jobId }), /not settled/);

    assert.deepEqual(await r.agencyRemedials(fx.organisationId, fx.jobId), [], "the agency sees nothing before it is asked");
    refused(await answer(id), /could not be found/);
    refused(await r.askAgency({ session: admin(), remedialId: id, shownPence: "" }), /Enter an estimate/);
    ok(await r.setRemedialEstimate({ session: admin(), remedialId: id, pounds: "£120.00" }));
    ok(await r.askAgency({ session: admin(), remedialId: id, shownPence: "12000" }));

    const waiting = (await r.agencyAwaitingAnswer(fx.organisationId))!;
    assert.deepEqual(waiting.map((w) => [w.id, w.estimatedCostPence, w.jobId]), [[id, 12000, fx.jobId]]);
    const [seen] = (await r.agencyRemedials(fx.organisationId, fx.jobId))!;
    assert.equal(seen!.state, "awaiting");
    assert.equal("notes" in seen!, false, "the engineer's notes are the office's");

    ok(await answer(id));
    const approved = await row(id);
    assert.equal(approved.status, "approved");
    assert.equal(approved.approved_by, fx.agentUserId);
    assert.ok(approved.approved_at);
    assert.deepEqual(await r.agencyAwaitingAnswer(fx.organisationId), []);
    refused(await completeWork({ session: engineer(), jobId: fx.jobId }), /not settled/);

    ok(await r.markRemedialDone({ session: admin(), remedialId: id }));
    assert.equal((await row(id)).status, "completed");
    assert.equal(await status(), "remedial_required", "the office settling an item does not finish the engineer's job");
    assert.equal((await r.engineerFollowUps(fx.engineerUserId))![0]!.hasOpen, false);
    ok(await completeWork({ session: engineer(), jobId: fx.jobId }));
    assert.equal(await status(), "completed");

    assert.equal((await q(`select 1 from job`)).length, 1, "no follow-up job");
    assert.equal((await q(`select 1 from invoice`)).length, 0, "no invoice");
    assert.equal((await q(`select 1 from outbound_email`)).length, 0, "nothing sent");
  });

  test("a decline needs a reason, is kept, and lets the job close", async () => {
    const id = await asked();
    refused(await answer(id, { decision: "declined", reason: "  " }), /reason/i);
    assert.equal((await row(id)).status, "awaiting_approval");
    ok(await answer(id, { decision: "declined", reason: REASON }));
    assert.equal((await row(id)).declined_reason, REASON);
    ok(await completeWork({ session: engineer(), jobId: fx.jobId }));
  });

  test("a job with nothing found completes as it always did", async () => {
    ok(await completeWork({ session: engineer(), jobId: fx.jobId, notes: "Fine." }));
    refused(await completeWork({ session: engineer(), jobId: fx.jobId }), /already/i);
  });

  test("logs name the item and the decision, never anybody's words", async () => {
    const id = await asked();
    ok(await answer(id, { decision: "declined", reason: REASON }));
    const activity = await q<{ kind: string; detail: Record<string, unknown> }>(`select kind, detail from activity where kind like 'remedial.%' order by created_at`);
    assert.deepEqual(activity.map((a) => a.kind), ["remedial.recorded", "remedial.estimated", "remedial.asked", "remedial.declined"]);
    assert.ok(activity.every((a) => a.detail.item === 1 && a.detail.remedialId === id));
    const audits = await q(`select kind, detail from audit_event where kind like 'remedial.%'`);
    assert.equal(audits.length, 4);
    assert.doesNotMatch(JSON.stringify([activity, audits]), /SECRET/);
  });
});

describe("the engineer", () => {
  test("only the one on the job, and only once the visit has started", async () => {
    refused(await record({ session: engineer(fx.otherEngineerUserId) }), /could not be found/);
    refused(await record({ session: admin() }), /somebody else/); // An administrator acts as themselves.
    await assert.rejects(record({ session: agent() }), NotPermittedError);
    for (const s of ["engineer_assigned", "completed", "cancelled"]) {
      await q(`update job set lifecycle_status = $1 where id = $2`, [s, fx.jobId]);
      assert.equal((await record()).ok, false, s);
    }
    assert.equal(await count(), 0);
    assert.equal(await r.engineerRemedials({ kind: "assigned", userId: fx.otherEngineerUserId }, fx.jobId), null);
  });

  test("pressing twice records one item, at once or one after the other", async () => {
    const itemId = randomUUID();
    ok(await record({ itemId }));
    ok(await record({ itemId }));
    const other = randomUUID();
    const both = await race(() => record({ itemId: other }), () => record({ itemId: other }));
    both.forEach(ok);
    assert.equal(await count(), 2);
    ok(await record());
    assert.equal(await count(), 3, "a second fault on the same visit is its own item");
  });

  test("done on the visit only where the agency allows it, and the job stays on site", async () => {
    refused(await record({ outcome: "done_on_visit" }), /without asking/);
    await q(`update agent_organisation set remedial_authority_pence = 5000 where id = $1`, [fx.organisationId]);
    await q(`update job set remedial_authority_pence = 0 where id = $1`, [fx.jobId]);
    refused(await record({ outcome: "done_on_visit" }), /without asking/);
    assert.equal((await r.engineerRemedials({ kind: "assigned", userId: fx.engineerUserId }, fx.jobId))!.mayDoOnVisit, false);
    await q(`update job set remedial_authority_pence = null where id = $1`, [fx.jobId]);

    const id = randomUUID();
    ok(await record({ itemId: id, outcome: "done_on_visit" }));
    const saved = await row(id);
    assert.deepEqual([saved.status, saved.completed_on_visit, saved.authority_pence], ["completed", true, 5000]);
    assert.equal(await status(), "in_progress");
    const view = (await r.engineerRemedials({ kind: "assigned", userId: fx.engineerUserId }, fx.jobId))!;
    assert.doesNotMatch(JSON.stringify(view), /pence|5000/i, "no amount reaches an engineer");
    ok(await completeWork({ session: engineer(), jobId: fx.jobId }));
    ok(await r.setRemedialEstimate({ session: admin(), remedialId: id, pounds: "40" }));
    assert.equal((await r.agencyRemedials(fx.organisationId, fx.jobId))![0]!.estimatedCostPence, 4000);
  });

  test("an unknown choice or no words is refused", async () => {
    refused(await record({ outcome: "approved" }), /Choose/);
    refused(await record({ description: " " }), /what you found/);
    refused(await record({ itemId: "1" }), /Reload/);
    assert.equal(await status(), "in_progress");
  });
});

describe("the agency", () => {
  test("another agency finds nothing and changes nothing", async () => {
    const id = await asked();
    refused(await answer(id, { session: rival() }), /could not be found/);
    assert.deepEqual(await r.agencyRemedials(fx.otherOrganisationId, fx.jobId), []);
    assert.deepEqual(await r.agencyAwaitingAnswer(fx.otherOrganisationId), []);
    assert.equal((await row(id)).status, "awaiting_approval");
  });

  test("either agency role may answer; BSCJ and engineers may not answer for it", async () => {
    const id = await asked();
    refused(await answer(id, { session: admin() }), /could not be found/);
    await assert.rejects(answer(id, { session: engineer() }), NotPermittedError);
    ok(await answer(id, { session: agent("agent_member") }));
  });

  test("the agency cannot use the office's steps", async () => {
    const id = await asked();
    await assert.rejects(r.setRemedialEstimate({ session: agent(), remedialId: id, pounds: "1" }), NotPermittedError);
    await assert.rejects(r.markRemedialDone({ session: agent(), remedialId: id }), NotPermittedError);
    await assert.rejects(r.withdrawRemedial({ session: engineer(), remedialId: id }), NotPermittedError);
    assert.equal(await r.officeRemedials({ kind: "organisation", organisationId: fx.organisationId }, fx.jobId), null);
  });

  test("a stale figure is refused either way and the new one is shown", async () => {
    const id = await asked();
    ok(await r.setRemedialEstimate({ session: admin(), remedialId: id, pounds: "150" }));
    refused(await answer(id), /£150\.00/);
    refused(await answer(id, { decision: "declined", reason: REASON }), /£150\.00/);
    refused(await answer(id, { shownPence: "" }), /£150\.00/);
    assert.equal((await row(id)).status, "awaiting_approval");
    ok(await answer(id, { shownPence: "15000" }));
  });

  test("an answer is given once", async () => {
    const id = await asked();
    ok(await answer(id));
    const first = await row(id);
    ok(await answer(id));
    refused(await answer(id, { decision: "declined", reason: REASON }), /already been approved/);
    refused(await r.setRemedialEstimate({ session: admin(), remedialId: id, pounds: "90" }), /already been answered/);
    assert.deepEqual(await row(id), first);
  });

  test("approve and decline at the same moment leave one answer", async () => {
    const id = await asked();
    const results = await race(() => answer(id), () => answer(id, { decision: "declined", reason: REASON }));
    assert.equal(results.filter((x) => x.ok).length, 1, JSON.stringify(results));
    const saved = await row(id);
    assert.equal(saved.declined_reason === null, saved.status === "approved");
  });

  test("a withdrawn item can no longer be answered", async () => {
    const id = await asked();
    ok(await r.withdrawRemedial({ session: admin(), remedialId: id }));
    refused(await answer(id), /withdrawn/);
    assert.deepEqual(await r.agencyRemedials(fx.organisationId, fx.jobId), []);
    ok(await completeWork({ session: engineer(), jobId: fx.jobId }));
  });
});

describe("the office", () => {
  test("asking is at the figure on screen", async () => {
    const id = await found();
    ok(await r.setRemedialEstimate({ session: admin(), remedialId: id, pounds: "120" }));
    ok(await r.setRemedialEstimate({ session: admin(), remedialId: id, pounds: "130" }));
    refused(await r.askAgency({ session: admin(), remedialId: id, shownPence: "12000" }), /£130\.00/);
    refused(await r.markRemedialDone({ session: admin(), remedialId: id }), /Only approved/);
  });

  test("asking again adds an item and leaves the answer alone", async () => {
    const id = await asked();
    ok(await answer(id, { decision: "declined", reason: REASON }));
    ok(await r.askAgain({ session: admin(), remedialId: id, pounds: "80" }));
    refused(await r.askAgain({ session: admin(), remedialId: id, pounds: "70" }), /already been asked again/);
    const items = (await r.officeRemedials({ kind: "all" }, fx.jobId))!;
    assert.deepEqual(items.map((i) => [i.state, i.estimatedCostPence, i.askedAgain]), [["declined", 12000, true], ["awaiting", 8000, false]]);
    assert.equal(items[0]!.declinedReason, REASON);
    refused(await completeWork({ session: engineer(), jobId: fx.jobId }), /not settled/);
  });

  test("a new figure on approved work withdraws the old approval, so there is never a second live one", async () => {
    const id = await asked();
    ok(await answer(id));
    refused(await r.askAgain({ session: admin(), remedialId: id, pounds: "120" }), /already approved/);
    ok(await r.askAgain({ session: admin(), remedialId: id, pounds: "160" }));
    refused(await r.markRemedialDone({ session: admin(), remedialId: id }), /Only approved/);
    const items = (await r.officeRemedials({ kind: "all" }, fx.jobId))!;
    assert.deepEqual(items.map((i) => i.state), ["withdrawn", "awaiting"]);
    assert.ok(items[0]!.answeredAt, "when it was approved is kept");
  });

  test("a finished job is closed to all of it", async () => {
    const id = await asked();
    ok(await answer(id, { decision: "declined", reason: REASON }));
    ok(await completeWork({ session: engineer(), jobId: fx.jobId }));
    refused(await r.askAgain({ session: admin(), remedialId: id, pounds: "80" }), /finished/);
    refused(await record(), /finished/);
  });

  test("finishing the job and asking again at once never leaves an open question on a finished job", async () => {
    const id = await asked();
    ok(await answer(id, { decision: "declined", reason: REASON }));
    await race(() => completeWork({ session: engineer(), jobId: fx.jobId }), () => r.askAgain({ session: admin(), remedialId: id, pounds: "80" }));
    const open = (await r.hasOpenRemedial(fx.jobId))!;
    assert.equal(open, (await status()) !== "completed");
  });
});

describe("a private customer", () => {
  const customer = (id: string, over: Record<string, unknown> = {}) =>
    r.recordCustomerAnswer({ session: admin(), remedialId: id, decision: "approved", shownPence: "9000", answeredBy: "Ada Fixture", answeredOn: "2026-01-05", ...over } as never);

  test("the office records who answered and when; there is no agency to ask", async () => {
    await makePrivate();
    const id = await found();
    refused(await customer(id), /Enter an estimate/);
    ok(await r.setRemedialEstimate({ session: admin(), remedialId: id, pounds: "90" }));
    refused(await r.askAgency({ session: admin(), remedialId: id, shownPence: "9000" }), /private/);
    refused(await customer(id, { answeredBy: "" }), /who gave/);
    refused(await customer(id, { answeredOn: "2999-01-01" }), /future/);
    refused(await customer(id, { shownPence: "8000" }), /£90\.00/);
    ok(await customer(id));
    const saved = await row(id);
    assert.deepEqual([saved.status, saved.approved_by], ["approved", fx.adminUserId]);
    assert.equal(saved.notes, `${NOTES}\nCustomer’s answer given by Ada Fixture on 05/01/2026.`);
    assert.doesNotMatch(JSON.stringify(await q(`select detail from activity where kind like 'remedial.%'`)), /Ada/);
    refused(await customer(id, { decision: "declined", reason: "x" }), /already been approved/);
    assert.equal((await row(id)).notes, saved.notes);

    ok(await r.askAgain({ session: admin(), remedialId: id, pounds: "95" }));
    const items = (await r.officeRemedials({ kind: "all" }, fx.jobId))!;
    assert.deepEqual([items[1]!.state, items[1]!.notes], ["to_ask", null], "the earlier answer does not follow the new question");
  });

  test("an agency's answer is the agency's to give", async () => {
    const id = await asked("90");
    refused(await customer(id), /agency answers in its own portal/);
  });

  test("a private job never offers done on the visit, whatever its figure says", async () => {
    await makePrivate();
    await q(`update job set remedial_authority_pence = 9000 where id = $1`, [fx.jobId]);
    refused(await record({ outcome: "done_on_visit" }), /without asking/);
  });
});

describe("what needs somebody", () => {
  const ALL = { kind: "all" } as never;
  const reasons = async () => {
    const listed = (await listJobs(ALL, { ...DEFAULT_FILTERS, view: "attention" as never }))!;
    assert.equal((await jobTotals(ALL))!.attention, listed.total, "the count is the list");
    const job = (await getJob(ALL, fx.jobId))!;
    if (listed.total) assert.deepEqual(listed.rows[0]!.attention, job.attention);
    assert.equal(listed.total, job.attention.length > 0 ? 1 : 0);
    return job.attention;
  };

  test("the cue follows the item and stops when it is answered", async () => {
    assert.deepEqual(await reasons(), []);
    const id = await found();
    assert.deepEqual(await reasons(), ["remedial_not_asked"]);
    ok(await r.setRemedialEstimate({ session: admin(), remedialId: id, pounds: "120" }));
    ok(await r.askAgency({ session: admin(), remedialId: id, shownPence: "12000" }));
    assert.deepEqual(await reasons(), ["remedial_awaiting_approval"]);
    ok(await answer(id));
    assert.deepEqual(await reasons(), []);
  });
});

/**
 * Two calls on two real connections. Each call takes its handle synchronously at
 * the start and makes its conditional write on it, so swapping the handle between
 * them gives each write its own.
 */
async function race<A, B>(a: () => Promise<A>, b: () => Promise<B>): Promise<[A, B]> {
  setDbForTesting(conn.db as never);
  const first = a();
  setDbForTesting(second.db as never);
  const other = b();
  try {
    return await Promise.all([first, other]);
  } finally {
    setDbForTesting(conn.db as never);
  }
}
