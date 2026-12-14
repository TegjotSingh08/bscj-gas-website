/**
 * After `db:migrate` and before the new build takes traffic (and again after): what the OLD build may have left behind.
 *
 * Read-only unless `--repair-claims` is given, which re-runs migration 0018's own idempotent backfill and nothing else.
 *
 *   BSCJ_PILOT=1 npm run db:release-check -- --since 2026-12-20T09:00:00Z
 *   BSCJ_PILOT=1 npm run db:release-check -- --repair-claims
 *
 * Exits 1 if anything needs a person. The connection string is never printed.
 */

import { exit } from "node:process";

const { loadEnvironment, scrub } = await import("./load-env.mjs");
const { resolveTarget, assertConfirmedEndpoint, TargetError } = await import("../src/lib/ops/db-target.ts");
const q = await import("../src/lib/ops/release-check.ts");

let mode;
try {
  ({ mode } = await loadEnvironment());
} catch (error) {
  console.error(scrub(error.message));
  exit(1);
}

/*
  The target is resolved **before a connection is opened**, and a disagreement
  between the pooled and direct URLs stops the command rather than warning it
  onward. Warning and continuing means the operator has to catch a line of
  output mid-run; refusing means they cannot miss it, and nothing has been
  read from the wrong database in the meantime.
*/
let target;
try {
  target = resolveTarget(process.env);

  /*
    **Checked here too, before the first query.**

    This command is read-only, so the instinct is that it needs no such guard.
    It is the wrong instinct: `db:status` is what an operator reads to decide
    the target is correct, and it was only *printing* the confirmed endpoint
    rather than testing it against the connection. A reassuring screenful from
    the wrong database is worse than no check at all, because the migration
    that follows is run with confidence.

    So in pilot mode the same assertion the writing commands use runs first,
    and a mismatch refuses before a single request is made.
  */
  if (mode === "pilot") {
    assertConfirmedEndpoint(target, process.env.BSCJ_PILOT_ENDPOINT);
  }
} catch (error) {
  if (error instanceof TargetError) {
    console.error(`\n${error.message}\n`);
    exit(1);
  }
  console.error(scrub(error.message ?? error));
  exit(1);
}

console.log(`Mode   : ${mode}`);
console.log(`Target : ${target.identity}\n`);

const { neon } = await import("@neondatabase/serverless");
const sql = neon(target.url);
const args = process.argv.slice(2);
const since = args.includes("--since") ? args[args.indexOf("--since") + 1] : null;
let problems = 0;

try {
  const missing = await sql.query(q.CLAIMS_MISSING_SQL);
  console.log(`Live invoices whose job has no claim : ${missing.length}`);
  if (missing.length) {
    if (args.includes("--repair-claims")) {
      for (const statement of q.CLAIMS_REPAIR_SQL.split(";").map((t) => t.trim()).filter(Boolean)) await sql.query(statement);
      const after = await sql.query(q.CLAIMS_MISSING_SQL);
      console.log(`  repaired: ${missing.length - after.length}; still missing: ${after.length}`);
      problems += after.length;
    } else {
      console.log("  run again with --repair-claims (idempotent) before any agency is set to monthly billing");
      problems += missing.length;
    }
  }

  const voided = await sql.query(q.VOIDED_WITH_PAYMENTS_SQL);
  console.log(`Voided invoices with payment history : ${voided.length}${voided.length ? "  <-- needs a person; do not delete, record it" : ""}`);
  problems += voided.length;

  const monthly = await sql.query(q.MONTHLY_AGENCIES_SQL);
  console.log(`Agencies set to monthly billing      : ${monthly[0].n}`);

  const waiting = await sql.query(q.OUTBOX_WAITING_SQL);
  console.log("Outbox waiting or failed             : " + (waiting.length ? waiting.map((r) => `${r.n} ${r.state}/${r.channel}`).join(", ") : "none"));

  if (since) {
    const written = await sql.query(q.WRITTEN_SINCE_SQL, [since]);
    console.log(`\nWritten since ${since}:`);
    for (const row of written) console.log(`  ${row.what.padEnd(10)} ${row.n}`);
  }
} catch (error) {
  console.error(scrub(error.message ?? String(error)));
  exit(1);
}

console.log(problems ? "\nNeeds attention (see above)." : "\nNothing left behind.");
exit(problems ? 1 : 0);
