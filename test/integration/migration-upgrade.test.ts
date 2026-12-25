import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { migrate } from "drizzle-orm/node-postgres/migrator";

import {
  connect,
  DISPOSABLE_URL,
  assertDisposable,
  start,
  stop,
  type Connection,
} from "../support/disposable-postgres";

/**
 * The upgrade path, not the fresh build.
 *
 * **Why the fresh build proved nothing.** Every other test here starts from an
 * empty database and applies `0000`–`0012` in one run. On an empty database
 * there is no newest `created_at` to compare against, so the migrator's
 * `!lastDbMigration ||` short-circuits and **every** migration applies
 * regardless of its timestamp. The whole suite was green while the pilot
 * could not be upgraded at all.
 *
 * The pilot is not an empty database. It is a database that already has
 * `0000`–`0009`, whose newest `created_at` is `0009`'s `1790500000000`, and
 * `drizzle-orm/pg-core/dialect.js` decides what to do next with one
 * comparison:
 *
 * ```js
 * if (!lastDbMigration || Number(lastDbMigration.created_at) < migration.folderMillis) {
 * ```
 *
 * `0010`, `0011` and `0012` had been generated with their real timestamps
 * (22–23 September) while `0008` and `0009` carried hand-picked round numbers
 * running ahead of real time (26–27 September). All three lost that
 * comparison, so all three were skipped — silently, with exit code zero, on
 * every run.
 *
 * So these tests build the pilot's actual state and upgrade it:
 *
 * 1. Empty the database completely — schema and migration table.
 * 2. Apply `0000`–`0009` only, through the real migrator, from a journal
 *    truncated to those ten entries. That is the pilot baseline, byte for
 *    byte the same SQL the owner ran.
 * 3. Run **the owner's actual command**, `npm run db:migrate`, against it.
 * 4. Check what is really there afterwards: the table, its two later columns,
 *    the recorded hashes, and the counts `db:status` will print.
 *
 * One test also proves the defect, by staging the same baseline and running
 * the migrator with the **original broken timestamps** — so the thing this
 * repair fixes is demonstrated rather than described.
 *
 * Disposable PostgreSQL only. `assertDisposable` is re-checked before the
 * command is spawned, because that step hands a connection string to a
 * subprocess and the one mistake worth making impossible is that subprocess
 * reaching a real database.
 */

let conn: Connection;

/** What the owner's baseline is: `0000`–`0009`, and nothing after. */
const BASELINE_COUNT = 10;

/** Everything on disk. */
const JOURNAL = JSON.parse(
  readFileSync("drizzle/meta/_journal.json", "utf8"),
) as { entries: { idx: number; when: number; tag: string; breakpoints: boolean }[] };

const ALL_COUNT = JOURNAL.entries.length;

/** The newest entry, so the guard's line can be checked without a hardcoded tag. */
const NEWEST = JOURNAL.entries[ALL_COUNT - 1];

/**
 * The owner's deployed baseline, as of 2 October 2026.
 *
 * `0000`–`0012` are applied to the pilot and the deployment is live against
 * them — owner-reported, and the reason this file now tests two upgrades
 * rather than one. The first is the historical `0009` → `0012` path, kept
 * because it is what proved the journal defect; the second is the one that
 * matters next.
 */
const DEPLOYED_COUNT = 13;

/**
 * The pilot as the owner reported it on 5 October 2026: `0000`–`0013` applied
 * (14 of 14). This is the baseline `0014` is upgraded from, and it is what the
 * last describe in this file stages.
 */
const PILOT_COUNT = 14;

before(async () => {
  await start();
  conn = await connect();
});

after(async () => {
  await conn.close();
  await stop();
});

async function rows<T extends Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const result = await conn.client.query<T>(sql, params);
  return result.rows;
}

async function count(sql: string): Promise<number> {
  const [row] = await rows<{ n: string }>(sql);
  return Number(row.n);
}

/** The counts `db:status` prints, from the same queries it uses. */
async function shape(): Promise<{ tables: number; enums: number }> {
  return {
    tables: await count(
      `select count(*)::text as n from information_schema.tables
        where table_schema = 'public'`,
    ),
    enums: await count(
      `select count(*)::text as n from pg_type t
         join pg_namespace n on n.oid = t.typnamespace
        where n.nspname = 'public' and t.typtype = 'e'`,
    ),
  };
}

type AppliedRow = { hash: string; created_at: string };

async function applied(): Promise<AppliedRow[]> {
  const present = await count(
    `select count(*)::text as n from information_schema.tables
      where table_schema = 'drizzle' and table_name = '__drizzle_migrations'`,
  );
  if (present === 0) return [];
  return rows<AppliedRow>(
    `select hash, created_at from drizzle.__drizzle_migrations order by created_at`,
  );
}

/** drizzle-kit's own hash: SHA-256 of the migration file, unmodified. */
function hashOf(tag: string): string {
  return createHash("sha256")
    .update(readFileSync(`drizzle/${tag}.sql`, "utf8"))
    .digest("hex");
}

/**
 * Back to nothing — schema and migration ledger both.
 *
 * `reset()` in the harness truncates rows and keeps the schema, which is the
 * right thing between ordinary tests and useless here: the point is to not
 * have `0010` onwards in the database at all.
 */
async function emptyTheDatabase(): Promise<void> {
  assertDisposable(DISPOSABLE_URL);
  await conn.client.query(`drop schema if exists public cascade`);
  await conn.client.query(`drop schema if exists drizzle cascade`);
  await conn.client.query(`create schema public`);
}

/**
 * A migrations folder holding only the entries named, with timestamps that
 * can be overridden.
 *
 * The SQL files are copied unchanged — the pilot ran these exact bytes, and a
 * test that rewrote them would be testing something else.
 */
function stageFolder(options: {
  upTo: number;
  overrideWhen?: Record<string, number>;
}): string {
  const folder = mkdtempSync(path.join(tmpdir(), "bscj-journal-"));
  mkdirSync(path.join(folder, "meta"));

  const entries = JOURNAL.entries.slice(0, options.upTo).map((entry) => ({
    ...entry,
    when: options.overrideWhen?.[entry.tag] ?? entry.when,
  }));

  for (const entry of entries) {
    copyFileSync(`drizzle/${entry.tag}.sql`, path.join(folder, `${entry.tag}.sql`));
  }

  writeFileSync(
    path.join(folder, "meta", "_journal.json"),
    JSON.stringify({ version: "7", dialect: "postgresql", entries }, null, 2),
  );

  return folder;
}

/** The pilot's state: `0000`–`0009` applied, through the real migrator. */
async function stagePilotBaseline(): Promise<void> {
  await emptyTheDatabase();
  await migrate(conn.db as never, {
    migrationsFolder: stageFolder({ upTo: BASELINE_COUNT }),
  });
}

/**
 * The owner's command, against the disposable database.
 *
 * **Both connection variables are set**, not just `DATABASE_URL`.
 * `resolveTarget` prefers `DATABASE_URL_UNPOOLED` when it is present, and
 * `drizzle.config.ts` loads `.env.local` for anything the environment has not
 * already supplied — so setting only one would leave a path by which the real
 * command could resolve a real database. Setting both closes it, and the
 * assertion above closes it again.
 */
