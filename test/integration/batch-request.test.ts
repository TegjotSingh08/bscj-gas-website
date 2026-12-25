process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";

import { test, describe, before, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

/**
 * Requesting work for several properties, driven through the real server action.
 *
 * Only the session is faked. What is protected: a second press never makes a
 * second job, a run that stopped part way is finished rather than repeated, a
 * price nobody saw is never booked, and another agency's property is neither
 * booked nor described.
 */

let org = "";
let userId = "";
let refuseSession: Error | null = null;
mock.module("@/lib/auth/session", {
  namedExports: {
    requireAgent: async () => {
      if (refuseSession) throw refuseSession;
      return { user: { id: userId, email: "agent@fixture.example.invalid", role: "agent_owner" }, organisationId: org };
    },
    requireCapability: () => undefined,
  },
});

const { setDbForTesting } = await import("../../src/lib/db/client");
const { createAgentJob } = await import("../../src/lib/jobs/create-agent-job");
const { loadBatchRows, propertiesWithOpenWork } = await import("../../src/lib/jobs/batch-service");
const { encodeRow } = await import("../../src/lib/jobs/batch-request");
const { requestBatchAction } = await import("../../src/app/(portal)/portal/compliance/request/actions");

let conn: Connection;
let second: Connection;
let fx: Fixture;
/** Two presses at once need two real connections: one cannot hold two transactions. */
const pressing = new AsyncLocalStorage<Connection>();
const byPress = new Proxy({}, {
  get(_target, name) {
    const db = (pressing.getStore() ?? conn).db as object;
    const value = Reflect.get(db, name);
    return typeof value === "function" ? value.bind(db) : value;
  },
});
before(async () => {
  await start();
  conn = await connect();
  second = await connect();
  setDbForTesting(conn.db as never);
});
after(async () => {
  setDbForTesting(null);
  await stop();
});
beforeEach(async () => {
  await reset(conn);
  fx = await seed(conn);
  org = fx.organisationId;
  userId = fx.agentUserId;
  refuseSession = null;
});

const q = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => conn.client.query(sql, params).then((r) => r.rows as T[]);
const count = async (table: string) => Number((await q<{ n: string }>(`select count(*)::text n from ${table}`))[0].n);

/** House numbers, clear of the seeded property's. */
let n = 100;
async function property(options: { org?: string; tenant?: { email?: string | null; phone?: string | null; channel?: string } | null; occupancy?: string } = {}) {
  n += 1;
  const owner = options.org ?? fx.organisationId;
  const [landlord] = await q<{ id: string }>(`insert into customer (agent_organisation_id, type, name) values ($1, 'landlord', $2) returning id`, [owner, `Landlord ${n}`]);
  const [p] = await q<{ id: string }>(
    `insert into property (agent_organisation_id, customer_id, house_or_name, street, postcode, occupancy_status) values ($1, $2, $3, 'Batch Street', 'WV1 1AA', $4) returning id`,
    [owner, landlord.id, String(n), options.occupancy ?? "occupied"],
  );
  const tenant = options.tenant === undefined ? { email: `t${n}@fixture.example.invalid` } : options.tenant;
  if (tenant) {
    await q(`insert into tenancy (property_id, name, email, phone, message_channel) values ($1, $2, $3, $4, $5)`, [p.id, `Tenant ${n}`, tenant.email ?? null, tenant.phone ?? null, tenant.channel ?? "email"]);
  }
  return p.id;
}

type Row = string | { id: string; appliances?: number; pence?: number };
function form(key: string, rows: Row[], extra: Record<string, string> = {}): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries({ batchKey: key, productId: "cp12", timing: "asap", ...extra })) data.set(name, value);
  for (const row of rows) {
    const r = typeof row === "string" ? { id: row } : row;
    data.append("row", encodeRow({ propertyId: r.id, applianceCount: r.appliances ?? 1, seenPence: r.pence ?? 4500 }));
  }
  return data;
}
const send = (key: string, rows: Row[], extra?: Record<string, string>) => requestBatchAction({ phase: "review" }, form(key, rows, extra));
const results = (state: Awaited<ReturnType<typeof send>>) => (state.outcomes ?? []).map((o) => o.result);

