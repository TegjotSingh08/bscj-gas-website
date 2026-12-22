/**
 * What the pilot does while its build and its schema disagree, and whether a
 * restore point really brings back what was there.
 *
 * On 16 December 2026 a build that expects 22 migrations was deployed over a
 * database that has 16. `docs/PILOT_RECOVERY.md` compares going back with going
 * forward; these are the facts it rests on. Disposable PostgreSQL only.
 */

import { after, before, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";

import { assertDisposable, connect, DISPOSABLE_URL, start, stop, type Connection } from "../support/disposable-postgres";

let sends = 0;
mock.module("@/lib/email/send", {
  namedExports: {
    sendOutboxEmail: async () => {
      sends += 1;
      return { status: "sent", id: "never-expected" };
    },
    internalNotificationRecipient: () => "bscj@fixture.example.invalid",
    MAX_ATTACHMENT_BYTES: 15 * 1024 * 1024,
  },
});

const { setDbForTesting } = await import("../../src/lib/db/client");
const { persistWebsiteBooking } = await import("../../src/lib/jobs/persist-booking");
const { drainOutbox, LEASE_SECONDS, MAX_ATTEMPTS, retryFailedNotification } = await import("../../src/lib/notifications/outbox");
const { authenticateUser, currentIdentity } = await import("../../src/lib/auth/app-user");
const { seed } = await import("../support/fixtures");

const PILOT_APPLIED = 16;
const SNAPSHOT = "bscj_disposable_snapshot";
const folders: string[] = [];
let conn: Connection;
let messageId: string;
let actorUserId: string;

function firstMigrations(count: number): string {
  const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { tag: string }[] };
  const entries = journal.entries.slice(0, count);
  const folder = mkdtempSync(path.join(tmpdir(), "bscj-recovery-"));
  folders.push(folder);
  mkdirSync(path.join(folder, "meta"));
  for (const { tag } of entries) copyFileSync(`drizzle/${tag}.sql`, path.join(folder, `${tag}.sql`));
  writeFileSync(path.join(folder, "meta", "_journal.json"), JSON.stringify({ version: "7", dialect: "postgresql", entries }));
  return folder;
}

/** Every row of every table, by table. Two equal results mean nothing was lost, added or altered. */
async function fingerprint(connection: Connection): Promise<Record<string, string>> {
  const tables = await connection.client.query<{ t: string }>(
    `select table_name as t from information_schema.tables where table_schema = 'public' order by 1`,
  );
  const out: Record<string, string> = {};
  for (const { t } of tables.rows) {
    const { rows } = await connection.client.query<{ r: string }>(`select row_to_json(x)::text as r from "${t}" x order by 1`);
    out[t] = `${rows.length}:${createHash("sha256").update(rows.map((r) => r.r).join("\n")).digest("hex")}`;
  }
  return out;
}

/** The local stand-in for a restore point. The source must have no connections open. */
async function onServer(statements: string[]): Promise<void> {
  assertDisposable(DISPOSABLE_URL);
  const url = new URL(DISPOSABLE_URL);
  url.pathname = "/postgres";
  const client = new Client({ connectionString: url.toString() });
  await client.connect();
  try {
    for (const statement of statements) await client.query(statement);
  } finally {
    await client.end();
  }
}

async function open(): Promise<void> {
  conn = await connect();
  setDbForTesting(conn.db as never);
}

async function message(): Promise<{ state: string; attempts: number; last_error: string | null }> {
  const { rows } = await conn.client.query(`select state::text, attempts, last_error from outbound_email where id = $1`, [messageId]);
  return rows[0];
}

/** Time passing, as the next scheduled run would find it. */
async function passLease(): Promise<void> {
  await conn.client.query(`update outbound_email set updated_at = now() - make_interval(secs => $1) where id = $2`, [LEASE_SECONDS + 1, messageId]);
}

const booking = (key: string) => ({
  reference: "BSCJ-RECOV1",
  idempotencyKey: key,
  calendarEventId: `fixture${key}`,
  customerType: "landlord" as const,
  fullName: "Fictional Customer",
  email: "customer@fixture.example.invalid",
  phone: "07700900002",
  houseOrName: "7",
  street: "Fictional Road",
  town: "Wolverhampton",
  postcode: "WV99 1AA",
  productId: "cp12" as const,
  applianceCount: 1,
  extraAppliances: 0,
  extraAppliancePrice: 15,
  priceTotal: 45,
  appointmentStart: new Date("2027-01-12T10:00:00Z"),
  appointmentEnd: new Date("2027-01-12T10:45:00Z"),
  durationMinutes: 45,
});

