/**
 * The B2B demonstration: a running application on a throwaway database,
 * seeded with a fictional agency portfolio (`demo-seed.ts`).
 *
 *     npm run demo          start (about a minute the first time)
 *     npm run demo:reset    restore the fixtures without restarting
 *
 * This is `browser-session.ts` with different data, not a new platform. It
 * inherits all of the harness's isolation: the database is the embedded,
 * loopback-only, `assertDisposable`-checked server; every external provider is
 * absent (no calendar, no Redis, no email, no payments); documents go to a
 * temporary directory. Providers are deliberately NOT stubbed here
 * (`BSCJ_STUB_PROVIDERS` is refused), so nothing can appear to have been sent
 * or delivered that was not.
 *
 * `npm run demo:reset` signals this process (SIGUSR2), which truncates every
 * table and seeds again with dates relative to that day. Sessions signed in
 * before a reset are invalid afterwards; sign in again.
 */

import { writeFileSync, rmSync, mkdirSync, rmSync as rm } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { connect, reset, start, stop } from "./disposable-postgres";
import { BASE_URL, isolatedEnvironment, startServer, stopServer } from "./browser-server";
import { DEMO_AGENCY_NAME, DEMO_PASSWORD, seedDemo } from "./demo-seed";

export const DEMO_PID_FILE = path.join(tmpdir(), "bscj-demo.pid");
export const DEMO_IDS_FILE = path.join(tmpdir(), "bscj-demo-ids.json");

async function main() {
  if (process.env.BSCJ_STUB_PROVIDERS === "1") {
    throw new Error("The demonstration never stubs providers: unset BSCJ_STUB_PROVIDERS.");
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("The demonstration must never run with NODE_ENV=production.");
  }

  // One document directory shared by the seeding process and the server.
  const docs = path.join(tmpdir(), "bscj-demo-documents");
  rm(docs, { recursive: true, force: true });
  mkdirSync(docs, { recursive: true });
  process.env.BSCJ_BROWSER_DOCUMENT_DIR = docs;
  const environment = isolatedEnvironment();
  for (const key of [
    "BSCJ_DOCUMENT_STORE",
    "BSCJ_DOCUMENT_DIR",
    "AUTH_SECRET",
    "ACCESS_SECRET_KEY",
    "SCHEDULING_TOKEN_SECRET",
    "BSCJ_APP_ORIGIN",
  ]) {
    const value = environment[key];
    if (value !== undefined) process.env[key] = value;
  }
  // The seeding process must not reach any provider either.
  for (const key of ["GOOGLE_SERVICE_ACCOUNT_EMAIL", "GOOGLE_PRIVATE_KEY", "GOOGLE_CALENDAR_ID", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "RESEND_API_KEY", "STRIPE_SECRET_KEY", "BLOB_READ_WRITE_TOKEN"]) {
    process.env[key] = "";
  }

  console.log("Starting the disposable PostgreSQL…");
  await start();
  const connection = await connect();
  await reset(connection);

  console.log("Seeding the fictional demonstration agency…");
  const seeded = await seedDemo(connection);
  writeFileSync(DEMO_IDS_FILE, JSON.stringify(seeded));

  console.log("Starting the application…");
  await startServer();
  writeFileSync(DEMO_PID_FILE, String(process.pid));

  console.log(
    [
      "",
      "  DEMONSTRATION — fictional data on a throwaway database. Nothing here is real, sent or paid.",
      "",
      `  Agency (${DEMO_AGENCY_NAME})   ${BASE_URL}/portal/login   agent@demo.example.invalid`,
      `  Office                          ${BASE_URL}/admin/login    admin@demo.example.invalid`,
      `  Engineer (phone form)           ${BASE_URL}/admin/login    engineer@demo.example.invalid`,
      `  Other agency (isolation check)  ${BASE_URL}/portal/login   other-agent@demo.example.invalid`,
      "",
      `  password (all accounts): ${DEMO_PASSWORD}`,
      "",
      `  engineer's job today: ${BASE_URL}/engineer/jobs/${seeded.jobs.pear}/record`,
      "",
      "  Restore the fixtures:   npm run demo:reset",
      "  Stop:                   Ctrl-C here, or  npm run demo:stop",
      "",
    ].join("\n"),
  );

  let busy = false;
  process.on("SIGUSR2", async () => {
    if (busy) return;
    busy = true;
    try {
      console.log("Restoring the demonstration fixtures…");
      writeFileSync(DEMO_IDS_FILE, JSON.stringify(await seedDemo(connection)));
      console.log("Restored. Sign in again.");
    } catch (error) {
      console.error("Restore failed:", error);
    } finally {
      busy = false;
    }
  });

  const shutdown = async () => {
    // First, and synchronously: the embedded server has its own signal handler,
    // which can end this process before the awaits below finish. A pid file left
    // behind would make the next `demo:stop` signal whatever now has that number.
    rmSync(DEMO_PID_FILE, { force: true });
    console.log("\nStopping…");
    await stopServer();
    await stop();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  await new Promise(() => {});
}

await main();
