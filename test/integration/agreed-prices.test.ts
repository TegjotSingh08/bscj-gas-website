process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";
process.env.TZ = "UTC";

import { test, describe, before, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";
import type { ProductId } from "../../src/lib/booking/products";

/**
 * Agreed prices against a real database, through the office's own actions.
 *
 * What these protect: the screen, the agency's quote, the job and the invoice
 * all carry one figure; a booked job never moves; an agreement that has been
 * active cannot be edited, deleted or doubled up; and only the office can do
 * any of it. Every price is made up.
 *
 * Only the cookie is faked. The guard that runs is the real one, reading the
 * role from the database.
 */

let signedIn: string | null = null;
mock.module("@/auth", { namedExports: { auth: async () => (signedIn ? { user: { id: signedIn, sessionVersion: 0 } } : null) } });
mock.module("next/cache", { namedExports: { revalidatePath: () => undefined } });

const { setDbForTesting } = await import("../../src/lib/db/client");
const { createAgentJob, quoteAgentJob } = await import("../../src/lib/jobs/create-agent-job");
const invoicesLib = await import("../../src/lib/invoices/invoices");
const { activateDraft, pricesFromStart, readAgencyPricing } = await import("../../src/lib/pricing/agreement-admin");
const { bandField, priceField } = await import("../../src/lib/pricing/agreement-model");
const actions = await import("../../src/app/admin/organisations/[id]/prices/actions");

let conn: Connection;
let fx: Fixture;
before(async () => {
  await start();
  conn = await connect();
  setDbForTesting(conn.db as never);
});
after(async () => {
  mock.timers.reset();
  setDbForTesting(null);
  await stop();
});
beforeEach(async () => {
  mock.timers.reset();
  await reset(conn);
  fx = await seed(conn);
  setDbForTesting(conn.db as never);
  signedIn = fx.adminUserId;
  on("2026-12-15");
});

/** Moves the clock to midday on a day. */
function on(day: string, time = "12:00:00Z") {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: new Date(`${day}T${time}`) });
}
const q = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => conn.client.query(sql, params).then((r) => r.rows as T[]);
type Action = (previous: object, form: FormData) => Promise<{ error?: string; message?: string; errors?: Record<string, string> }>;

/** Runs an action, reading a redirect as success. */
async function run(action: Action, fields: Record<string, string>) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  try {
    return { ...(await action({}, form)), to: null };
  } catch (error) {
    // How the test resolver's stand-in for next/navigation says where it went.
    const to = /^NEXT_REDIRECT (\S+)$/.exec((error as Error).message)?.[1];
    if (!to) throw error;
    return { error: undefined, message: undefined, errors: undefined, to };
  }
}
const flat = (pounds: string, product = "cp12") => ({ [priceField(product)]: pounds });
const band = (row: number, from: string, to: string, price: string) => ({ [bandField("cp12", row, "from")]: from, [bandField("cp12", row, "to")]: to, [bandField("cp12", row, "price")]: price });

async function draft(fields: Record<string, string>, org = fx.organisationId, id: string = randomUUID()) {
  const r = await run(actions.saveDraftAction, { organisationId: org, agreementId: id, version: "", name: "Fixture prices", effectiveFrom: "2026-12-15", ...fields });
  return { id, ...r };
}
const pricing = async (org = fx.organisationId) => {
  const p = await readAgencyPricing(org);
  assert.ok(p && p !== "not_found");
  return p;
};
const seen = async (id: string, org = fx.organisationId) => (await pricing(org)).agreements.find((a) => a.id === id)!;
const activate = async (id: string, version?: string, org = fx.organisationId) =>
  run(actions.activateAction, { organisationId: org, agreementId: id, checked: "yes", version: version ?? (await seen(id, org)).version });
async function live(fields: Record<string, string>) {
  const d = await draft(fields);
  assert.ok(d.to, JSON.stringify(d));
  const r = await activate(d.id);
  assert.equal(r.message, "These prices are now active.", JSON.stringify(r));
  return d.id;
}