before(async () => {
  await start();
  await open();
  await conn.client.query(`drop schema public cascade; drop schema drizzle cascade; create schema public`);
  await migrate(conn.db as never, { migrationsFolder: firstMigrations(PILOT_APPLIED) });
  const fixture = await seed(conn);
  actorUserId = fixture.adminUserId;
  const queued = await conn.client.query<{ id: string }>(
    `insert into outbound_email (idempotency_key, kind, recipient, job_id) values ('recovery-fixture', 'tenant-scheduling-invitation', 'tenant', $1) returning id`,
    [fixture.jobId],
  );
  messageId = queued.rows[0].id;
});

after(async () => {
  setDbForTesting(null);
  await conn.close();
  await stop();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

describe("the current build on the 16-migration schema", () => {
  test("nobody can sign in, and an open session stops resolving, the office included", async () => {
    await assert.rejects(() => authenticateUser("admin@fixture.example.invalid", "any"));
    await assert.rejects(() => currentIdentity(actorUserId));
  });

  test("a website booking is not recorded, and says so rather than half-writing", async () => {
    const held = await fingerprint(conn);
    const result = await persistWebsiteBooking(booking("11111111-1111-4111-8111-111111111111"));
    assert.equal(result.status, "failed");
    assert.deepEqual(await fingerprint(conn), held, "nothing was written, customer and property included");
  });

  /*
    The harm that outlives the mismatch. The claim is a narrow update that still
    works, so it spends an attempt; loading the job then fails. Five runs, 75
    minutes on the pilot's schedule, and the message is out of attempts.
  */
  test("each worker run spends an attempt on a job message and sends nothing", async () => {
    for (let run = 1; run <= MAX_ATTEMPTS; run += 1) {
      const report = await drainOutbox();
      assert.equal(report.claimed, 1);
      assert.equal(report.stillQueued, 1);
      assert.deepEqual(await message(), { state: "pending", attempts: run, last_error: null });
      await passLease();
    }
    assert.equal(sends, 0);
  });

  test("a fifth attempt still inside its lease is left alone", async () => {
    await conn.client.query(`update outbound_email set updated_at = now() where id = $1`, [messageId]);
    await drainOutbox();
    assert.equal((await message()).state, "pending");
    await passLease();
  });

  test("once spent it is marked failed, and it cannot be retried until the schema matches", async () => {
    const report = await drainOutbox();
    assert.equal(report.considered, 0);
    assert.deepEqual(await message(), { state: "failed", attempts: MAX_ATTEMPTS, last_error: "interrupted" });
    assert.equal(sends, 0, "giving up sends nothing");
    assert.equal((await retryFailedNotification({ id: messageId, actorUserId })).ok, false);
  });
});

describe("migrating forward, then going back to the restore point", () => {
  test("the restore brings back every row; what was written after it is lost", async () => {
    const atRestorePoint = await fingerprint(conn);
    await conn.close();
    await onServer([`create database ${SNAPSHOT} template bscj_disposable_test`]);

    await open();
    await migrate(conn.db as never, { migrationsFolder: path.resolve("drizzle") });
    const saved = await persistWebsiteBooking(booking("22222222-2222-4222-8222-222222222222"));
    assert.equal(saved.status, "created", "the same call works once the schema matches");
    assert.equal((await currentIdentity(actorUserId))?.role, "admin", "and so does an open session");
    assert.equal((await retryFailedNotification({ id: messageId, actorUserId })).ok, true);
    assert.deepEqual(await message(), { state: "pending", attempts: 0, last_error: null });
    await conn.close();

    await onServer([`drop database bscj_disposable_test`, `alter database ${SNAPSHOT} rename to bscj_disposable_test`]);
    await open();
    assert.deepEqual(await fingerprint(conn), atRestorePoint);
    const { rows } = await conn.client.query(`select 1 from job where idempotency_key = '22222222-2222-4222-8222-222222222222'`);
    assert.equal(rows.length, 0, "a booking taken after the restore point is not in it");
  });
});
