const AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";
process.env.AUTH_SECRET = AUTH_SECRET;
delete process.env.ACCESS_SECRET_KEY;
process.env.TZ = "UTC";

import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

/**
 * The second step at sign-in, against a real database.
 *
 * What these protect: nothing changes for an account without it; with it, no
 * identity comes back until the password and an unused code are both right;
 * one code works once even when it is sent twice at the same moment; the
 * password step says nothing about it to somebody without the password; and
 * anything unreadable refuses rather than skips.
 */

const { setDbForTesting } = await import("../../src/lib/db/client");
const { hashPassword } = await import("../../src/lib/auth/password");
const { attemptSignIn } = await import("../../src/lib/auth/sign-in");
const { checkSecondStep, secondStepState, startSecondStep, turnOffSecondStep, turnOnSecondStep } = await import("../../src/lib/auth/second-step");
const { openStored, sealStored } = await import("../../src/lib/auth/second-step-secret");
const { clearSecondStep } = await import("../../src/lib/auth/second-step-reset");
const { codeForStep, stepAt } = await import("../../src/lib/auth/totp");
const { currentIdentity } = await import("../../src/lib/auth/app-user");
const { setOrganisationUserActive } = await import("../../src/lib/organisations/admin");

const PASSWORD = "fixture-password-not-a-secret";
const ADMIN = "admin@fixture.example.invalid";
const NOW = new Date("2026-12-25T03:00:10Z");
const later = (steps: number) => new Date(NOW.getTime() + steps * 30_000);

let conn: Connection;
let fx: Fixture;
let hash: string;
let caller = "";
let n = 0;
before(async () => {
  await start();
  conn = await connect();
  hash = await hashPassword(PASSWORD);
});
after(async () => {
  setDbForTesting(null);
  await stop();
});
beforeEach(async () => {
  process.env.AUTH_SECRET = AUTH_SECRET;
  await reset(conn);
  fx = await seed(conn);
  await q("update app_user set password_hash = $1, password_set_at = now()", [hash]);
  setDbForTesting(conn.db as never);
  // Each test is a different visitor, so the attempt limits do not run together.
  caller = `203.0.113.${(n += 1)}`;
});

const q = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => conn.client.query(sql, params).then((r) => r.rows as T[]);
const row = async (id = fx.adminUserId) => (await q<{ totp_secret: string | null; session_version: number; last_login_at: Date | null }>("select totp_secret, session_version, last_login_at from app_user where id = $1", [id]))[0];
const session = async (id = fx.adminUserId) => ({ user: (await currentIdentity(id))!, scope: { kind: "all" } }) as never;
const signIn = (over: Partial<Parameters<typeof attemptSignIn>[0]> = {}) => attemptSignIn({ email: ADMIN, password: PASSWORD, caller, now: NOW, ...over });
const audits = () => q<{ kind: string; actor_user_id: string | null; subject_id: string; detail: unknown }>("select kind, actor_user_id, subject_id, detail from audit_event where kind like 'account.second_step%' order by created_at");

/** Turns it on the way the office page does, and hands back the secret so a test can be the phone. */
async function turnOn(now = later(-10)) {
  const s = await session();
  const started = await startSecondStep({ session: s, password: PASSWORD, now });
  assert.ok(started.ok, JSON.stringify(started));
  const { openSetup } = await import("../../src/lib/auth/second-step-secret");
  const secret = openSetup(fx.adminUserId, started.setup)!.secret;
  const on = await turnOnSecondStep({ session: s, setup: started.setup, code: codeForStep(secret, stepAt(now)), now });
  assert.deepEqual(on, { ok: true });
  return secret;
}
const code = (secret: Buffer, at = NOW) => codeForStep(secret, stepAt(at));