let n = 0;
async function book(productId: ProductId = "cp12", applianceCount = 1, key = `agreed-${(n += 1)}`) {
  const [p] = await q<{ id: string }>(`insert into property (agent_organisation_id, customer_id, house_or_name, street, postcode) values ($1, $2, $3, 'Agency Street', 'WV1 1AA') returning id`, [fx.organisationId, fx.landlordId, randomUUID()]);
  await q(`insert into tenancy (property_id, name, phone) values ($1, 'Fixture Tenant', '07700 900222')`, [p.id]);
  const made = await createAgentJob(fx.organisationId, { propertyId: p.id, productId, applianceCount, requestedAsap: true, completeByDate: null, notes: null, submissionKey: key }, fx.agentUserId);
  assert.ok(made.status === "created", JSON.stringify(made));
  return made.jobId;
}
const priceOf = async (jobId: string) => {
  const [row] = await q<{ total: number; snap: { unitPricePence: number; source: string; agreementId: string | null; listPricePence: number; committedJobs: number | null } }>(`select price_total_pence as total, price_snapshot as snap from job where id = $1`, [jobId]);
  return row;
};
const audits = (kind: string) => q<{ detail: Record<string, unknown>; subject_id: string }>(`select detail, subject_id from audit_event where kind = $1`, [kind]);

/** The screen, the quote and a new job, for every service. They must never disagree. */
async function agreeEverywhere(label: string) {
  const { current } = await pricing();
  for (const p of current.prices) {
    const quote = await quoteAgentJob(fx.organisationId, p.productId, 1);
    const job = await priceOf(await book(p.productId));
    assert.equal(quote.totalPence, p.resolved.unitPricePence, `${label}: quote, ${p.productId}`);
    assert.equal(job.total, p.resolved.unitPricePence, `${label}: job, ${p.productId}`);
    assert.equal(job.snap.source, p.resolved.source, `${label}: source, ${p.productId}`);
  }
  return Object.fromEntries(current.prices.map((p) => [p.productId, p.resolved.unitPricePence]));
}

describe("one price for a service", () => {
  test("applies with no commitment, from the first day to the last, and the screen, the quote and the job agree", async () => {
    assert.deepEqual(await agreeEverywhere("no agreement"), { cp12: 4500, "boiler-service": 6000, "cp12-boiler-service": 9000 });
    const d = await draft({ effectiveFrom: "2026-12-20", effectiveTo: "2026-12-31", ...flat("41.23") });
    assert.equal(d.to, `/admin/organisations/${fx.organisationId}/prices/${d.id}`);
    on("2026-12-20");
    assert.equal((await agreeEverywhere("a draft changes nothing")).cp12, 4500);
    on("2026-12-15");
    await activate(d.id);
    assert.equal((await agreeEverywhere("before it starts")).cp12, 4500);
    // 23:30 on the 19th in London is still the 19th.
    on("2026-12-19", "23:30:00Z");
    assert.equal((await agreeEverywhere("the night before")).cp12, 4500);
    on("2026-12-20");
    assert.deepEqual(await agreeEverywhere("first day"), { cp12: 4123, "boiler-service": 6000, "cp12-boiler-service": 9000 });
    on("2026-12-31");
    assert.equal((await agreeEverywhere("last day")).cp12, 4123);
    on("2027-01-01");
    assert.equal((await agreeEverywhere("the day after")).cp12, 4500);
  });

  test("the first day is a London day in summer time too", async () => {
    on("2027-06-01");
    const d = await draft({ effectiveFrom: "2027-06-10", ...flat("41.23") });
    await activate(d.id);
    on("2027-06-09", "23:30:00Z"); // 00:30 on the 10th in London
    assert.equal((await agreeEverywhere("just after midnight")).cp12, 4123);
  });

  test("an agency's price is its own", async () => {
    await live(flat("41.23"));
    assert.equal((await pricing(fx.otherOrganisationId)).current.prices[0].resolved.unitPricePence, 4500);
    assert.equal((await quoteAgentJob(fx.otherOrganisationId, "cp12", 1)).totalPence, 4500);
  });

  test("extra appliances are added at the standard rate to the agreed price", async () => {
    await live({ ...flat("41.23"), ...flat("50", "boiler-service") });
    assert.equal((await priceOf(await book("cp12", 3))).total, 4123);
    assert.equal((await priceOf(await book("cp12", 5))).total, 4123 + 3000);
    assert.equal((await quoteAgentJob(fx.organisationId, "cp12", 5)).totalPence, 7123);
    assert.equal((await priceOf(await book("boiler-service", 5))).total, 5000);
  });
});