function runOwnerMigrateCommand(): string {
  assertDisposable(DISPOSABLE_URL);
  return execFileSync("npm", ["run", "--silent", "db:migrate"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      DATABASE_URL: DISPOSABLE_URL,
      DATABASE_URL_UNPOOLED: DISPOSABLE_URL,
      /* Development mode: pilot mode seals itself to `.env.pilot`. */
      BSCJ_PILOT: "",
    },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

describe("the pilot baseline, built the way the owner built it", () => {
  test("0000-0009 applied, and nothing of the certificate workflow present", async () => {
    await stagePilotBaseline();

    const ledger = await applied();
    assert.equal(ledger.length, BASELINE_COUNT, "ten migrations applied");
    assert.equal(
      Number(ledger[ledger.length - 1].created_at),
      1_790_500_000_000,
      "the newest created_at is 0009's — the number every later migration is compared against",
    );

    for (const [index, row] of ledger.entries()) {
      assert.equal(
        row.hash,
        hashOf(JOURNAL.entries[index].tag),
        `${JOURNAL.entries[index].tag} recorded the hash of the file on disk`,
      );
    }

    assert.equal(
      await count(
        `select count(*)::text as n from information_schema.tables
          where table_schema = 'public' and table_name = 'certificate_draft'`,
      ),
      0,
      "certificate_draft does not exist yet",
    );

    assert.deepEqual(
      await shape(),
      { tables: 24, enums: 22 },
      "24 tables and 22 enums — what db:status reports on the pilot today",
    );
  });
});

describe("the defect, demonstrated against the baseline", () => {
  test("the original timestamps are skipped in silence, applying nothing", async () => {
    await stagePilotBaseline();

    /*
      The three values as they were committed. Every one of them is lower
      than `0009`'s `1790500000000`.
    */
    const asShipped = stageFolder({
      upTo: DEPLOYED_COUNT,
      overrideWhen: {
        "0010_engineer_certificate_drafts": 1_790_036_674_090,
        "0011_certificate_submission_lease": 1_790_037_869_192,
        "0012_certificate_draft_signatures": 1_790_196_713_112,
      },
    });

    /* It does not throw. That is the whole problem. */
    await migrate(conn.db as never, { migrationsFolder: asShipped });

    assert.equal(
      (await applied()).length,
      BASELINE_COUNT,
      "still ten applied — the migrator reported success and did nothing",
    );
    assert.equal(
      await count(
        `select count(*)::text as n from information_schema.tables
          where table_schema = 'public' and table_name = 'certificate_draft'`,
      ),
      0,
      "certificate_draft was never created",
    );
    assert.deepEqual(await shape(), { tables: 24, enums: 22 });
  });

  test("the drizzle-kit CLI skips them too, not just the in-process migrator", async () => {
    /*
      **Worth proving separately.** The test above calls `migrate()` from
      `drizzle-orm/node-postgres/migrator`, which is where the `<` comparison
      lives. The owner does not run that — they run `drizzle-kit migrate`, and
      a repair aimed at the wrong code path would be worthless.

      So the CLI itself is pointed at a folder holding the original broken
      journal, through a temporary config beside the real one (it has to be
      inside the repository for `drizzle-kit`'s own types and `node_modules`
      to resolve). It is removed again whatever happens.
    */
    await stagePilotBaseline();

    const broken = stageFolder({
      upTo: DEPLOYED_COUNT,
      overrideWhen: {
        "0010_engineer_certificate_drafts": 1_790_036_674_090,
        "0011_certificate_submission_lease": 1_790_037_869_192,
        "0012_certificate_draft_signatures": 1_790_196_713_112,
      },
    });

    assertDisposable(DISPOSABLE_URL);
    const configPath = path.resolve(`drizzle.broken-journal.${process.pid}.config.ts`);
    writeFileSync(
      configPath,
      `import type { Config } from "drizzle-kit";\n` +
        `export default {\n` +
        `  schema: "./src/lib/db/schema.ts",\n` +
        `  out: ${JSON.stringify(broken)},\n` +
        `  dialect: "postgresql",\n` +
        `  dbCredentials: { url: ${JSON.stringify(DISPOSABLE_URL)} },\n` +
        `} satisfies Config;\n`,
    );

    let cliOutput = "";
    try {
      cliOutput = execFileSync(
        "npx",
        ["drizzle-kit", "migrate", `--config=${configPath}`],
        {
          cwd: process.cwd(),
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
    } finally {
      rmSync(configPath, { force: true });
    }

    assert.equal(
      (await applied()).length,
      BASELINE_COUNT,
      `drizzle-kit migrate exited successfully and applied nothing; output:\n${cliOutput}`,
    );
    assert.equal(
      await count(
        `select count(*)::text as n from information_schema.tables
          where table_schema = 'public' and table_name = 'certificate_draft'`,
      ),
      0,
      "the CLI shares the comparison — this is the pilot's exact symptom",
    );
  });

  test("the repaired timestamps are exactly what the comparison needs", () => {
    /*
      Not a date check. `when` is an ordinal here, and the only requirement is
      that each of the three is greater than the newest already applied.
    */
    const byTag = new Map(JOURNAL.entries.map((e) => [e.tag, e.when]));
    const nine = byTag.get("0009_one_active_cycle_per_service")!;
    for (const tag of [
      "0010_engineer_certificate_drafts",
      "0011_certificate_submission_lease",
      "0012_certificate_draft_signatures",
    ]) {
      assert.ok(byTag.get(tag)! > nine, `${tag} must be after 0009`);
    }
  });
});

describe("the owner's command, run against the baseline", () => {
  test("npm run db:migrate applies all three and says what it checked", async () => {
    await stagePilotBaseline();

    const output = runOwnerMigrateCommand();

    /*
      The preflight guard runs first and prints one line. Its silence was the
      original sin; a gate that also said nothing would repeat it.
    */
    assert.match(
      output,
      new RegExp(
        `Journal\\s+: ${ALL_COUNT} migrations, ordered, newest ${NEWEST.tag}`,
      ),
      `the guard reported the journal it approved; got:\n${output}`,
    );

    const ledger = await applied();
    assert.equal(ledger.length, ALL_COUNT, `${ALL_COUNT} of ${ALL_COUNT} applied`);
  });

  test("every recorded hash matches the file on disk, in order", async () => {
    const ledger = await applied();
    assert.equal(ledger.length, ALL_COUNT);
    for (const [index, row] of ledger.entries()) {
      const entry = JOURNAL.entries[index];
      assert.equal(row.hash, hashOf(entry.tag), `${entry.tag} hash`);
      assert.equal(
        Number(row.created_at),
        entry.when,
        `${entry.tag} created_at is its journal timestamp`,
      );
    }
  });

  test("certificate_draft exists, with its lease and signature columns", async () => {
    const columns = await rows<{ column_name: string; data_type: string; is_nullable: string }>(
      `select column_name, data_type, is_nullable
         from information_schema.columns
        where table_schema = 'public' and table_name = 'certificate_draft'
        order by column_name`,
    );
    assert.ok(columns.length > 0, "the table was created by 0010");

    const byName = new Map(columns.map((c) => [c.column_name, c]));

    /* 0010 — the table itself. */
    for (const name of [
      "id",
      "job_id",
      "agent_organisation_id",
      "fields",
      "revision",
      "updated_by",
      "created_at",
      "updated_at",
      "submission_key",
      "submitted_document_id",
      "submitted_at",
    ]) {
      assert.ok(byName.has(name), `0010 column ${name}`);
    }

    /* 0011 — the submission lease. */
    const lease = byName.get("submission_started_at");
    assert.ok(lease, "0011 applied: submission_started_at is present");
    assert.equal(lease.data_type, "timestamp with time zone");
    assert.equal(lease.is_nullable, "YES");

    /* 0012 — the signatures. */
    const signatures = byName.get("signatures");
    assert.ok(signatures, "0012 applied: signatures is present");
    assert.equal(signatures.data_type, "jsonb");
    assert.equal(
      signatures.is_nullable,
      "YES",
      "nullable, so no existing row was rewritten",
    );

    /* And the constraints 0010 carried, not just its columns. */
    const indexes = await rows<{ indexname: string }>(
      `select indexname from pg_indexes
        where schemaname = 'public' and tablename = 'certificate_draft'`,
    );
    const names = indexes.map((i) => i.indexname);
    assert.ok(
      names.includes("certificate_draft_job_key"),
      "the one-draft-per-job unique index",
    );
    assert.ok(names.includes("certificate_draft_organisation_idx"));

    const keys = await rows<{ conname: string }>(
      `select conname from pg_constraint
        where conrelid = 'public.certificate_draft'::regclass and contype = 'f'`,
    );
    assert.equal(keys.length, 4, "four foreign keys, as 0010 declares");
  });

  test("the counts are the ones db:status will print", async () => {
    assert.deepEqual(
      await shape(),
      { tables: 37, enums: 24 },
      "37 tables and 24 enums: the whole chain, through 0022",
    );
  });

  test("a second run changes nothing", async () => {
    const before = await applied();

    const output = runOwnerMigrateCommand();
    assert.match(output, new RegExp(`${ALL_COUNT} migrations, ordered`));

    const after = await applied();
    assert.equal(after.length, before.length, "no row was added");
    assert.deepEqual(
      after.map((r) => r.hash),
      before.map((r) => r.hash),
      "and none was rewritten",
    );
    assert.deepEqual(await shape(), { tables: 37, enums: 24 });

    /*
      The ledger has one row per migration and no duplicate of any of them,
      which is the failure a second run would produce if the comparison were
      wrong in the other direction.
    */
    assert.equal(
      await count(
        `select count(*)::text as n from (
           select hash from drizzle.__drizzle_migrations
            group by hash having count(*) > 1
         ) as duplicated`,
      ),
      0,
      "no migration is recorded twice",
    );
  });

  test("the application can use the table it just got", async () => {
    /*
      A column existing is not the same as the application being able to
      write it. This inserts through the real schema definition, which is the
      thing the deployed build uses, so a name or type disagreement between
      the migration and `schema.ts` would fail here.
    */
    const { certificateDrafts } = await import("../../src/lib/db/schema");
    const { seed } = await import("../support/fixtures");

    const fixture = await seed(conn);
    await conn.client.query(
      "update job set assigned_engineer_id = $1 where id = $2",
      [fixture.engineerUserId, fixture.jobId],
    );

    await (conn.db as never as {
      insert: (t: unknown) => { values: (v: unknown) => Promise<unknown> };
    })
      .insert(certificateDrafts)
      .values({
        jobId: fixture.jobId,
        agentOrganisationId: fixture.organisationId,
        fields: { certNo: "TEST-NOT-VALID-UPGRADE" },
        revision: 1,
        signatures: { issued: { dataUrl: "data:image/png;base64,AAAA", contentHash: "x" } },
        submissionStartedAt: new Date(),
      });

    const [row] = await rows<{ signatures: unknown; submission_started_at: string | null }>(
      `select signatures, submission_started_at from certificate_draft
        where job_id = $1`,
      [fixture.jobId],
    );
    assert.ok(row, "the draft was written");
    assert.ok(row.signatures, "the signature column round-trips");
    assert.ok(row.submission_started_at, "the lease column round-trips");
  });
});

describe("the guard stops a bad journal before the database is opened", () => {
  test("db:migrate refuses, and applies nothing, when the order is wrong", async () => {
    await stagePilotBaseline();
    const ledgerBefore = await applied();
    assert.equal(ledgerBefore.length, BASELINE_COUNT);

    /*
      The real journal is not touched. A copy carrying the original broken
      timestamps is put where the command reads it, by pointing the command
      at a working directory whose `drizzle/` is that copy — the guard reads
      `drizzle/meta/_journal.json` relative to the process, so this is the
      honest way to exercise it without editing the repository.
    */
    const sandbox = mkdtempSync(path.join(tmpdir(), "bscj-badjournal-"));
    const broken = stageFolder({
      upTo: ALL_COUNT,
      overrideWhen: {
        "0010_engineer_certificate_drafts": 1_790_036_674_090,
        "0011_certificate_submission_lease": 1_790_037_869_192,
        "0012_certificate_draft_signatures": 1_790_196_713_112,
      },
    });

    let failed = false;
    let message = "";
    try {
      execFileSync(
        "node",
        [
          "--experimental-strip-types",
          "--import",
          path.resolve("scripts/test-resolver.mjs"),
          path.resolve("scripts/check-migration-journal.mjs"),
        ],
        {
          cwd: sandbox,
          env: { ...process.env },
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
    } catch (error) {
      failed = true;
      const e = error as { stderr?: string; stdout?: string; status?: number };
      message = `${e.stdout ?? ""}${e.stderr ?? ""}`;
      assert.equal(e.status, 1, "a non-zero exit, so && stops the command");
    }
    assert.equal(failed, true, "a missing journal is refused");
    assert.match(message, /could not be read|not in a state/);

    /* Now with the broken journal actually in place. */
    mkdirSync(path.join(sandbox, "drizzle", "meta"), { recursive: true });
    copyFileSync(
      path.join(broken, "meta", "_journal.json"),
      path.join(sandbox, "drizzle", "meta", "_journal.json"),
    );
    for (const entry of JOURNAL.entries) {
      copyFileSync(
        `drizzle/${entry.tag}.sql`,
        path.join(sandbox, "drizzle", `${entry.tag}.sql`),
      );
    }

    let refused = false;
    let reason = "";
    try {
      execFileSync(
        "node",
        [
          "--experimental-strip-types",
          "--import",
          path.resolve("scripts/test-resolver.mjs"),
          path.resolve("scripts/check-migration-journal.mjs"),
        ],
        {
          cwd: sandbox,
          env: { ...process.env },
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
    } catch (error) {
      refused = true;
      const e = error as { stderr?: string; stdout?: string; status?: number };
      reason = `${e.stdout ?? ""}${e.stderr ?? ""}`;
      assert.equal(e.status, 1);
    }

    assert.equal(refused, true, "the guard refused the broken ordering");
    assert.match(reason, /0010_engineer_certificate_drafts/);
    assert.match(reason, /skipped silently/);
    assert.match(reason, /no database was opened/);

    assert.equal(
      (await applied()).length,
      BASELINE_COUNT,
      "and the database is untouched",
    );
  });
});

/* ==========================================================================
   The upgrade the owner is about to run
   --------------------------------------------------------------------------
   Everything above starts from `0009`, which is where the pilot was when the
   journal defect was found. It is not where the pilot is now: `0000`–`0012`
   are applied and deployed. So the path that matters next is `0012` → `0013`,
   and it gets its own staging rather than being assumed to follow.
   ========================================================================== */

/** The deployed pilot: `0000`–`0012` applied, through the real migrator. */
async function stageDeployedBaseline(): Promise<void> {
  await emptyTheDatabase();
  await migrate(conn.db as never, {
    migrationsFolder: stageFolder({ upTo: DEPLOYED_COUNT }),
  });
}

describe("upgrading from 0012 (the historical 13-applied baseline)", () => {
  test("the baseline is what the owner reported: 13 applied, 25 tables", async () => {
    await stageDeployedBaseline();

    const ledger = await applied();
    assert.equal(ledger.length, DEPLOYED_COUNT);
    assert.equal(
      Number(ledger[ledger.length - 1].created_at),
      1_790_800_000_000,
      "the newest created_at is 0012's — what 0013 is compared against",
    );
    assert.deepEqual(
      await shape(),
      { tables: 25, enums: 22 },
      "25 tables and 22 enums, exactly as db:status reported after the owner's run",
    );
    assert.equal(
      await count(
        `select count(*)::text as n from information_schema.tables
          where table_schema = 'public' and table_name = 'engineer_certificate_profile'`,
      ),
      0,
      "no profile table yet",
    );
  });

  test("0013's timestamp is strictly after the newest applied one", () => {
    /*
      The whole reason `0010`–`0012` could not be applied. Asserted here as
      the specific comparison rather than only as the general ordering rule,
      because this is the number the migrator will actually use.
    */
    const thirteen = JOURNAL.entries.find(
      (entry) => entry.tag === "0013_engineer_certificate_profile",
    );
    assert.ok(thirteen);
    assert.ok(
      thirteen.when > 1_790_800_000_000,
      `0013's when (${thirteen.when}) must be after 0012's 1790800000000`,
    );
  });

  test("npm run db:migrate applies everything outstanding after 0012 (0013 and 0014)", async () => {
    await stageDeployedBaseline();

    const output = runOwnerMigrateCommand();
    assert.match(
      output,
      new RegExp(
        `Journal\\s+: ${ALL_COUNT} migrations, ordered, newest ${NEWEST.tag}`,
      ),
      `the guard approved the journal; got:\n${output}`,
    );

    const ledger = await applied();
    assert.equal(ledger.length, ALL_COUNT, `${ALL_COUNT} of ${ALL_COUNT} applied`);

    /* Every earlier row is exactly as it was — nothing was re-run. */
    for (const [index, row] of ledger.entries()) {
      const entry = JOURNAL.entries[index];
      assert.equal(row.hash, hashOf(entry.tag), `${entry.tag} hash`);
      assert.equal(Number(row.created_at), entry.when, `${entry.tag} created_at`);
    }
  });

  test("engineer_certificate_profile exists, with every column as declared", async () => {
    const columns = await rows<{
      column_name: string;
      data_type: string;
      is_nullable: string;
    }>(
      `select column_name, data_type, is_nullable
         from information_schema.columns
        where table_schema = 'public'
          and table_name = 'engineer_certificate_profile'
        order by column_name`,
    );
    assert.ok(columns.length > 0, "0013 applied");

    const byName = new Map(columns.map((c) => [c.column_name, c]));

    assert.equal(byName.get("user_id")?.is_nullable, "NO");
    assert.equal(byName.get("address_lines")?.data_type, "jsonb");

    /*
      **The identifiers are text.** This is the assertion that stops a future
      migration quietly making one of them numeric: given `bigint`,
      `07512851193` becomes 7512851193 and the certificate carries a telephone
      number nobody can ring.
    */
    for (const name of [
      "print_name",
      "company_name",
      "postcode",
      "phone",
      "gas_safe_number",
      "id_card_number",
    ]) {
      const column = byName.get(name);
      assert.ok(column, `${name} is present`);
      assert.equal(column.data_type, "text", `${name} is text`);
      assert.equal(column.is_nullable, "YES", `${name} may be unknown`);
    }

    /* Two distinct columns, not one reused. */
    assert.ok(byName.has("gas_safe_number"));
    assert.ok(byName.has("id_card_number"));

    const indexes = await rows<{ indexname: string }>(
      `select indexname from pg_indexes
        where schemaname = 'public'
          and tablename = 'engineer_certificate_profile'`,
    );
    assert.ok(
      indexes.map((i) => i.indexname).includes(
        "engineer_certificate_profile_user_key",
      ),
      "one profile per account, enforced by the database",
    );

    const keys = await rows<{ conname: string }>(
      `select conname from pg_constraint
        where conrelid = 'public.engineer_certificate_profile'::regclass
          and contype = 'f'`,
    );
    assert.equal(keys.length, 2, "the account and the editor");
  });

  test("the counts are the ones db:status will print after the upgrade", async () => {
    assert.deepEqual(
      await shape(),
      { tables: 37, enums: 24 },
      "37 tables, 24 enums: the whole chain",
    );
  });

  test("a repeat run is a no-op", async () => {
    const before = await applied();

    const output = runOwnerMigrateCommand();
    assert.match(output, new RegExp(`${ALL_COUNT} migrations, ordered`));

    const after = await applied();
    assert.equal(after.length, before.length, "no row was added");
    assert.deepEqual(
      after.map((r) => r.hash),
      before.map((r) => r.hash),
      "and none was rewritten",
    );
    assert.deepEqual(
      after.map((r) => r.created_at),
      before.map((r) => r.created_at),
    );
    assert.deepEqual(await shape(), { tables: 37, enums: 24 });
    assert.equal(
      await count(
        `select count(*)::text as n from (
           select hash from drizzle.__drizzle_migrations
            group by hash having count(*) > 1
         ) as duplicated`,
      ),
      0,
      "no migration is recorded twice",
    );
  });

  test("the application can write a profile through the real schema", async () => {
    /*
      A column existing is not the same as the application being able to use
      it. This goes through `schema.ts`, so a name or type disagreement
      between the migration and the definition the deployed build uses would
      fail here.
    */
    const { engineerCertificateProfiles } = await import(
      "../../src/lib/db/schema"
    );
    const { seed } = await import("../support/fixtures");
    const fixture = await seed(conn);

    await (conn.db as never as {
      insert: (t: unknown) => { values: (v: unknown) => Promise<unknown> };
    })
      .insert(engineerCertificateProfiles)
      .values({
        userId: fixture.engineerUserId,
        printName: "A. Fixture-Engineer",
        companyName: "Fixture Gas Ltd",
        addressLines: ["Unit 11b, Fixture Estate"],
        postcode: "WV1 1AA",
        phone: "07000000001",
        gasSafeNumber: "111111",
        idCardNumber: "222222",
      });

    const [row] = await rows<{
      phone: string;
      gas_safe_number: string;
      id_card_number: string;
      address_lines: unknown;
    }>(
      `select phone, gas_safe_number, id_card_number, address_lines
         from engineer_certificate_profile where user_id = $1`,
      [fixture.engineerUserId],
    );
    assert.ok(row);
    assert.equal(row.phone, "07000000001", "stored as the string it was given");
    assert.equal(row.gas_safe_number, "111111");
    assert.equal(row.id_card_number, "222222");
    assert.deepEqual(row.address_lines, ["Unit 11b, Fixture Estate"]);
  });

  test("reversing 0013 leaves every certificate alone", async () => {
    /*
      The down file's claim, run rather than described — the pattern
      `migration-rollback.test.ts` established.
    */
    const documents = await count(
      `select count(*)::text as n from document`,
    );

    // Newest first: 0018's table goes before the count below is taken.
    await conn.client.query(readFileSync("drizzle/down/0022_website_sources_and_further_work_billing.down.sql", "utf8"));
    await conn.client.query(readFileSync("drizzle/down/0021_tenant_mobile_messaging.down.sql", "utf8"));
    await conn.client.query(readFileSync("drizzle/down/0020_portfolio_import_links.down.sql", "utf8"));
    await conn.client.query(readFileSync("drizzle/down/0018_monthly_agency_billing.down.sql", "utf8"));
    await conn.client.query(
      readFileSync(
        "drizzle/down/0013_engineer_certificate_profile.down.sql",
        "utf8",
      ),
    );

    assert.equal(
      await count(
        `select count(*)::text as n from information_schema.tables
          where table_schema = 'public' and table_name = 'engineer_certificate_profile'`,
      ),
      0,
      "the profile table is gone",
    );
    assert.equal(
      await count(`select count(*)::text as n from document`),
      documents,
      "and every document is exactly as it was",
    );
    assert.deepEqual(await shape(), { tables: 31, enums: 24 });
  });
});


/* ==========================================================================
   The upgrade after that: 0013 -> 0014 (returning a record for correction)
   --------------------------------------------------------------------------
   The pilot is at 14 of 14. `0014` adds three nullable columns and a check to
   `document`. Staged exactly as the pilot is, **with documents already in
   it**, because the claim worth testing is that rows that exist today read as
   "not returned" afterwards and that nothing is rewritten.
   ========================================================================== */

describe("upgrading the deployed pilot from 14 applied (0013) to 23 (0014 to 0022)", () => {
  let seeded: { documentIds: string[]; jobId: string };

  test("the baseline is the owner's: 14 applied, newest is 0013's timestamp, no return columns", async () => {
    await emptyTheDatabase();
    await migrate(conn.db as never, {
      migrationsFolder: stageFolder({ upTo: PILOT_COUNT }),
    });

    const ledger = await applied();
    assert.equal(ledger.length, PILOT_COUNT);
    assert.equal(
      Number(ledger[ledger.length - 1].created_at),
      1_790_900_000_000,
      "the newest created_at is 0013's — what 0014 is compared against",
    );
    assert.deepEqual(await shape(), { tables: 26, enums: 22 });
    assert.equal(
      await count(
        `select count(*)::text as n from information_schema.columns
          where table_name = 'document' and column_name like 'return%'`,
      ),
      0,
    );

    /* Real rows, written the way the application wrote them before. */
    const { seed } = await import("../support/fixtures");
    const fixture = await seed(conn);
    seeded = { documentIds: fixture.documentIds, jobId: fixture.jobId };
    await conn.client.query(
      `insert into certificate_draft (job_id, fields, revision, submitted_document_id, submitted_at, submission_key)
       values ($1, '{"certNo":"X"}'::jsonb, 4, $2, now(), 'k')`,
      [fixture.jobId, fixture.documentIds[0]],
    );
  });

  test("0014's timestamp is strictly after the newest applied one", () => {
    const entry = JOURNAL.entries.find((e) => e.tag === "0014_document_returned_for_correction");
    assert.ok(entry);
    assert.ok(entry.when > 1_790_900_000_000, `0014's when (${entry.when}) must be after 0013's`);
    assert.equal(entry.idx, 14);
  });

  test("npm run db:migrate applies 0014 to 0022 and nothing else, leaving every earlier row alone", async () => {
    const before = await applied();
    const output = runOwnerMigrateCommand();
    assert.match(
      output,
      new RegExp(`Journal\\s+: ${ALL_COUNT} migrations, ordered, newest ${NEWEST.tag}`),
      `the guard approved the journal; got:\n${output}`,
    );

    const after = await applied();
    assert.equal(after.length, before.length + 9, "exactly nine migrations were applied");
    for (const [index, row] of before.entries()) {
      assert.equal(after[index].hash, row.hash, `row ${index} was not rewritten`);
      assert.equal(after[index].created_at, row.created_at);
    }
    const added = ["0014_document_returned_for_correction", "0015_payments_and_billing_automation", "0016_vacant_property_access", "0017_invoice_payer_per_agency", "0018_monthly_agency_billing", "0019_invoice_address_correction", "0020_portfolio_import_links", "0021_tenant_mobile_messaging", "0022_website_sources_and_further_work_billing"];
    for (const [offset, tag] of added.entries()) {
      assert.equal(after[before.length + offset].hash, hashOf(tag), tag);
      assert.equal(Number(after[before.length + offset].created_at), JOURNAL.entries[14 + offset].when, tag);
    }
    assert.deepEqual(await shape(), { tables: 37, enums: 24 }, "five tables (0015), one table (0016), two enums (0016) and two tables (0018, 0020), three tables (0022) were added; 0019 adds one column");
  });

  test("the columns are nullable, the old rows read as not returned, the draft is untouched", async () => {
    const columns = await rows<{ column_name: string; data_type: string; is_nullable: string }>(
      `select column_name, data_type, is_nullable from information_schema.columns
        where table_schema = 'public' and table_name = 'document' and column_name like 'return%'
        order by column_name`,
    );
    assert.deepEqual(
      columns.map((c) => [c.column_name, c.data_type, c.is_nullable]),
      [
        ["return_reason", "text", "YES"],
        ["returned_at", "timestamp with time zone", "YES"],
        ["returned_by", "uuid", "YES"],
      ],
    );

    const old = await rows<{ returned_at: unknown; returned_by: unknown; return_reason: unknown }>(
      `select returned_at, returned_by, return_reason from document where job_id = $1`,
      [seeded.jobId],
    );
    assert.equal(old.length, 2);
    for (const row of old) assert.deepEqual(row, { returned_at: null, returned_by: null, return_reason: null });

    const [draft] = await rows<{ revision: number; submitted_document_id: string }>(
      `select revision, submitted_document_id from certificate_draft where job_id = $1`,
      [seeded.jobId],
    );
    assert.equal(draft.revision, 4);
    assert.equal(draft.submitted_document_id, seeded.documentIds[0]);
  });

  test("the check refuses a return without its reason, and accepts a whole one", async () => {
    await assert.rejects(
      conn.client.query(`update document set returned_at = now() where id = $1`, [seeded.documentIds[0]]),
      /document_return_complete/,
    );
    await assert.rejects(
      conn.client.query(`update document set returned_at = now(), return_reason = '   ' where id = $1`, [
        seeded.documentIds[0],
      ]),
      /document_return_complete/,
    );
    await assert.rejects(
      conn.client.query(`update document set return_reason = 'reason only' where id = $1`, [seeded.documentIds[0]]),
      /document_return_complete/,
    );
    await conn.client.query(`update document set returned_at = now(), return_reason = 'fine' where id = $1`, [
      seeded.documentIds[0],
    ]);
    // And the application's own schema can read it back.
    const { documents } = await import("../../src/lib/db/schema");
    const got = await (conn.db as never as {
      select: () => { from: (t: unknown) => Promise<{ returnReason: string | null }[]> };
    })
      .select()
      .from(documents);
    assert.ok(got.some((d) => d.returnReason === "fine"));
  });

  test("a repeat run is a no-op", async () => {
    const before = await applied();
    runOwnerMigrateCommand();
    const after = await applied();
    assert.deepEqual(after, before);
  });

  test("0015: the payment tables exist, the one-live-attempt and one-event-id guards hold, and old invoices read as unpaid-by-nobody", async () => {
    const tables = await rows<{ table_name: string }>(
      `select table_name from information_schema.tables where table_schema = 'public'
         and table_name in ('payment_attempt','payment','provider_event','billing_hold','billing_attention') order by 1`,
    );
    assert.equal(tables.length, 5);

    const [{ paid_via }] = await rows<{ paid_via: string | null }>(
      `select (select column_default is null from information_schema.columns where table_name='invoice' and column_name='paid_via') as paid_via`,
    );
    assert.equal(paid_via, true, "a nullable column with no default: no existing row was rewritten");

    // Guards, exercised with real rows on the upgraded schema.
    const { seed: seedFixture } = await import("../support/fixtures");
    await emptyThenReseed();
    async function emptyThenReseed() {
      await conn.client.query(`truncate table ${["billing_attention","billing_hold","provider_event","payment","payment_attempt"].join(", ")} cascade`);
    }
    void seedFixture;
    await conn.client.query(
      `insert into customer (type, name) values ('landlord', 'Guard Test')`,
    );
    const { rows: c } = await conn.client.query<{ id: string }>(`select id from customer order by created_at desc limit 1`);
    const { rows: inv } = await conn.client.query<{ id: string }>(
      `insert into invoice (billing_customer_id, status, number, total_pence) values ($1, 'issued', 'BSCJ-GUARD1', 4500) returning id`,
      [c[0].id],
    );
    await conn.client.query(
      `insert into payment_attempt (invoice_id, mode, status, amount_pence, currency) values ($1, 'test', 'open', 4500, 'gbp')`,
      [inv[0].id],
    );
    await assert.rejects(
      conn.client.query(
        `insert into payment_attempt (invoice_id, mode, status, amount_pence, currency) values ($1, 'test', 'creating', 4500, 'gbp')`,
        [inv[0].id],
      ),
      /payment_attempt_one_live_per_invoice/,
    );
    // A finished attempt does not block the next.
    await conn.client.query(`update payment_attempt set status = 'expired'`);
    await conn.client.query(
      `insert into payment_attempt (invoice_id, mode, status, amount_pence, currency) values ($1, 'test', 'open', 4500, 'gbp')`,
      [inv[0].id],
    );

    await conn.client.query(`insert into provider_event (provider, event_id, type, livemode, payload) values ('stripe','evt_1','x',false,'{}')`);
    await assert.rejects(
      conn.client.query(`insert into provider_event (provider, event_id, type, livemode, payload) values ('stripe','evt_1','x',false,'{}')`),
      /provider_event_key/,
    );
    await conn.client.query(
      `insert into payment (invoice_id, mode, payment_intent_id, amount_pence, currency, received_at) values ($1,'test','pi_1',4500,'gbp',now())`,
      [inv[0].id],
    );
    await assert.rejects(
      conn.client.query(
        `insert into payment (invoice_id, mode, payment_intent_id, amount_pence, currency, received_at) values ($1,'test','pi_1',4500,'gbp',now())`,
        [inv[0].id],
      ),
      /payment_intent_key/,
    );
  });

  test("0016: new properties and old rows read as 'unconfirmed', the new lifecycle value exists, and the guards hold", async () => {
    const [{ n: unconfirmed }] = await rows<{ n: string }>(
      `select count(*)::text as n from property where occupancy_status = 'unconfirmed'`,
    );
    const [{ n: total }] = await rows<{ n: string }>(`select count(*)::text as n from property`);
    assert.equal(unconfirmed, total, "every existing property is unconfirmed: nothing is inferred");
    const values = await rows<{ v: string }>(
      `select unnest(enum_range(null::job_lifecycle_status))::text as v`,
    );
    assert.ok(values.some((r) => r.v === "awaiting_scheduling"));
    const fx = await rows<{ id: string; organisation: string }>(
      `select id, agent_organisation_id as organisation from job limit 1`,
    );
    // A key safe without sealed details is refused by the database itself.
    await assert.rejects(
      conn.client.query(
        `insert into job_access (job_id, agent_organisation_id, occupancy, method) values ($1, $2, 'vacant', 'key_safe')`,
        [fx[0].id, fx[0].organisation],
      ),
      /job_access_key_safe_has_secret/,
    );
    await conn.client.query(
      `insert into job_access (job_id, agent_organisation_id, occupancy, method) values ($1, $2, 'vacant', 'keys_held_by_bscj')`,
      [fx[0].id, fx[0].organisation],
    );
    // One arrangement per job.
    await assert.rejects(
      conn.client.query(
        `insert into job_access (job_id, agent_organisation_id, occupancy, method) values ($1, $2, 'vacant', 'keys_held_by_bscj')`,
        [fx[0].id, fx[0].organisation],
      ),
      /job_access_job_key/,
    );
    await conn.client.query(`delete from job_access`);
  });

  test("reversing 0016 drops only its objects and leaves the job and property alone", async () => {
    // Newest first: 0018's table goes before the counts below are taken.
    await conn.client.query(readFileSync("drizzle/down/0022_website_sources_and_further_work_billing.down.sql", "utf8"));
    await conn.client.query(readFileSync("drizzle/down/0021_tenant_mobile_messaging.down.sql", "utf8"));
    await conn.client.query(readFileSync("drizzle/down/0020_portfolio_import_links.down.sql", "utf8"));
    await conn.client.query(readFileSync("drizzle/down/0018_monthly_agency_billing.down.sql", "utf8"));
    const jobsBefore = await count(`select count(*)::text as n from job`);
    const propertiesBefore = await count(`select count(*)::text as n from property`);
    await conn.client.query(readFileSync("drizzle/down/0016_vacant_property_access.down.sql", "utf8"));
    assert.equal(
      await count(`select count(*)::text as n from information_schema.tables where table_name = 'job_access'`),
      0,
    );
    assert.equal(
      await count(`select count(*)::text as n from information_schema.columns where table_name = 'property' and column_name like 'occupancy%'`),
      0,
    );
    assert.equal(await count(`select count(*)::text as n from job`), jobsBefore);
    assert.equal(await count(`select count(*)::text as n from property`), propertiesBefore);
    assert.deepEqual(await shape(), { tables: 31, enums: 22 });
    // The enum value cannot be dropped, as the down file says; it is harmless while unused.
    assert.equal(
      await count(`select count(*)::text as n from job where lifecycle_status = 'awaiting_scheduling'`),
      0,
    );
    // Running the reversal twice is harmless.
    await conn.client.query(readFileSync("drizzle/down/0016_vacant_property_access.down.sql", "utf8"));
  });

  test("reversing 0015 drops only its tables and column, and leaves invoices alone", async () => {
    const invoicesBefore = await count(`select count(*)::text as n from invoice`);
    await conn.client.query(readFileSync("drizzle/down/0015_payments_and_billing_automation.down.sql", "utf8"));
    assert.equal(
      await count(
        `select count(*)::text as n from information_schema.tables where table_schema='public'
           and table_name in ('payment_attempt','payment','provider_event','billing_hold','billing_attention')`,
      ),
      0,
    );
    assert.equal(
      await count(`select count(*)::text as n from information_schema.columns where table_name='invoice' and column_name='paid_via'`),
      0,
    );
    assert.equal(await count(`select count(*)::text as n from invoice`), invoicesBefore);
    assert.deepEqual(await shape(), { tables: 26, enums: 22 });
    await conn.client.query(readFileSync("drizzle/down/0015_payments_and_billing_automation.down.sql", "utf8"));
  });

  test("reversing 0014 removes only the three columns; documents, drafts and the ledger of earlier migrations survive", async () => {
    const documentsBefore = await count(`select count(*)::text as n from document`);
    await conn.client.query(
      readFileSync("drizzle/down/0014_document_returned_for_correction.down.sql", "utf8"),
    );
    assert.equal(
      await count(
        `select count(*)::text as n from information_schema.columns
          where table_name = 'document' and column_name like 'return%'`,
      ),
      0,
    );
    assert.equal(await count(`select count(*)::text as n from document`), documentsBefore);
    assert.equal(await count(`select count(*)::text as n from certificate_draft`), 1);
    assert.deepEqual(await shape(), { tables: 26, enums: 22 }, "0015 was reversed first");
    // Running the reversal twice is harmless.
    await conn.client.query(
      readFileSync("drizzle/down/0014_document_returned_for_correction.down.sql", "utf8"),
    );
  });
});

describe("upgrading the pilot as it now stands: 16 applied (through 0015) to 23 (0016 to 0022)", () => {
  test("only 0016 to 0022 are applied; existing rows are untouched, read as 'unconfirmed' and bill the landlord; an old-style insert still works", async () => {
    await emptyTheDatabase();
    await migrate(conn.db as never, { migrationsFolder: stageFolder({ upTo: 16 }) });
    assert.equal((await applied()).length, 16);
    assert.deepEqual(await shape(), { tables: 31, enums: 22 + 0 + 0 }, "baseline shape before 0016 (24 enums less its two)");

    const { seed } = await import("../support/fixtures");
    const fixture = await seed(conn);
    const jobsBefore = JSON.stringify(await conn.client.query(`select id, lifecycle_status, scheduling_method from job order by id`).then((r) => r.rows));

    const before = await applied();
    const output = runOwnerMigrateCommand();
    assert.match(output, new RegExp(`Journal\\s+: ${ALL_COUNT} migrations, ordered, newest ${NEWEST.tag}`));
    const after = await applied();
    assert.equal(after.length, 23, "exactly seven migrations were applied");
    for (const [index, row] of before.entries()) assert.equal(after[index].hash, row.hash);
    assert.equal(after[16].hash, hashOf("0016_vacant_property_access"));
    assert.equal(after[17].hash, hashOf("0017_invoice_payer_per_agency"));
    assert.equal(after[18].hash, hashOf("0018_monthly_agency_billing"));
    assert.equal(after[19].hash, hashOf("0019_invoice_address_correction"));
    assert.equal(after[20].hash, hashOf("0020_portfolio_import_links"));
    assert.equal(after[21].hash, hashOf("0021_tenant_mobile_messaging"));
    assert.deepEqual((await conn.client.query(`select distinct message_channel from tenancy`)).rows.map((r) => r.message_channel).filter(Boolean), [], "no tenancy rows in this fixture");
    assert.equal((await conn.client.query(`select count(*)::int as n from property_import_link`)).rows[0].n, 0);
    assert.equal((await conn.client.query(`select count(*)::int as n from job where invoice_address_correction is not null`)).rows[0].n, 0);
    const cycles = await conn.client.query(`select distinct billing_cycle from agent_organisation`);
    assert.deepEqual(cycles.rows, [{ billing_cycle: "per_job" }], "no agency is put on monthly billing by the upgrade");
    assert.equal((await conn.client.query(`select count(*)::int as n from invoice_job`)).rows[0].n, 0);
    const payers = await conn.client.query(`select distinct invoice_payer from agent_organisation`);
    assert.deepEqual(payers.rows, [{ invoice_payer: "landlord" }], "every existing agency reads as landlord-invoiced");

    const jobsAfter = JSON.stringify(await conn.client.query(`select id, lifecycle_status, scheduling_method from job order by id`).then((r) => r.rows));
    assert.equal(jobsAfter, jobsBefore, "no job row changed");
    const props = await conn.client.query(`select distinct occupancy_status::text as s from property`);
    assert.deepEqual(props.rows, [{ s: "unconfirmed" }]);
    assert.equal((await conn.client.query(`select count(*)::int as n from job_access`)).rows[0].n, 0);

    // The previous build never names the new column or table: its insert is unchanged and still valid.
    await conn.client.query(
      `insert into property (agent_organisation_id, customer_id, house_or_name, street, postcode)
       values ($1, $2, '99', 'Old Build Street', 'WV1 1AA')`,
      [fixture.organisationId, fixture.landlordId],
    );
    // And a job in every pre-existing status still reads back.
    const statuses = await conn.client.query(
      `select unnest(enum_range(null::job_lifecycle_status))::text as s`,
    );
    assert.ok(statuses.rows.some((r) => r.s === "awaiting_scheduling"));
    for (const old of ["draft", "scheduled", "in_progress", "completed", "cancelled"]) {
      assert.ok(statuses.rows.some((r) => r.s === old), `${old} still exists`);
    }
  });
});

describe("reversing 0017", () => {
  test("drops only the payer column; jobs and invoices are untouched", async () => {
    await emptyTheDatabase();
    await migrate(conn.db as never, { migrationsFolder: stageFolder({ upTo: ALL_COUNT }) });
    const { seed } = await import("../support/fixtures");
    await seed(conn);
    await conn.client.query(`update agent_organisation set invoice_payer = 'agency'`);
    const jobsBefore = JSON.stringify(await conn.client.query(`select id, billing_customer_id from job order by id`).then((r) => r.rows));

    await conn.client.query(readFileSync("drizzle/down/0017_invoice_payer_per_agency.down.sql", "utf8"));
    const columns = await conn.client.query(`select 1 from information_schema.columns where table_name = 'agent_organisation' and column_name = 'invoice_payer'`);
    assert.equal(columns.rows.length, 0);
    const jobsAfter = JSON.stringify(await conn.client.query(`select id, billing_customer_id from job order by id`).then((r) => r.rows));
    assert.equal(jobsAfter, jobsBefore, "a job keeps the billing customer it was booked with");
    await conn.client.query(readFileSync("drizzle/down/0017_invoice_payer_per_agency.down.sql", "utf8"));
  });
});

describe("0018 on a database that already holds invoices", () => {
  /** Rows as they were, read without the one column 0018 adds. */
  const snapshot = async (table: string) =>
    JSON.stringify((await conn.client.query(`select to_jsonb(t) - 'revision' - 'billing_cycle' - 'invoice_address_correction' as row from ${table} t order by id`)).rows);
  const ids = { individual: "", draft: "", voided: "", lineOnly: "" };

  // 0022 adds one empty column to a line; every other value must be exactly as it was.
  const lines = async () => String(await snapshot("invoice_line")).replaceAll('"remedial_id":null,', "");

  test("live invoices, per-job or by line, claim their jobs; voided ones do not; no existing row changes", async () => {
    await emptyTheDatabase();
    await migrate(conn.db as never, { migrationsFolder: stageFolder({ upTo: 18 }) });
    const { seed } = await import("../support/fixtures");
    const fixture = await seed(conn);
    const q = async (sql: string, params: unknown[] = []) => (await conn.client.query(sql, params)).rows;
    const copyJob = async (reference: string) =>
      (
        await q(
          `insert into job (reference, idempotency_key, agent_organisation_id, customer_id, billing_customer_id, property_id, product_id,
              source, scheduling_method, lifecycle_status, price_total_pence, customer_snapshot, property_snapshot, price_snapshot)
           select $1, $1, agent_organisation_id, customer_id, billing_customer_id, property_id, product_id,
              source, scheduling_method, 'completed', price_total_pence, customer_snapshot, property_snapshot, price_snapshot
             from job where id = $2 returning id`,
          [reference, fixture.jobId],
        )
      )[0].id as string;
    ids.individual = fixture.jobId;
    ids.draft = await copyJob("UP-DRAFT");
    ids.voided = await copyJob("UP-VOID");
    ids.lineOnly = await copyJob("UP-LINE");
    const invoice = async (status: string, primary: string | null, number: string | null) =>
      (
        await q(
          `insert into invoice (agent_organisation_id, billing_customer_id, status, primary_job_id, number, total_pence)
           values ($1, $2, $3, $4, $5, 4500) returning id`,
          [fixture.organisationId, fixture.landlordId, status, primary, number],
        )
      )[0].id as string;
    const line = (invoiceId: string, jobId: string) =>
      q(`insert into invoice_line (invoice_id, job_id, description, unit_price_pence, total_pence) values ($1, $2, 'CP12', 4500, 4500)`, [invoiceId, jobId]);

    const issued = await invoice("issued", ids.individual, "UP-1");
    await line(issued, ids.individual);
    const draft = await invoice("draft", ids.draft, null);
    await line(draft, ids.draft);
    const voided = await invoice("void", ids.voided, "UP-2");
    await line(voided, ids.voided);
    const byLine = await invoice("sent", null, "UP-3");
    await line(byLine, ids.lineOnly);
    await line(byLine, ids.lineOnly);

    const before = [await snapshot("invoice"), await lines(), await snapshot("job"), await snapshot("agent_organisation")];
    runOwnerMigrateCommand();
    assert.deepEqual(
      [await snapshot("invoice"), await lines(), await snapshot("job"), await snapshot("agent_organisation")],
      before,
    );
    const claims = await q(`select job_id, invoice_id from invoice_job order by job_id`);
    assert.deepEqual(
      claims,
      [
        { job_id: ids.individual, invoice_id: issued },
        { job_id: ids.draft, invoice_id: draft },
        { job_id: ids.lineOnly, invoice_id: byLine },
      ].sort((x, y) => x.job_id.localeCompare(y.job_id)),
    );
    // The database now refuses a second claim, and a monthly invoice that names a single job.
    await assert.rejects(q(`insert into invoice_job (job_id, invoice_id) values ($1, $2)`, [ids.individual, draft]), /invoice_job_pkey/);
    await assert.rejects(q(`update invoice set period_start = '2026-10-01', period_end = '2026-10-31' where id = $1`, [draft]), /invoice_monthly_shape/);
  });

  test("reversing 0018 drops only its objects; every invoice and line remains", async () => {
    const before = [await snapshot("invoice"), await lines()];
    const down = readFileSync("drizzle/down/0018_monthly_agency_billing.down.sql", "utf8");
    await conn.client.query(readFileSync("drizzle/down/0022_website_sources_and_further_work_billing.down.sql", "utf8"));
    await conn.client.query(readFileSync("drizzle/down/0021_tenant_mobile_messaging.down.sql", "utf8"));
    await conn.client.query(readFileSync("drizzle/down/0020_portfolio_import_links.down.sql", "utf8"));
    await conn.client.query(down);
    assert.deepEqual(await shape(), { tables: 32, enums: 24 });
    assert.deepEqual([await snapshot("invoice"), await lines()], before);
    await conn.client.query(down);
  });
});

describe("reversing 0019", () => {
  test("drops only the correction column; jobs and invoices are untouched", async () => {
    await emptyTheDatabase();
    await migrate(conn.db as never, { migrationsFolder: stageFolder({ upTo: ALL_COUNT }) });
    const { seed } = await import("../support/fixtures");
    const fixture = await seed(conn);
    await conn.client.query(`update job set invoice_address_correction = '{"address":"1 A Road WV1 1AA","reason":"x"}'::jsonb where id = $1`, [fixture.jobId]);
    const before = JSON.stringify((await conn.client.query(`select id, reference, price_total_pence, property_snapshot from job order by id`)).rows);
    const down = readFileSync("drizzle/down/0019_invoice_address_correction.down.sql", "utf8");
    await conn.client.query(down);
    assert.equal((await conn.client.query(`select 1 from information_schema.columns where table_name = 'job' and column_name = 'invoice_address_correction'`)).rows.length, 0);
    assert.equal(JSON.stringify((await conn.client.query(`select id, reference, price_total_pence, property_snapshot from job order by id`)).rows), before);
    await conn.client.query(down);
  });
});

describe("reversing 0020", () => {
  test("drops only the import links and the source label; properties remain", async () => {
    await emptyTheDatabase();
    await migrate(conn.db as never, { migrationsFolder: stageFolder({ upTo: ALL_COUNT }) });
    const { seed } = await import("../support/fixtures");
    await seed(conn);
    const properties = async () => JSON.stringify((await conn.client.query(`select * from property order by id`)).rows);
    const before = await properties();
    const down = readFileSync("drizzle/down/0020_portfolio_import_links.down.sql", "utf8");
    await conn.client.query(down);
    assert.deepEqual(await shape(), { tables: 36, enums: 24 });
    assert.equal(await properties(), before);
    assert.equal((await conn.client.query(`select count(*)::int as n from information_schema.columns where table_name = 'portfolio_import' and column_name = 'source'`)).rows[0].n, 0);
    await conn.client.query(down);
  });
});


describe("reversing 0021", () => {
  test("drops only the channel, permission and delivery columns; tenancies and emails remain, a queued text is named in the file", async () => {
    await emptyTheDatabase();
    await migrate(conn.db as never, { migrationsFolder: stageFolder({ upTo: ALL_COUNT }) });
    const { seed } = await import("../support/fixtures");
    const fixture = await seed(conn);
    await conn.client.query(`insert into tenancy (property_id, name, phone, message_channel) values ($1, 'T', '07700 900123', 'sms')`, [fixture.propertyId]);
    const tenancies = async () => (await conn.client.query(`select id, property_id, name, phone from tenancy order by id`)).rows;
    const before = JSON.stringify(await tenancies());
    const down = readFileSync("drizzle/down/0021_tenant_mobile_messaging.down.sql", "utf8");
    assert.match(down, /queued mobile message would have no channel/);
    await conn.client.query(down);
    assert.equal(JSON.stringify(await tenancies()), before);
    for (const [table, column] of [["tenancy", "message_channel"], ["tenancy", "sms_permission_at"], ["outbound_email", "channel"], ["outbound_email", "provider_message_id"]]) {
      assert.equal((await conn.client.query(`select count(*)::int as n from information_schema.columns where table_name = $1 and column_name = $2`, [table, column])).rows[0].n, 0, `${table}.${column}`);
    }
    await conn.client.query(down);
  });
});

describe("0022: website booking sources and billing further work", () => {
  test("only a job whose own timeline says it came from the website calendar gets a source, and a moved one's entry is unknown", async () => {
    await emptyTheDatabase();
    await migrate(conn.db as never, { migrationsFolder: stageFolder({ upTo: 22 }) });
    const { seed } = await import("../support/fixtures");
    const fixture = await seed(conn);
    const add = async (reference: string, event: string, source: string | null, moved = false) => {
      const { rows } = await conn.client.query(
        `insert into job (reference, product_id, property_id, customer_id, billing_customer_id, price_total_pence, customer_snapshot, price_snapshot, property_snapshot, scheduling_method, source, lifecycle_status, idempotency_key, calendar_event_id)
         select $1, product_id, property_id, customer_id, billing_customer_id, price_total_pence, customer_snapshot, price_snapshot, property_snapshot, 'self_booked', 'website_self', 'scheduled', $1, $2 from job where id = $3 returning id`,
        [reference, event, fixture.jobId],
      );
      if (source) await conn.client.query(`insert into activity (job_id, kind, actor, detail) values ($1, 'job.created', 'system', $2)`, [rows[0].id, JSON.stringify({ source })]);
      if (moved) await conn.client.query(`insert into activity (job_id, kind, actor) values ($1, 'appointment.rescheduled', 'office')`, [rows[0].id]);
      return rows[0].id as string;
    };
    const added = await add("BSCJ-AAAAAA", "event-added", "website_calendar");
    const moved = await add("BSCJ-BBBBBB", "event-new", "website_calendar", true);
    await add("BSCJ-CCCCCC", "event-own", "website_self");
    await add("BSCJ-DDDDDD", "event-silent", null);
    const before = JSON.stringify((await conn.client.query("select * from job order by id")).rows);

    await migrate(conn.db as never, { migrationsFolder: stageFolder({ upTo: ALL_COUNT }) });
    const { rows } = await conn.client.query("select job_id, calendar_event_id, calendar_key from website_booking_source order by calendar_event_id nulls last");
    assert.deepEqual(rows, [
      { job_id: added, calendar_event_id: "event-added", calendar_key: null },
      { job_id: moved, calendar_event_id: null, calendar_key: null },
    ]);
    assert.equal(JSON.stringify((await conn.client.query("select * from job order by id")).rows), before);

    const down = readFileSync("drizzle/down/0022_website_sources_and_further_work_billing.down.sql", "utf8");
    await conn.client.query(down);
    await conn.client.query(down);
    assert.deepEqual(await shape(), { tables: 34, enums: 24 });
    assert.equal(JSON.stringify((await conn.client.query("select * from job order by id")).rows), before);
  });
});