describe("signing in", () => {
  test("refused sign-ins are logged for a real account only, a few an hour, without what was typed or from where", async () => {
    const email = "refusals@fixture.example.invalid";
    const [user] = await q<{ id: string }>(
      "insert into app_user (email, name, role, password_hash, password_set_at) values ($1, 'Refused', 'admin', $2, now()) returning id",
      [email, hash],
    );
    const lines = () => q<Record<string, unknown>>("select * from audit_event where kind = 'auth.signin.failed'");

    assert.deepEqual(await signIn({ email: "invented@fixture.example.invalid", password: "typed-by-somebody" }), { ok: false });
    assert.deepEqual(await lines(), [], "an invented address writes nothing");

    for (let i = 0; i < 9; i += 1) assert.deepEqual(await signIn({ email: ` ${email.toUpperCase()} `, password: "typed-by-somebody" }), { ok: false });
    const written = await lines();
    assert.equal(written.length, 5);
    for (const line of written) {
      assert.equal(line.subject_id, user!.id);
      assert.equal(line.actor_user_id, null);
      assert.deepEqual(line.detail, { reason: "not_accepted" });
      const text = JSON.stringify(line);
      for (const secret of ["typed-by-somebody", email, caller]) assert.ok(!text.toLowerCase().includes(secret), secret);
    }
    assert.ok((await signIn({ email })).ok, "and the right password still works");
    assert.equal((await lines()).length, 5, "a sign-in that worked is not a refusal");
  });

  test("without a second step every role signs in with a password alone, and a code sent anyway is ignored", async () => {
    for (const email of [ADMIN, "engineer@fixture.example.invalid", "agent@fixture.example.invalid"]) {
      const result = await signIn({ email, code: "123456" });
      assert.ok(result.ok, email);
      assert.equal(result.identity.email, email);
    }
    assert.deepEqual(await signIn({ password: "wrong-password-entirely" }), { ok: false });
    assert.deepEqual(await signIn({ email: "nobody@fixture.example.invalid" }), { ok: false });
  });

  test("with it, the password alone is asked for a code and signs nobody in", async () => {
    const secret = await turnOn();
    for (const blank of [undefined, "", "  "]) assert.deepEqual(await signIn({ code: blank }), { ok: false, code: "second_step_needed" });
    assert.equal((await row()).last_login_at, null, "not recorded as a sign-in");
    const result = await signIn({ code: code(secret) });
    assert.ok(result.ok);
    assert.equal(result.identity.id, fx.adminUserId);
    assert.ok((await row()).last_login_at);
  });

  test("a wrong password gets the same answer with or without a second step, even with the right code, and does not use the code up", async () => {
    const secret = await turnOn();
    const wrong = await signIn({ password: "wrong-password-entirely", code: code(secret) });
    assert.deepEqual(wrong, { ok: false });
    assert.deepEqual(wrong, await signIn({ email: "engineer@fixture.example.invalid", password: "wrong-password-entirely" }));
    assert.deepEqual(wrong, await signIn({ email: "nobody@fixture.example.invalid", code: code(secret) }));
    assert.ok((await signIn({ code: code(secret) })).ok, "the code is still good");
  });

  test("a suspended account with the right password and code learns nothing", async () => {
    const secret = await turnOn();
    await q("update app_user set is_active = false where id = $1", [fx.adminUserId]);
    assert.deepEqual(await signIn(), { ok: false });
    assert.deepEqual(await signIn({ code: code(secret) }), { ok: false });
  });

  test("one step early or late is accepted, two is not", async () => {
    const secret = await turnOn();
    for (const drift of [-2, 2]) assert.deepEqual(await signIn({ code: code(secret, later(drift)) }), { ok: false, code: "second_step_wrong" });
    assert.ok((await signIn({ code: code(secret, later(-1)) })).ok);
    assert.ok((await signIn({ code: code(secret, later(1)) })).ok);
  });

  test("a code works once, and so does the one that turned it on", async () => {
    const secret = await turnOn(NOW);
    assert.deepEqual(await signIn({ code: code(secret) }), { ok: false, code: "second_step_wrong" }, "spent at set-up");
    const next = code(secret, later(1));
    assert.ok((await signIn({ code: next, now: later(1) })).ok);
    assert.deepEqual(await signIn({ code: next, now: later(1) }), { ok: false, code: "second_step_wrong" });
    assert.deepEqual(await signIn({ code: code(secret, NOW), now: later(1) }), { ok: false, code: "second_step_wrong" }, "nor an older one");
  });

  test("the same code sent several times at once signs in exactly once", async () => {
    const secret = await turnOn();
    for (let round = 0; round < 2; round += 1) {
      const at = later(round * 3);
      const results = await Promise.all(Array.from({ length: 4 }, () => checkSecondStep(fx.adminUserId, code(secret, at), at)));
      assert.deepEqual([...results].sort(), ["ok", "wrong", "wrong", "wrong"]);
    }
    const at = later(9);
    const both = await Promise.all([signIn({ code: code(secret, at), now: at }), signIn({ code: code(secret, at), now: at })]);
    // The tenth and eleventh codes in the window may also be limited; never two sign-ins.
    assert.equal(both.filter((r) => r.ok).length, 1);
  });

  test("codes are limited per account wherever they come from, and then even the right one is refused", async () => {
    const secret = await turnOn();
    let last;
    for (let i = 0; i < 10; i += 1) last = await signIn({ code: "000000", caller: `198.51.100.${n}-${i}` });
    assert.deepEqual(last, { ok: false, code: "second_step_limited" });
    assert.deepEqual(await signIn({ code: code(secret), caller: "192.0.2.200" }), { ok: false, code: "second_step_limited" });
  });

  test("password attempts are limited per caller, the same for an address that exists and one that does not", async () => {
    for (const email of [ADMIN, "nobody@fixture.example.invalid"]) {
      for (let i = 0; i < 20; i += 1) assert.deepEqual(await signIn({ email, password: "wrong" }), { ok: false }, `${email} ${i}`);
      assert.deepEqual(await signIn({ email }), { ok: false, code: "too_many" });
    }
    assert.ok((await signIn({ caller: `${caller}-elsewhere` })).ok, "nobody can lock the office out from somewhere else");
  });
});

