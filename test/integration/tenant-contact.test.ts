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
 * Correcting a tenant's contact details is not the same act as a different
 * person moving in.
 *
 * - **Correction** (`updateTenancyContact`): the same tenancy, edited in place.
 *   Work booked against it and messages waiting for it read the new value, so
 *   a pending invitation can reach the corrected address — once.
 * - **Replacement** (`replaceTenancy`): the old tenancy ends and a new one
 *   starts. Nothing is moved: open work stays with the person it was booked
 *   for, nothing is sent to somebody who has left, and a tenant link no longer
 *   lets anybody in.
 * - **Reassignment** (`reassignJobTenant`): the explicit, per-job step that
 *   gives one job to the current tenant, revoking old links.
 *
 * The outbox is the real one; only the transport and the app origin are
 * replaced, so what is asserted is who would actually have been emailed.
 */

let sent: { kind: string; to: string; subject: string }[] = [];
// Typed through a function so narrowing from the reset below does not collapse the type to `never`.
const sentMessages = () => sent;

mock.module("@/lib/email/send", {
  namedExports: {
    sendOutboxEmail: async (input: { kind: string; to: string; email: { subject: string } }) => {
      sent.push({ kind: input.kind, to: input.to, subject: input.email.subject });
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
const mutations = await import("../../src/lib/portfolio/mutations");
const { drainOutbox } = await import("../../src/lib/notifications/outbox");
const access = await import("../../src/lib/scheduling/access");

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
  sent = [];
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Runs the calls on **separate backends**, genuinely at once.
 *
 * The harness's usual connection is a single `pg.Client`, so two calls through
 * it would interleave on one connection and prove nothing. Each mutation reads
 * its database synchronously at call time, so pointing the global at a fresh
 * connection immediately before each call gives each its own backend.
 */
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

const input = (over: Record<string, unknown> = {}) =>
  ({ name: "T One", email: null, phone: "+447000000001", startedOn: null, notes: null, ...over }) as never;

async function addTenancy(over: { name?: string; email?: string | null; phone?: string } = {}) {
  const { rows } = await conn.client.query<{ id: string; updated_at: Date }>(
    `insert into tenancy (property_id, name, email, phone) values ($1, $2, $3, $4) returning id, updated_at`,
    [fixture.propertyId, over.name ?? "T One", over.email ?? null, over.phone ?? "+447000000001"],
  );
  return { id: rows[0].id, updatedAt: rows[0].updated_at.toISOString() };
}

async function bindJob(tenancyId: string | null, status = "tenant_outreach") {
  await conn.client.query(`update job set tenancy_id = $1, lifecycle_status = $2 where id = $3`, [
    tenancyId,
    status,
    fixture.jobId,
  ]);
}

async function queueInvitation() {
  await conn.client.query(
    `insert into outbound_email (job_id, kind, recipient, idempotency_key, state)
     values ($1, 'tenant-scheduling-invitation', 'tenant', $2, 'pending')`,
    [fixture.jobId, `tenant-scheduling-invitation:${fixture.jobId}:test`],
  );
}

/** The worker will not look at a row inside its two-minute lease. */
async function pastTheLease() {
  await conn.client.query(`update outbound_email set updated_at = now() - interval '10 minutes'`);
}

async function jobTenancy(): Promise<string | null> {
  const { rows } = await conn.client.query<{ tenancy_id: string | null }>(
    `select tenancy_id from job where id = $1`,
    [fixture.jobId],
  );
  return rows[0].tenancy_id;
}

const invitationRows = async () =>
  (await conn.client.query(`select state, last_error from outbound_email where job_id = $1`, [fixture.jobId])).rows as {
    state: string;
    last_error: string | null;
  }[];

const openTenancies = async () =>
  Number(
    (
      await conn.client.query<{ n: string }>(
        `select count(*)::text n from tenancy where property_id = $1 and ended_on is null`,
        [fixture.propertyId],
      )
    ).rows[0].n,
  );

// ---------------------------------------------------------------------------

describe("the same tenant's details corrected in place", () => {
  test("the tenancy keeps its identity, the job is untouched, and the audit trail names fields not values", async () => {
    const t = await addTenancy();
    await bindJob(t.id);

    const result = await mutations.updateTenancyContact(
      fixture.organisationId, fixture.propertyId, t.id,
      input({ email: "t1@fixture.example.invalid" }), t.updatedAt, fixture.agentUserId,
    );
    assert.equal(result.status, "ok");
    assert.deepEqual(result.status === "ok" && result.value.changed, ["email"]);

    assert.equal(await jobTenancy(), t.id, "the job still belongs to the same tenancy");
    assert.equal(await openTenancies(), 1, "nothing was closed or created");

    const { rows } = await conn.client.query<{ detail: { changed: string[] } }>(
      `select detail from activity where kind = 'tenancy.contact_updated'`,
    );
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0].detail.changed, ["email"]);
    assert.ok(!JSON.stringify(rows[0].detail).includes("fixture.example.invalid"), "no address in the audit trail");
  });

  test("a pending invitation waits for the address, then goes — once, to the corrected one", async () => {
    const t = await addTenancy();
    await bindJob(t.id);
    await queueInvitation();

    const first = await drainOutbox();
    assert.equal(first.missingRecipient, 1);
    assert.deepEqual(sent, []);

    await mutations.updateTenancyContact(
      fixture.organisationId, fixture.propertyId, t.id,
      input({ email: "t1@fixture.example.invalid" }), t.updatedAt, fixture.agentUserId,
    );
    await pastTheLease();
    await drainOutbox();
    await pastTheLease();
    await drainOutbox();

    assert.equal(sent.length, 1, "exactly one message");
    assert.equal(sentMessages()[0].to, "t1@fixture.example.invalid");
    const rows = await invitationRows();
    assert.equal(rows.length, 1, "no second invitation was queued");
    assert.equal(rows[0].state, "sent");
  });

  test("an edit based on a stale form is refused rather than overwriting", async () => {
    const t = await addTenancy();
    // The form is recognised by its time to the millisecond, so the first edit must not share one with the record's creation.
    await new Promise((resolve) => setTimeout(resolve, 5));
    const first = await mutations.updateTenancyContact(
      fixture.organisationId, fixture.propertyId, t.id,
      input({ email: "a@fixture.example.invalid" }), t.updatedAt, fixture.agentUserId,
    );
    assert.equal(first.status, "ok");

    const second = await mutations.updateTenancyContact(
      fixture.organisationId, fixture.propertyId, t.id,
      input({ email: "b@fixture.example.invalid" }), t.updatedAt, fixture.agentUserId,
    );
    assert.equal(second.status, "stale");
    const { rows } = await conn.client.query(`select email from tenancy where id = $1`, [t.id]);
    assert.equal(rows[0].email, "a@fixture.example.invalid");
  });

  test("two simultaneous edits from the same form: exactly one lands", async () => {
    const t = await addTenancy();
    const results = await concurrently(
      ["x", "y"].map((who) => () =>
        mutations.updateTenancyContact(
          fixture.organisationId, fixture.propertyId, t.id,
          input({ email: `${who}@fixture.example.invalid` }), t.updatedAt, fixture.agentUserId,
        ),
      ),
    );
    assert.deepEqual(results.map((r) => r.status).sort(), ["ok", "stale"]);
  });

  test("blank is refused — recording a vacancy is a different act", async () => {
    const t = await addTenancy();
    const result = await mutations.updateTenancyContact(
      fixture.organisationId, fixture.propertyId, t.id,
      { name: null, email: null, phone: null, startedOn: null, notes: null }, t.updatedAt, fixture.agentUserId,
    );
    assert.equal(result.status, "empty");
  });

  test("an ended (historical) tenancy cannot be edited, and another agency cannot touch any", async () => {
    const old = await addTenancy({ name: "Last year" });
    await mutations.replaceTenancy(fixture.organisationId, fixture.propertyId, input({ name: "New" }), fixture.agentUserId);

    const ended = await mutations.updateTenancyContact(
      fixture.organisationId, fixture.propertyId, old.id,
      input({ email: "late@fixture.example.invalid" }), old.updatedAt, fixture.agentUserId,
    );
    assert.equal(ended.status, "stale");

    const { rows: current } = await conn.client.query<{ id: string; updated_at: Date }>(
      `select id, updated_at from tenancy where property_id = $1 and ended_on is null`,
      [fixture.propertyId],
    );
    const other = await mutations.updateTenancyContact(
      fixture.otherOrganisationId, fixture.propertyId, current[0].id,
      input({ email: "rival@fixture.example.invalid" }), current[0].updated_at.toISOString(), fixture.otherAgentUserId,
    );
    assert.equal(other.status, "not_found");
    const { rows } = await conn.client.query(`select email from tenancy where id in ($1, $2)`, [old.id, current[0].id]);
    assert.ok(rows.every((r) => r.email === null), "nothing was written");
  });
});

describe("a genuinely new tenant", () => {
  test("open work stays with the person it was booked for; completed history is untouched", async () => {
    const old = await addTenancy();
    await bindJob(old.id, "scheduled");

    await mutations.replaceTenancy(
      fixture.organisationId, fixture.propertyId,
      input({ name: "New Person", email: "new@fixture.example.invalid" }), fixture.agentUserId,
    );

    assert.equal(await jobTenancy(), old.id, "no job was moved");
    assert.equal(await openTenancies(), 1);
    const { rows } = await conn.client.query(`select ended_on from tenancy where id = $1`, [old.id]);
    assert.ok(rows[0].ended_on, "the old tenancy is kept, ended");

    await bindJob(old.id, "completed");
    await mutations.replaceTenancy(fixture.organisationId, fixture.propertyId, input({ name: "Third" }), fixture.agentUserId);
    assert.equal(await jobTenancy(), old.id);
  });

  test("nothing is emailed to the person who left, nor to the new one, until the job is given over", async () => {
    const old = await addTenancy({ email: "old@fixture.example.invalid" });
    await bindJob(old.id);
    await queueInvitation();

    await mutations.replaceTenancy(
      fixture.organisationId, fixture.propertyId,
      input({ name: "New", email: "new@fixture.example.invalid" }), fixture.agentUserId,
    );
    await drainOutbox();

    assert.deepEqual(sent, [], "no message to either occupant");
    const rows = await invitationRows();
    assert.equal(rows[0].state, "pending");
    assert.equal(rows[0].last_error, "tenant_replaced", "waiting, and named");
  });

  test("the previous tenant's reference-and-postcode door no longer opens", async () => {
    const old = await addTenancy();
    await bindJob(old.id);
    /* A reference in the real alphabet (the fixture's own contains 0 and 1). */
    const ref = "BSCJ-H6FTFF";
    await conn.client.query(`update job set reference = $1 where id = $2`, [ref, fixture.jobId]);

    const before = await access.accessByReference(ref, "WV1 1AA", "client-a");
    assert.equal(before.status, "ok", "open before the replacement");

    await mutations.replaceTenancy(fixture.organisationId, fixture.propertyId, input({ name: "New" }), fixture.agentUserId);
    const after = await access.accessByReference(ref, "WV1 1AA", "client-b");
    assert.equal(after.status, "denied");
  });

  test("two simultaneous replacements leave exactly one open tenancy", async () => {
    await addTenancy();
    await concurrently(
      ["A", "B", "C"].map((n) => () =>
        mutations.replaceTenancy(fixture.organisationId, fixture.propertyId, input({ name: n }), fixture.agentUserId),
      ),
    );
    assert.equal(await openTenancies(), 1);
  });
});

describe("replacements of one property are serialised", () => {
  test("a replacement waits for whoever already holds the property, instead of racing past it", async () => {
    await addTenancy();
    const holder = await connect();
    try {
      await holder.client.query("BEGIN");
      await holder.client.query(`update property set updated_at = now() where id = $1`, [fixture.propertyId]);

      const other = await connect();
      let finished = false;
      let pending: Promise<unknown>;
      try {
        setDbForTesting(other.db as never);
        pending = mutations.replaceTenancy(fixture.organisationId, fixture.propertyId, input({ name: "Waiting" }), fixture.agentUserId).then(() => {
          finished = true;
        });
        setDbForTesting(conn.db as never);

        await new Promise((r) => setTimeout(r, 600));
        assert.equal(finished, false, "it is waiting its turn");

        await holder.client.query("COMMIT");
        await pending;
        assert.equal(finished, true);
        assert.equal(await openTenancies(), 1);
      } finally {
        setDbForTesting(conn.db as never);
        await other.close();
      }
    } finally {
      await holder.client.query("ROLLBACK").catch(() => undefined);
      await holder.close();
    }
  });
});

describe("giving a job to the current tenant, deliberately", () => {
  test("moves the one job, revokes old links, and the waiting invitation goes to the new tenant once", async () => {
    const old = await addTenancy({ email: "old@fixture.example.invalid" });
    await bindJob(old.id, "tenant_outreach");
    await queueInvitation();
    await conn.client.query(
      `insert into scheduling_token (job_id, token_hash, expires_at) values ($1, 'hash-old', now() + interval '3 days')`,
      [fixture.jobId],
    );

    await mutations.replaceTenancy(
      fixture.organisationId, fixture.propertyId,
      input({ name: "New", email: "new@fixture.example.invalid" }), fixture.agentUserId,
    );
    await drainOutbox(); // parks as tenant_replaced
    assert.deepEqual(sent, []);

    const done = await mutations.reassignJobTenant(fixture.organisationId, fixture.jobId, fixture.agentUserId);
    assert.equal(done.status, "ok");
    assert.notEqual(await jobTenancy(), old.id);

    const { rows: tokens } = await conn.client.query(`select revoked_at from scheduling_token where token_hash = 'hash-old'`);
    assert.ok(tokens[0].revoked_at, "the previous occupant's link is revoked");

    await pastTheLease();
    await drainOutbox();
    assert.equal(sent.length, 1);
    assert.equal(sentMessages()[0].to, "new@fixture.example.invalid");
    assert.equal((await invitationRows()).length, 1, "the same single invitation, not a second one");

    const { rows: audit } = await conn.client.query(`select detail from activity where kind = 'job.tenant_reassigned'`);
    assert.equal(audit.length, 1);
  });

  test("an existing appointment is kept and reported, not cancelled", async () => {
    const old = await addTenancy();
    await bindJob(old.id, "scheduled");
    await conn.client.query(
      `update job set appointment_start = now() + interval '3 days', appointment_end = now() + interval '3 days 45 minutes' where id = $1`,
      [fixture.jobId],
    );
    await mutations.replaceTenancy(fixture.organisationId, fixture.propertyId, input({ name: "New" }), fixture.agentUserId);

    const done = await mutations.reassignJobTenant(fixture.organisationId, fixture.jobId, fixture.agentUserId);
    assert.equal(done.status, "ok");
    assert.equal(done.status === "ok" && done.value.hadAppointment, true);
    const { rows } = await conn.client.query(`select appointment_start, lifecycle_status from job where id = $1`, [fixture.jobId]);
    assert.ok(rows[0].appointment_start);
    assert.equal(rows[0].lifecycle_status, "scheduled");
  });

  test("not for a visit under way, a finished job, or another agency's job", async () => {
    const old = await addTenancy();
    await mutations.replaceTenancy(fixture.organisationId, fixture.propertyId, input({ name: "New" }), fixture.agentUserId);

    for (const status of ["in_progress", "completed", "cancelled"]) {
      await bindJob(old.id, status);
      const r = await mutations.reassignJobTenant(fixture.organisationId, fixture.jobId, fixture.agentUserId);
      assert.equal(r.status, "not_eligible", status);
      assert.equal(await jobTenancy(), old.id);
    }

    await bindJob(old.id, "scheduled");
    const rival = await mutations.reassignJobTenant(fixture.otherOrganisationId, fixture.jobId, fixture.otherAgentUserId);
    assert.equal(rival.status, "not_found");
    assert.equal(await jobTenancy(), old.id);
  });

  test("asking twice, or twice at once, moves it once", async () => {
    const old = await addTenancy();
    await bindJob(old.id, "scheduled");
    await mutations.replaceTenancy(fixture.organisationId, fixture.propertyId, input({ name: "New" }), fixture.agentUserId);

    const both = await concurrently([
      () => mutations.reassignJobTenant(fixture.organisationId, fixture.jobId, fixture.agentUserId),
      () => mutations.reassignJobTenant(fixture.organisationId, fixture.jobId, fixture.agentUserId),
    ]);
    assert.equal(both.filter((r) => r.status === "ok").length, 1);
    const { rows } = await conn.client.query(`select 1 from activity where kind = 'job.tenant_reassigned'`);
    assert.equal(rows.length, 1);

    const again = await mutations.reassignJobTenant(fixture.organisationId, fixture.jobId, fixture.agentUserId);
    assert.equal(again.status, "already_current");
  });
});

describe("a property becoming vacant", () => {
  test("the job stays with the person who left; nothing is sent; there is nobody to give it to", async () => {
    const old = await addTenancy({ email: "old@fixture.example.invalid" });
    await bindJob(old.id);
    await queueInvitation();

    const ended = await mutations.replaceTenancy(fixture.organisationId, fixture.propertyId, null, fixture.agentUserId);
    assert.equal(ended.status, "ok");
    assert.equal(await openTenancies(), 0);
    assert.equal(await jobTenancy(), old.id);

    await drainOutbox();
    assert.deepEqual(sent, []);

    const r = await mutations.reassignJobTenant(fixture.organisationId, fixture.jobId, fixture.agentUserId);
    assert.equal(r.status, "no_current_tenant");
  });
});

describe("unrelated work is left alone", () => {
  test("another property's job and another tenancy are untouched by a replacement", async () => {
    const mine = await addTenancy();
    await bindJob(mine.id, "scheduled");

    const { rows: p } = await conn.client.query<{ id: string }>(
      `insert into property (agent_organisation_id, customer_id, house_or_name, street, postcode)
       values ($1, $2, '99', 'Elsewhere Road', 'WV9 9ZZ') returning id`,
      [fixture.organisationId, fixture.landlordId],
    );
    const { rows: t2 } = await conn.client.query<{ id: string }>(
      `insert into tenancy (property_id, name) values ($1, 'Elsewhere') returning id`,
      [p[0].id],
    );

    await mutations.replaceTenancy(fixture.organisationId, fixture.propertyId, input({ name: "New" }), fixture.agentUserId);

    const { rows } = await conn.client.query(`select ended_on from tenancy where id = $1`, [t2[0].id]);
    assert.equal(rows[0].ended_on, null, "the other property's tenancy is still open");
  });
});