describe("prices by volume", () => {
  const bands = { ...band(0, "1", "9", "41"), ...band(1, "10", "20", "40") };

  test("still need a commitment for the month the job is booked in, and one inside the bands", async () => {
    await live(bands);
    assert.equal((await agreeEverywhere("no commitment")).cp12, 4500);
    assert.match((await pricing()).current.prices[0].reason!, /no commitment is recorded for December 2026/);
    const commit = (month: string, jobs: string) => run(actions.setCommitmentAction, { organisationId: fx.organisationId, month, jobs });
    assert.match((await commit("2027-01-01", "5")).message!, /saved/);
    assert.equal((await agreeEverywhere("next month's commitment")).cp12, 4500);
    await commit("2026-12-01", "5");
    assert.equal((await agreeEverywhere("in the first band")).cp12, 4100);
    await commit("2026-12-01", "12");
    assert.equal((await agreeEverywhere("in the second")).cp12, 4000);
    await commit("2026-12-01", "99");
    assert.equal((await agreeEverywhere("outside them")).cp12, 4500);
    await commit("2026-12-01", "99");
    const recorded = await audits("pricing.commitment_set");
    assert.deepEqual(recorded.map((a) => [a.detail.month, a.detail.previousJobs, a.detail.jobs]), [["2027-01-01", null, 5], ["2026-12-01", null, 5], ["2026-12-01", 5, 12], ["2026-12-01", 12, 99]], "a repeat is not a change");
    assert.equal((await q(`select 1 from volume_commitment`)).length, 2);
  });

  test("the check before activating uses the commitment for the month it starts in", async () => {
    const d = await draft({ ...bands, effectiveFrom: "2027-01-05" });
    await run(actions.setCommitmentAction, { organisationId: fx.organisationId, month: "2026-12-01", jobs: "12" });
    const preview = async () => {
      const p = await pricing();
      return pricesFromStart(p, p.agreements.find((a) => a.id === d.id)!)[0].resolved.unitPricePence;
    };
    assert.equal(await preview(), 4500);
    await run(actions.setCommitmentAction, { organisationId: fx.organisationId, month: "2027-01-01", jobs: "5" });
    assert.equal(await preview(), 4100);
    await activate(d.id);
    on("2027-01-05");
    assert.equal((await agreeEverywhere("as previewed")).cp12, 4100);
  });

  test("a gap, an overlap, a past month and a nonsense number are refused with nothing written", async () => {
    assert.match((await draft({ ...band(0, "1", "9", "41"), ...band(1, "11", "", "40") })).errors![priceField("cp12")], /gap/);
    assert.match((await draft({ ...band(0, "1", "10", "41"), ...band(1, "10", "", "40") })).errors![priceField("cp12")], /overlap/);
    assert.equal((await q(`select 1 from pricing_agreement`)).length, 0);
    for (const [month, jobs] of [["2026-11-01", "5"], ["2027-12-01", "5"], ["2026-12-02", "5"], ["2026-12-01", "-5"], ["2026-12-01", ""]]) {
      const r = await run(actions.setCommitmentAction, { organisationId: fx.organisationId, month, jobs });
      assert.ok(r.error ?? r.errors?.jobs, `${month} ${jobs}`);
    }
    assert.equal((await q(`select 1 from volume_commitment`)).length, 0);
  });
});

describe("a job already booked", () => {
  test("keeps its price through every later change, and its invoice bills that price", async () => {
    const atList = await book();
    const first = await live(flat("41.23"));
    const atFirst = await book("cp12", 4);
    const before = [await priceOf(atList), await priceOf(atFirst)];
    assert.equal(before[1].total, 4123 + 1500);
    assert.equal(before[1].snap.agreementId, first);

    assert.ok((await run(actions.stopNowAction, { organisationId: fx.organisationId, agreementId: first, checked: "yes" })).message);
    const second = await live(flat("30"));
    assert.equal((await priceOf(await book())).total, 3000, "a stopped agreement can be replaced the same day");
    assert.notEqual(first, second);
    assert.deepEqual([await priceOf(atList), await priceOf(atFirst)], before);

    const setting = (key: string, value: unknown) => q(`insert into business_setting (key, value) values ($1, $2::jsonb)`, [key, JSON.stringify(value)]);
    await setting("business.identity", { displayName: "FICTIONAL ISSUER LTD", legalName: "FICTIONAL ISSUER LTD", addressLines: ["1 Fixture Way"], postcode: "WV1 1AA", email: "fixture@fixture.example.invalid", footerText: "Fictional." });
    await setting("invoice.terms", { paymentTerms: "Fictional terms", paymentDueDays: 14, paymentInstructions: "Pay nobody." });
    await q(`update job set lifecycle_status = 'completed', completed_at = now() where id = $1`, [atFirst]);
    const session = { user: { id: fx.adminUserId, email: "admin@fixture.example.invalid", role: "admin" }, scope: { kind: "all" } } as never;
    const made = await invoicesLib.createInvoiceDraft({ session, jobId: atFirst });
    assert.ok(made.ok && made.invoiceId, JSON.stringify(made));
    const [invoice] = await q(`select subtotal_pence, quoted_total_pence from invoice where id = $1`, [made.invoiceId]);
    assert.deepEqual(invoice, { subtotal_pence: 5623, quoted_total_pence: 5623 });
    const lines = await q<{ total_pence: number }>(`select total_pence from invoice_line where invoice_id = $1 order by sort_order`, [made.invoiceId]);
    assert.deepEqual(lines.map((l) => l.total_pence), [4123, 1500]);
  });
});