describe("when the stored value cannot be opened", () => {
  test("sign-in refuses with its own message, only after the right password, and never skips the step", async () => {
    const secret = await turnOn();
    process.env.AUTH_SECRET = "a-different-server-secret-of-sufficient-length";
    assert.deepEqual(await signIn(), { ok: false, code: "second_step_unreadable" });
    assert.deepEqual(await signIn({ code: code(secret) }), { ok: false, code: "second_step_unreadable" });
    assert.deepEqual(await signIn({ password: "wrong-password-entirely" }), { ok: false });
    assert.equal(await secondStepState(fx.adminUserId), "unreadable");
  });

  test("rubbish, an empty value and a value copied from another account are all refused, whatever the role", async () => {
    const theirs = sealStored(fx.adminUserId, { secret: Buffer.alloc(20, 7), lastStep: 0 })!;
    for (const value of ["", "rubbish", theirs]) {
      await q("update app_user set totp_secret = $1 where id = $2", [value, fx.engineerUserId]);
      assert.deepEqual(await signIn({ email: "engineer@fixture.example.invalid", code: code(Buffer.alloc(20, 7)) }), { ok: false, code: "second_step_unreadable" }, value);
    }
  });

  test("a database that cannot be read is an error, not a sign-in", async () => {
    setDbForTesting(null);
    await assert.rejects(() => checkSecondStep(fx.adminUserId, "123456"));
    setDbForTesting(conn.db as never);
    await assert.rejects(() => checkSecondStep("00000000-0000-4000-8000-000000000000", "123456"));
  });
});