/** The ordinary database, with one job's transaction made to fail. */
function flaky(failBatchNumber: number) {
  let seen = 0;
  return new Proxy(conn.db as object, {
    get(target, name) {
      const value = Reflect.get(target, name);
      if (name === "batch") {
        return (...args: unknown[]) => {
          seen += 1;
          if (seen === failBatchNumber) throw new Error("fixture: connection lost");
          return (value as (...a: unknown[]) => unknown).apply(target, args);
        };
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/** The ordinary database, with something else happening straight after the first job is written. */
function afterFirstJob(then: () => Promise<unknown>) {
  let done = false;
  return new Proxy(conn.db as object, {
    get(target, name) {
      const value = Reflect.get(target, name);
      if (name === "batch") {
        return async (...args: unknown[]) => {
          const written = await (value as (...a: unknown[]) => Promise<unknown>).apply(target, args);
          if (!done) {
            done = true;
            await then();
          }
          return written;
        };
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

async function agreementAt(pence: number) {
  await q(`delete from pricing_agreement_line`);
  await q(`delete from pricing_agreement`);
  const [a] = await q<{ id: string }>(
    `insert into pricing_agreement (agent_organisation_id, name, status, effective_from) values ($1, 'Fixture', 'active', '2020-01-01') returning id`,
    [fx.organisationId],
  );
  await q(`insert into pricing_agreement_line (pricing_agreement_id, product_id, tier_min_jobs, unit_price_pence) values ($1, 'cp12', 1, $2)`, [a.id, pence]);
  await q(`insert into volume_commitment (agent_organisation_id, period_start, committed_jobs) values ($1, date_trunc('month', now() at time zone 'Europe/London')::date, 5) on conflict do nothing`, [fx.organisationId]);
}

describe("booking a batch", () => {
  test("each job is the job a single booking would have made", async () => {
    const [a, b, single] = [await property(), await property({ tenant: { phone: "07700900111" } }), await property()];
    const state = await send(randomUUID(), [{ id: a, appliances: 4, pence: 6000 }, b], { timing: "deadline", completeByDate: "2099-01-31" });
    assert.equal(state.phase, "done");
    assert.deepEqual(results(state), ["booked", "booked"]);
    const alone = await createAgentJob(org, { propertyId: single, productId: "cp12", applianceCount: 4, requestedAsap: false, completeByDate: "2099-01-31", notes: null, submissionKey: "single" }, userId);
    assert.equal(alone.status, "created");

    const columns = `product_id, appliance_count, price_total_pence, price_snapshot - 'resolvedAt' as price_snapshot, lifecycle_status, scheduling_method, source, requested_asap, complete_by_date::text, duration_minutes, billing_customer_id = customer_id as bills_landlord, created_by`;
    const [batched] = await q(`select ${columns} from job where property_id = $1`, [a]);
    const [ordinary] = await q(`select ${columns} from job where property_id = $1`, [single]);
    assert.deepEqual(batched, ordinary);
    for (const id of [a, b]) {
      const [made] = await q(
        `select (select count(*)::int from outbound_email e where e.job_id = j.id) invitations, (select count(*)::int from scheduling_token t where t.job_id = j.id) tokens,
                (select count(*)::int from activity v where v.job_id = j.id and v.kind = 'job.created') activities from job j where property_id = $1`,
        [id],
      );
      assert.deepEqual(made, { invitations: 1, tokens: 1, activities: 1 });
    }
    const [reference] = await q<{ reference: string }>(`select reference from job where property_id = $1`, [a]);
    assert.equal(state.outcomes![0].job!.reference, reference.reference);
  });

  test("pressing twice, together or one after the other, books each property once", async () => {
    const ids = [await property(), await property(), await property()];
    const before = await count("job");
    const key = randomUUID();
    setDbForTesting(byPress as never);
    let presses;
    try {
      presses = await Promise.all([send(key, ids), pressing.run(second, () => send(key, ids))]);
    } finally {
      setDbForTesting(conn.db as never);
    }
    assert.equal(await count("job"), before + 3);
    for (const press of presses) assert.ok(press.outcomes!.every((o) => o.job && !o.retry), "neither press is told a booked property was not booked");
    const again = await send(key, ids);
    assert.deepEqual(results(again), ["already", "already", "already"]);
    assert.ok(again.outcomes!.every((o) => o.job));
    assert.equal(await count("job"), before + 3);
  });

  test("a stale copy of the page with a different key makes no duplicate either", async () => {
    const id = await property();
    await send(randomUUID(), [id]);
    const before = await count("job");
    const stale = await send(randomUUID(), [id]);
    assert.deepEqual(results(stale), ["already"]);
    assert.match(stale.outcomes![0].note!, /open job/);
    assert.equal(await count("job"), before);
  });

  test("a failure part way is reported, and sending again finishes only what is missing", async () => {
    const ids = [await property(), await property(), await property()];
    const before = await count("job");
    const key = randomUUID();
    setDbForTesting(flaky(2) as never);
    let first;
    try {
      first = await send(key, ids);
    } finally {
      setDbForTesting(conn.db as never);
    }
    assert.deepEqual(results(first), ["booked", "not_booked", "booked"]);
    assert.equal(first.outcomes![1].retry, true);
    assert.equal(await count("job"), before + 2);

    const second = await requestBatchAction(first, form(key, ids));
    assert.deepEqual(results(second), ["already", "booked", "already"]);
    assert.equal(await count("job"), before + 3);
  });

  test("going back for a different service is new work, and a closed job is not passed off as open", async () => {
    const id = await property();
    const key = randomUUID();
    await send(key, [id]);
    assert.deepEqual(results(await send(key, [{ id, pence: 6000 }], { productId: "boiler-service" })), ["booked"]);
    await q(`update job set lifecycle_status = 'cancelled' where property_id = $1`, [id]);
    const reused = await send(key, [id]);
    assert.deepEqual(results(reused), ["already"]);
    assert.match(reused.outcomes![0].note!, /now closed/);
  });
});

describe("the price", () => {
  test("a price that moved after the page was drawn stops the whole batch and shows the new one", async () => {
    const ids = [await property(), await property()];
    const before = await count("job");
    await agreementAt(4100);
    const state = await send(randomUUID(), ids);
    assert.equal(state.phase, "review");
    assert.match(state.message!, /nothing was booked/);
    assert.equal(state.quotes!.find((quote) => quote.productId === "cp12")!.byAppliances[1], 4100);
    assert.equal(await count("job"), before);

    const key = randomUUID();
    assert.deepEqual(results(await send(key, ids.map((id) => ({ id, pence: 4100 })))), ["booked", "booked"]);
    const prices = await q<{ price_total_pence: number }>(`select price_total_pence from job where property_id = any($1)`, [ids]);
    assert.deepEqual(prices.map((p) => p.price_total_pence), [4100, 4100]);
  });

  test("a price typed into the form is never the price", async () => {
    const id = await property();
    const before = await count("job");
    const state = await send(randomUUID(), [{ id, pence: 1 }]);
    assert.equal(state.phase, "review");
    assert.equal(await count("job"), before);
  });

  test("a price that moves between two jobs stops there, says what was booked, and finishes at the new price", async () => {
    const ids = [await property(), await property(), await property()];
    const before = await count("job");
    const key = randomUUID();
    setDbForTesting(afterFirstJob(() => agreementAt(4100)) as never);
    let stopped;
    try {
      stopped = await send(key, ids);
    } finally {
      setDbForTesting(conn.db as never);
    }
    assert.equal(stopped.phase, "review");
    assert.match(stopped.message!, /part way through/);
    assert.deepEqual(stopped.outcomes!.map((o) => [o.propertyId, o.result]), [[ids[0], "booked"]]);
    assert.equal(await count("job"), before + 1);

    const rest = await requestBatchAction(stopped, form(key, [ids[0], ...ids.slice(1).map((id) => ({ id, pence: 4100 }))]));
    assert.deepEqual(results(rest), ["already", "booked", "booked"]);
    const prices = await q<{ price_total_pence: number }>(`select price_total_pence from job where property_id = any($1) order by created_at`, [ids]);
    assert.deepEqual(prices.map((p) => p.price_total_pence), [4500, 4100, 4100]);
  });
});

describe("which properties the batch takes", () => {
  test("no tenant contact, vacant, contacted by the agency, or keys last time: refused with its own form", async () => {
    const keys = await property();
    const made = await createAgentJob(
      org,
      { propertyId: keys, productId: "cp12", applianceCount: 1, requestedAsap: true, completeByDate: null, notes: null, submissionKey: "keys", access: { occupancy: "occupied", method: "keys_held_by_bscj", occupierEntryConfirmed: true, keyReference: "SECRET-REF" } },
      userId,
    );
    assert.equal(made.status, "created", JSON.stringify(made));
    await q(`update job set lifecycle_status = 'completed' where property_id = $1`, [keys]);
    const ids = [
      await property({ tenant: null }),
      await property({ tenant: {} }),
      await property({ occupancy: "vacant" }),
      await property({ tenant: { email: "o@fixture.example.invalid", channel: "office" } }),
      keys,
    ];
    const before = await count("job");
    const state = await send(randomUUID(), ids);
    assert.deepEqual(results(state), ids.map(() => "not_booked"));
    assert.ok(state.outcomes!.every((o) => o.ownForm && o.note && !o.retry));
    assert.equal(await count("job"), before);
    assert.doesNotMatch(JSON.stringify([state, await loadBatchRows(org, ids)]), /SECRET-REF/);
  });

  test("review shows open work against the service it covers, and dates for each service", async () => {
    const id = await property();
    await q(`insert into compliance_cycle (property_id, agent_organisation_id, product_id, due_date, due_date_source, status) values ($1, $2, 'cp12', '2027-03-01', 'manual', 'active'), ($1, $2, 'boiler-service', '2027-09-01', 'manual', 'active')`, [id, org]);
    await send(randomUUID(), [{ id, pence: 6000 }], { productId: "boiler-service" });
    const rows = (await loadBatchRows(org, [id]))!;
    assert.equal(rows.length, 1, "two services due is still one property");
    assert.deepEqual(rows[0].due, { cp12: "2027-03-01", "boiler-service": "2027-09-01" });
    assert.equal(rows[0].openWork.cp12, undefined);
    assert.ok(rows[0].openWork["boiler-service"]?.job);
    assert.ok(rows[0].openWork["cp12-boiler-service"]?.job, "the bundle would repeat the service in hand");
    assert.ok((await propertiesWithOpenWork(org))!.has(id));
    assert.equal((await propertiesWithOpenWork(fx.otherOrganisationId))!.size, 0);
  });

  test("another agency's property matches nothing and reveals nothing", async () => {
    const mine = await property();
    const theirs = await property({ org: fx.otherOrganisationId });
    const nobodys = randomUUID();
    assert.deepEqual((await loadBatchRows(org, [mine, theirs, nobodys]))!.map((r) => r.propertyId), [mine]);
    const before = await count("job");
    const state = await send(randomUUID(), [mine, theirs, nobodys]);
    assert.deepEqual(results(state), ["booked", "not_booked", "not_booked"]);
    const [, foreign, absent] = state.outcomes!;
    assert.deepEqual({ ...foreign, propertyId: "" }, { ...absent, propertyId: "" });
    assert.equal(foreign.address, null);
    assert.equal(await count("job"), before + 1);
  });

  test("one agency's submission key says nothing to another", async () => {
    const key = randomUUID();
    const mine = await property();
    await send(key, [mine]);
    org = fx.otherOrganisationId;
    userId = fx.otherAgentUserId;
    const state = await send(key, [mine]);
    assert.deepEqual(results(state), ["not_booked"]);
    assert.equal(state.outcomes![0].job, null);
  });
});

describe("what is refused before anything is read or written", () => {
  test("no agency session, no booking", async () => {
    const id = await property();
    const before = await count("job");
    refuseSession = new Error("NEXT_REDIRECT /portal/login");
    await assert.rejects(send(randomUUID(), [id]), /NEXT_REDIRECT/);
    assert.equal(await count("job"), before);
  });

  test("too many, none, a bad key, a past date or an unknown service book nothing", async () => {
    const id = await property();
    const before = await count("job");
    const many = Array.from({ length: 26 }, () => randomUUID());
    assert.match((await send(randomUUID(), [id, ...many])).message!, /up to 25/);
    assert.match((await send(randomUUID(), [])).message!, /at least one/);
    assert.ok((await send("", [id])).message);
    assert.ok((await send(randomUUID(), [id], { productId: "free-service" })).message);
    assert.match((await send(randomUUID(), [id], { timing: "deadline", completeByDate: "2020-01-01" })).dateError!, /passed/);
    assert.ok((await send(randomUUID(), [id], { timing: "deadline", completeByDate: "" })).dateError);
    assert.equal(await count("job"), before);
  });

  test("when the checks cannot be read nothing is booked, and it does not read as an empty portfolio", async () => {
    const id = await property();
    setDbForTesting(new Proxy({}, { get: () => () => { throw new Error("fixture: down"); } }) as never);
    try {
      assert.equal(await loadBatchRows(org, [id]), null);
      assert.match((await send(randomUUID(), [id])).message!, /nothing was booked/);
    } finally {
      setDbForTesting(conn.db as never);
    }
  });

  test("the review page reads 25 properties in two queries", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 25; i += 1) ids.push(await property());
    let selects = 0;
    setDbForTesting(new Proxy(conn.db as object, {
      get(target, name) {
        const value = Reflect.get(target, name);
        if (name === "select") selects += 1;
        return typeof value === "function" ? value.bind(target) : value;
      },
    }) as never);
    try {
      assert.equal((await loadBatchRows(org, ids))!.length, 25);
    } finally {
      setDbForTesting(conn.db as never);
    }
    assert.equal(selects, 2);
  });
});