describe("making a draft active", () => {
  test("needs the tick, and a second click changes and records nothing", async () => {
    const d = await draft(flat("41.23"));
    const { version } = await seen(d.id);
    assert.match((await run(actions.activateAction, { organisationId: fx.organisationId, agreementId: d.id, version })).error!, /Tick the box/);
    assert.equal((await seen(d.id)).state, "draft");
    await activate(d.id, version);
    assert.equal((await activate(d.id, version)).message, "Already active.");
    const recorded = await audits("pricing.agreement_activated");
    assert.equal(recorded.length, 1);
    assert.deepEqual(recorded[0].detail, { organisationId: fx.organisationId, effectiveFrom: "2026-12-15", effectiveTo: null, prices: [{ service: "cp12", fromJobs: 0, toJobs: null, pence: 4123 }] });
  });

  test("a page showing older prices cannot activate newer ones", async () => {
    const d = await draft(flat("41.23"));
    const { version } = await seen(d.id);
    const edit = { organisationId: fx.organisationId, agreementId: d.id, name: "Fixture prices", effectiveFrom: "2026-12-15" };
    assert.ok((await run(actions.saveDraftAction, { ...edit, version, ...flat("4.12") })).to);
    assert.match((await activate(d.id, version)).error!, /changed since you opened/);
    assert.match((await run(actions.saveDraftAction, { ...edit, version, ...flat("39") })).error!, /changed since you opened/, "nor overwrite them");
    assert.ok((await run(actions.saveDraftAction, { ...edit, version, ...flat("4.12") })).to, "but saving the same thing twice is not a clash");
    const now = await seen(d.id);
    assert.deepEqual([now.state, now.lines.map((l) => l.unitPricePence)], ["draft", [412]]);
    assert.equal((await audits("pricing.draft_changed")).length, 1);
  });

  test("two active agreements never share a day, but may follow on", async () => {
    const first = await live({ ...flat("41"), effectiveFrom: "2026-12-20" });
    const cases: [string, string | undefined, boolean][] = [["2026-12-15", undefined, false], ["2026-12-15", "2026-12-20", false], ["2027-03-01", undefined, false], ["2026-12-15", "2026-12-19", true]];
    for (const [from, to, allowed] of cases) {
      const d = await draft({ ...flat("40"), effectiveFrom: from, ...(to ? { effectiveTo: to } : {}) });
      const r = await activate(d.id);
      assert.equal(Boolean(r.message), allowed, `${from} to ${to}: ${JSON.stringify(r)}`);
      if (!allowed) assert.match(r.error!, /overlap/);
    }
    // Give the first a last day and the next can start the day after.
    assert.ok((await run(actions.setLastDayAction, { organisationId: fx.organisationId, agreementId: first, lastDay: "2027-01-31" })).message);
    const same = await draft({ ...flat("39"), effectiveFrom: "2027-01-31" });
    assert.match((await activate(same.id)).error!, /until 31 January 2027/);
    const next = await draft({ ...flat("39"), effectiveFrom: "2027-02-01" });
    assert.ok((await activate(next.id)).message);
    on("2027-01-31");
    assert.equal((await agreeEverywhere("last day of the first")).cp12, 4100);
    on("2027-02-01");
    assert.equal((await agreeEverywhere("first day of the next")).cp12, 3900);
    // Another agency's agreements are no obstacle.
    const theirs = await draft({ ...flat("38"), effectiveFrom: "2027-02-01" }, fx.otherOrganisationId);
    assert.ok((await activate(theirs.id, undefined, fx.otherOrganisationId)).message);
  });

  test("two people activating clashing drafts at the same moment: the second is refused", async () => {
    const a = await draft(flat("41"));
    const b = await draft(flat("40"));
    const { version } = await seen(b.id);
    const other = await connect();
    try {
      await other.client.query("begin");
      await other.client.query(`select id from agent_organisation where id = $1 for no key update`, [fx.organisationId]);
      await other.client.query(`update pricing_agreement set status = 'active' where id = $1`, [a.id]);
      // Reads the uncommitted world, finds no clash, and then has to queue.
      const second = activateDraft({ organisationId: fx.organisationId, agreementId: b.id, version });
      for (let waiting = 0; waiting === 0; ) {
        const { rows } = await other.client.query(`select count(*)::int as n from pg_locks where not granted`);
        waiting = rows[0].n;
      }
      await other.client.query("commit");
      const result = await second;
      assert.ok(result.status === "refused" && /overlap/.test(result.message), JSON.stringify(result));
    } finally {
      await other.close();
    }
    assert.equal((await q(`select 1 from pricing_agreement where status = 'active'`)).length, 1);
  });

  test("a draft whose first day has gone must be given a new one", async () => {
    const d = await draft({ ...flat("41"), effectiveFrom: "2026-12-16" });
    on("2026-12-17");
    assert.match((await activate(d.id)).error!, /start date has passed/);
    assert.equal((await seen(d.id)).state, "draft");
  });
});