describe("turning it on", () => {
  test("needs the password, then a right code, and only then is anything stored", async () => {
    const s = await session();
    assert.equal((await startSecondStep({ session: s, password: "wrong-password-entirely", now: NOW })).ok, false);
    const started = await startSecondStep({ session: s, password: PASSWORD, now: NOW });
    assert.ok(started.ok);
    assert.equal((await row()).totp_secret, null, "started is not on");
    assert.ok((await signIn()).ok, "and sign-in is unchanged meanwhile");
    assert.equal((await turnOnSecondStep({ session: s, setup: started.setup, code: "abcdef", now: NOW })).ok, false);
    assert.equal((await row()).totp_secret, null);
    assert.deepEqual(await audits(), []);
  });

  test("ends every session, stores nothing readable, and is recorded without the secret", async () => {
    const before = await row();
    const secret = await turnOn();
    const now = await row();
    assert.equal(now.session_version, before.session_version + 1);
    assert.deepEqual(openStored(fx.adminUserId, now.totp_secret!)!.secret, secret);
    const log = await audits();
    assert.deepEqual(log, [{ kind: "account.second_step.on", actor_user_id: fx.adminUserId, subject_id: fx.adminUserId, detail: null }]);
  });

  test("a stale page, another account's set-up, an old one and a second press change nothing", async () => {
    const s = await session();
    const started = await startSecondStep({ session: s, password: PASSWORD, now: NOW });
    assert.ok(started.ok);
    const { openSetup } = await import("../../src/lib/auth/second-step-secret");
    const secret = openSetup(fx.adminUserId, started.setup)!.secret;
    const attempt = (over: object) => turnOnSecondStep({ session: s, setup: started.setup, code: code(secret), now: NOW, ...over });

    const other = await session();
    (other as { user: { id: string } }).user.id = fx.engineerUserId;
    assert.equal((await attempt({ session: other })).ok, false, "somebody else's set-up");
    const muchLater = new Date(NOW.getTime() + 16 * 60_000);
    assert.equal((await attempt({ now: muchLater, code: code(secret, muchLater) })).ok, false, "run out");
    assert.equal((await row()).totp_secret, null);

    const both = await Promise.all([attempt({}), attempt({})]);
    assert.equal(both.filter((r) => r.ok).length, 1, "two presses, one change");
    const kept = (await row()).totp_secret;
    assert.equal((await attempt({ session: await session(), code: code(secret, later(1)) })).ok, false, "the old page is dead");
    assert.equal((await startSecondStep({ session: await session(), password: PASSWORD, now: NOW })).ok, false, "already on");
    assert.equal((await row()).totp_secret, kept);
    assert.equal((await audits()).length, 1);
  });

  test("is for office accounts only", async () => {
    for (const id of [fx.engineerUserId, fx.agentUserId]) {
      const s = await session(id);
      assert.equal((await startSecondStep({ session: s, password: PASSWORD, now: NOW })).ok, false);
      assert.equal((await turnOnSecondStep({ session: s, setup: "x", code: "123456", now: NOW })).ok, false);
      assert.equal((await turnOffSecondStep({ session: s, password: PASSWORD, code: "123456", now: NOW })).ok, false);
    }
  });

  test("with no usable server secret it is refused in words", async () => {
    const s = await session();
    process.env.AUTH_SECRET = "short";
    const result = await startSecondStep({ session: s, password: PASSWORD, now: NOW });
    assert.ok(!result.ok && /AUTH_SECRET/.test(result.error));
  });
});

describe("turning it off", () => {
  test("needs the password and an unused code together", async () => {
    const secret = await turnOn();
    const s = await session();
    const off = (password: string, typed: string, now = NOW) => turnOffSecondStep({ session: s, password, code: typed, now });
    assert.equal((await off("wrong-password-entirely", code(secret))).ok, false);
    assert.equal((await off(PASSWORD, "")).ok, false);
    assert.ok((await signIn({ code: code(secret) })).ok);
    assert.equal((await off(PASSWORD, code(secret))).ok, false, "already used to sign in");
    assert.equal(await secondStepState(fx.adminUserId), "on");
    assert.deepEqual(await off(PASSWORD, code(secret, later(1)), later(1)), { ok: true });
    assert.equal((await row()).totp_secret, null);
    assert.ok((await signIn()).ok, "back to a password alone");
    assert.deepEqual((await audits()).map((a) => a.kind), ["account.second_step.on", "account.second_step.off"]);
  });
});

describe("the terminal route for a lost phone", () => {
  const run = (text: string, params: unknown[]) => q(text, params);

  test("clears the one named account, ends its sessions and records it; anyone else is untouched", async () => {
    await turnOn();
    const theirs = sealStored(fx.engineerUserId, { secret: Buffer.alloc(20, 7), lastStep: 0 })!;
    await q("update app_user set totp_secret = $1 where id = $2", [theirs, fx.engineerUserId]);
    const before = await row();

    assert.equal(await clearSecondStep(run, "nobody@fixture.example.invalid"), false);
    assert.equal(await clearSecondStep(run, "%"), false);
    assert.equal(await clearSecondStep(run, " ADMIN@fixture.example.invalid "), true);

    const after = await row();
    assert.equal(after.totp_secret, null);
    assert.equal(after.session_version, before.session_version + 1);
    assert.equal((await row(fx.engineerUserId)).totp_secret, theirs);
    assert.ok((await signIn()).ok, "the password is unchanged");
    assert.equal(await clearSecondStep(run, ADMIN), false, "a second run does nothing");
    const log = await audits();
    assert.deepEqual(log.map((a) => a.kind), ["account.second_step.on", "account.second_step.reset"]);
    assert.equal(log[1].subject_id, fx.adminUserId);
  });
});

test("suspending an agency user ends their sessions for good, so letting them back in does not revive one", async () => {
  const before = await row(fx.agentUserId);
  assert.ok(await setOrganisationUserActive(fx.organisationId, fx.agentUserId, false));
  assert.ok(await setOrganisationUserActive(fx.organisationId, fx.agentUserId, true));
  assert.equal((await row(fx.agentUserId)).session_version, before.session_version + 1);
});
