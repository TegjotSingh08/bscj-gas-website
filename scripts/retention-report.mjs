/**
 * Counts what is past its proposed review point. **Read-only; deletes nothing.**
 *
 *   npm run retention:report
 *
 * Every query runs in its own read-only transaction, so the database itself would
 * refuse a write. It prints which database it read, never a credential, and only
 * totals: no name, address or number.
 */
import { exit } from "node:process";

const { loadEnvironment, scrub } = await import("./load-env.mjs");
const { resolveTarget, assertConfirmedEndpoint } = await import("../src/lib/ops/db-target.ts");
const { retentionReport } = await import("../src/lib/ops/retention-report.ts");

try {
  const { mode } = await loadEnvironment();
  const target = resolveTarget(process.env);
  if (mode === "pilot") assertConfirmedEndpoint(target, process.env.BSCJ_PILOT_ENDPOINT);
  console.log(`Target: ${target.identity}\n`);
  const { neon } = await import("@neondatabase/serverless");
  const sql = neon(target.url);
  const lines = await retentionReport(async (text) => (await sql.transaction([sql.query(text)], { readOnly: true }))[0]);
  for (const { label, review, count } of lines) console.log(`${String(count).padStart(6)}  ${label} (${review === "kept" ? "kept, not for deletion" : `review ${review}`})`);
  console.log("\nCounts only. Nothing was changed, and nothing is deleted automatically.");
} catch (error) {
  console.error(scrub(error?.message ?? String(error)));
  exit(1);
}