describe("an agreement that has been active", () => {
  test("cannot be edited or deleted, even by a page opened when it was a draft", async () => {
    const d = await draft(flat("41"));
    const { version } = await seen(d.id);
    await activate(d.id, version);
    const ids = { organisationId: fx.organisationId, agreementId: d.id };
    assert.match((await run(actions.saveDraftAction, { ...ids, version, name: "Fixture prices", effectiveFrom: "2026-12-15", ...flat("1") })).error!, /has been active/);
    assert.match((await run(actions.deleteDraftAction, ids)).error!, /has been active/);
    await run(actions.stopNowAction, { ...ids, checked: "yes" });
    assert.match((await run(actions.deleteDraftAction, ids)).error!, /has been active/);
    assert.match((await activate(d.id)).error!, /has ended/, "nor brought back");
    assert.deepEqual((await seen(d.id)).lines.map((l) => l.unitPricePence), [4100]);
    assert.equal((await audits("pricing.draft_deleted")).length, 0);
  });

  test("ends on a day that can only be brought forward", async () => {
    const id = await live({ ...flat("41"), effectiveTo: "2027-01-31" });
    const end = (lastDay: string) => run(actions.setLastDayAction, { organisationId: fx.organisationId, agreementId: id, lastDay });
    for (const bad of ["2026-12-14", "2027-02-01", "", "2027-01-32"]) assert.ok((await end(bad)).error, bad);
    assert.equal((await seen(id)).effectiveTo, "2027-01-31");
    assert.ok((await end("2026-12-15")).message);
    assert.equal((await agreeEverywhere("its last day")).cp12, 4100);
    on("2026-12-16");
    assert.equal((await agreeEverywhere("after it")).cp12, 4500);
    assert.equal((await seen(id)).state, "ended");
    assert.ok((await end("2026-12-20")).error, "an ended one is not reopened");
  });

  test("one that has not started can be cancelled, and never applies", async () => {
    const id = await live({ ...flat("41"), effectiveFrom: "2026-12-20" });
    const stop = () => run(actions.stopNowAction, { organisationId: fx.organisationId, agreementId: id, checked: "yes" });
    await stop();
    await stop();
    assert.equal((await seen(id)).state, "cancelled");
    on("2026-12-20");
    assert.equal((await agreeEverywhere("cancelled")).cp12, 4500);
    assert.equal((await audits("pricing.agreement_stopped")).length, 1);
  });
});

