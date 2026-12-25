process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";

import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";
import { setDbForTesting } from "../../src/lib/db/client";
import { currentIdentity } from "../../src/lib/auth/app-user";
import { issueCredential } from "../../src/lib/auth/credentials";
import { assignEngineer } from "../../src/lib/jobs/work-actions";
import { openJobsFor, setEngineerAccess } from "../../src/lib/engineers/access";

/**
 * Stopping one engineer's sign-in, for a lost phone or a leaver.
 *
 * What this protects: it takes effect at once, an old session does not come
 * back when access does, only engineer accounts can be touched, and no job or
 * account is lost by it.
 */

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
  await conn.client.query("update job set assigned_engineer_id = $1 where id = $2", [fx.engineerUserId, fx.jobId]);
});

const session = (role: string, id: string, scope: object) => ({ user: { id, email: `${role}@fixture.example.invalid`, role }, scope }) as never;
const office = () => session("admin", fx.adminUserId, { kind: "all" });
const user = async (id: string) =>
  (await conn.client.query("select is_active, session_version, password_hash from app_user where id = $1", [id])).rows[0] as { is_active: boolean; session_version: number; password_hash: string };

describe("stopping an engineer's access", () => {
  test("it refuses them at once, and withdraws an unused reset link", async () => {
    await issueCredential({ userId: fx.engineerUserId, purpose: "password_reset" } as never);
    const before = await user(fx.engineerUserId);
    assert.ok(await currentIdentity(fx.engineerUserId));

    const result = await setEngineerAccess({ session: office(), userId: fx.engineerUserId, isActive: false });
    assert.equal(result.ok, true);

    assert.equal(await currentIdentity(fx.engineerUserId), null);
    const after = await user(fx.engineerUserId);
    assert.equal(after.session_version, before.session_version + 1);
    assert.equal(after.password_hash, before.password_hash);
    const live = await conn.client.query("select 1 from account_credential where user_id = $1 and revoked_at is null and consumed_at is null", [fx.engineerUserId]);
    assert.equal(live.rows.length, 0);
    const log = await conn.client.query("select kind, subject_id from audit_event where kind = 'user.suspended'");
    assert.deepEqual(log.rows, [{ kind: "user.suspended", subject_id: fx.engineerUserId }]);
  });

  test("letting them back in does not revive a session from before", async () => {
    const old = (await currentIdentity(fx.engineerUserId))!.sessionVersion;
    await setEngineerAccess({ session: office(), userId: fx.engineerUserId, isActive: false });
    await setEngineerAccess({ session: office(), userId: fx.engineerUserId, isActive: true });
    const now = await currentIdentity(fx.engineerUserId);
    assert.ok(now);
    assert.notEqual(now.sessionVersion, old);
  });

  test("pressing twice changes nothing the second time", async () => {
    await setEngineerAccess({ session: office(), userId: fx.engineerUserId, isActive: false });
    const once = await user(fx.engineerUserId);
    const again = await setEngineerAccess({ session: office(), userId: fx.engineerUserId, isActive: false });
    assert.deepEqual(again, { ok: true, message: "Their access is already stopped." });
    assert.deepEqual(await user(fx.engineerUserId), once);
  });

  test("the job stays, still allocated, and is counted", async () => {
    assert.equal(await openJobsFor(office(), fx.engineerUserId), 1);
    await setEngineerAccess({ session: office(), userId: fx.engineerUserId, isActive: false });
    const { rows } = await conn.client.query("select assigned_engineer_id from job where id = $1", [fx.jobId]);
    assert.equal(rows[0].assigned_engineer_id, fx.engineerUserId);
    assert.equal(await openJobsFor(office(), fx.otherEngineerUserId), 0);
  });

  test("their visit waiting on further work can go to somebody else, who keeps it where it was", async () => {
    await conn.client.query(
      "update job set lifecycle_status = 'remedial_required', appointment_start = now(), appointment_end = now() + interval '1 hour' where id = $1",
      [fx.jobId],
    );
    await setEngineerAccess({ session: office(), userId: fx.engineerUserId, isActive: false });
    assert.equal((await assignEngineer({ session: office(), jobId: fx.jobId, engineerId: fx.otherEngineerUserId })).ok, true);
    const { rows } = await conn.client.query("select assigned_engineer_id, lifecycle_status from job where id = $1", [fx.jobId]);
    assert.deepEqual(rows, [{ assigned_engineer_id: fx.otherEngineerUserId, lifecycle_status: "remedial_required" }]);
    // And nobody can be put back on a job while stopped.
    assert.equal((await assignEngineer({ session: office(), jobId: fx.jobId, engineerId: fx.engineerUserId })).ok, false);
  });

  test("an office or agency account cannot be stopped here, nor the other engineer", async () => {
    for (const id of [fx.adminUserId, fx.agentUserId]) {
      const result = await setEngineerAccess({ session: office(), userId: id, isActive: false });
      assert.deepEqual(result, { ok: false, error: "That engineer could not be found." });
      assert.equal((await user(id)).is_active, true);
    }
    await setEngineerAccess({ session: office(), userId: fx.engineerUserId, isActive: false });
    assert.equal((await user(fx.otherEngineerUserId)).is_active, true);
  });

  test("engineers and agencies cannot do it", async () => {
    const others = [
      session("engineer", fx.otherEngineerUserId, { kind: "assigned", userId: fx.otherEngineerUserId }),
      session("agent_owner", fx.agentUserId, { kind: "organisation", organisationId: fx.organisationId }),
    ];
    for (const who of others) {
      await assert.rejects(async () => {
        const result = await setEngineerAccess({ session: who, userId: fx.engineerUserId, isActive: false });
        if (!result.ok) throw new Error(result.error);
      });
    }
    assert.equal((await user(fx.engineerUserId)).is_active, true);
  });
});