describe("a draft", () => {
  test("submitted twice is one draft, and its id cannot be reused for something else", async () => {
    const id = randomUUID();
    assert.ok((await draft(flat("41"), fx.organisationId, id)).to);
    assert.ok((await draft(flat("41"), fx.organisationId, id)).to);
    assert.match((await draft(flat("40"), fx.organisationId, id)).error!, /already saved/);
    assert.ok((await draft(flat("41"), fx.otherOrganisationId, id)).error, "nor by another agency's page");
    assert.equal((await q(`select 1 from pricing_agreement`)).length, 1);
    assert.equal((await audits("pricing.draft_created")).length, 1);
  });

  test("can be deleted, with its prices", async () => {
    const d = await draft(flat("41"));
    assert.equal((await run(actions.deleteDraftAction, { organisationId: fx.organisationId, agreementId: d.id })).to, `/admin/organisations/${fx.organisationId}/prices`);
    assert.equal((await q(`select 1 from pricing_agreement_line`)).length, 0);
  });

  test("the security log has the prices, and never the name or the note", async () => {
    const d = await draft({ ...flat("41"), name: "Private Person deal", notes: "Ring Private Person on 07700 900111" });
    await activate(d.id);
    await run(actions.stopNowAction, { organisationId: fx.organisationId, agreementId: d.id, checked: "yes" });
    const all = JSON.stringify(await q(`select * from audit_event`));
    assert.ok(all.includes("4100"));
    assert.ok(!/Private Person|07700/.test(all));
    assert.ok(!/Private Person|07700/.test(JSON.stringify(await q(`select * from activity`))));
  });
});

describe("who can do it", () => {
  const everything = async (organisationId: string, agreementId: string, version: string) => [
    await run(actions.saveDraftAction, { organisationId, agreementId, version, name: "X", effectiveFrom: "2026-12-15", ...flat("1") }),
    await run(actions.activateAction, { organisationId, agreementId, version, checked: "yes" }),
    await run(actions.setLastDayAction, { organisationId, agreementId, lastDay: "2026-12-15" }),
    await run(actions.stopNowAction, { organisationId, agreementId, checked: "yes" }),
    await run(actions.deleteDraftAction, { organisationId, agreementId }),
  ];
  const state = () => q(`select a.id, a.status, a.name, a.effective_to, l.unit_price_pence from pricing_agreement a join pricing_agreement_line l on l.pricing_agreement_id = a.id order by a.id`);

  test("an agency, an engineer and nobody at all are turned away from every action", async () => {
    const d = await draft(flat("41"));
    const { version } = await seen(d.id);
    const before = await state();
    for (const who of [fx.agentUserId, fx.otherAgentUserId, fx.engineerUserId, null]) {
      signedIn = who;
      const results = [...(await everything(fx.organisationId, d.id, version)), await run(actions.setCommitmentAction, { organisationId: fx.organisationId, month: "2026-12-01", jobs: "5" }), await draft(flat("1"))];
      for (const r of results) assert.equal(r.to, "/admin/login", JSON.stringify(r));
    }
    assert.deepEqual(await state(), before);
    assert.equal((await q(`select 1 from volume_commitment`)).length, 0);
  });

  test("one agency's agreement cannot be touched through another's page", async () => {
    const mine = await draft(flat("41"));
    const { version } = await seen(mine.id);
    const before = await state();
    for (const r of await everything(fx.otherOrganisationId, mine.id, version)) assert.ok(r.error && !r.to, JSON.stringify(r));
    assert.deepEqual(await state(), before);
    assert.equal(await seen(mine.id, fx.otherOrganisationId), undefined);
  });

  test("an unknown agency is not found, and an unreadable table is unavailable, never list price", async () => {
    assert.equal(await readAgencyPricing(randomUUID()), "not_found");
    assert.equal(await readAgencyPricing("not-an-id"), "not_found");
    await q(`alter table volume_commitment rename to volume_commitment_hidden`);
    try {
      assert.equal(await readAgencyPricing(fx.organisationId), null);
    } finally {
      await q(`alter table volume_commitment_hidden rename to volume_commitment`);
    }
  });

  test("while the agreement cannot be read an agency's booking is refused, not made at the list price", async () => {
    await live(flat("39"));
    const before = await q(`select id from job`);
    await q(`alter table volume_commitment rename to volume_commitment_hidden`);
    try {
      await assert.rejects(book(), /failed/);
    } finally {
      await q(`alter table volume_commitment_hidden rename to volume_commitment`);
    }
    assert.equal((await q(`select id from job`)).length, before.length);
    assert.equal((await priceOf(await book())).total, 3900);
  });
});
