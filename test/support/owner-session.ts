/**
 * The owner's practice copy: the real office, on made-up records.
 *
 *     npm run owner:local
 *
 * The same harness as `npm run demo` (throwaway loopback database, every
 * environment key fixed, the ordinary sign-in form), with two differences:
 *
 * - **The password is made up at each start** and written to one file only the
 *   current user can read, in the temporary folder. It is not in the
 *   repository, not printed, and useless once the session stops. The account
 *   exists only in the throwaway database. The other demonstration accounts
 *   get the same password, so the fixed one in `demo-seed.ts` opens nothing.
 * - **Google, Redis and email are replaced inside the process** by the same
 *   local substitute `npm run dev:fixtures` uses, so website bookings and
 *   appointments can be tried. No provider is contacted, and the office shows
 *   a "practice copy" band on every page.
 */

import { randomBytes } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.BSCJ_BROWSER_PORT ??= "3220";
process.env.BSCJ_STUB_PROVIDERS = "1";
if (process.env.NODE_ENV === "production") throw new Error("The practice copy must never run with NODE_ENV=production.");

const { connect, reset, start, stop } = await import("./disposable-postgres");
const { BASE_URL, isolatedEnvironment, startServer, stopServer } = await import("./browser-server");
const { seedDemo } = await import("./demo-seed");
const { calendarFixture, seedOwnerRecords } = await import("./owner-seed");
const { hashPassword } = await import("../../src/lib/auth/password");

export const ACCESS_FILE = path.join(tmpdir(), "bscj-owner-practice-sign-in.txt");
const OWNER_EMAIL = "owner@demo.example.invalid";

const docs = path.join(tmpdir(), "bscj-owner-practice-documents");
rmSync(docs, { recursive: true, force: true });
mkdirSync(docs, { recursive: true });
process.env.BSCJ_BROWSER_DOCUMENT_DIR = docs;

// The seeding process works from the same fixed settings as the server, and can reach no provider.
const environment = isolatedEnvironment();
for (const key of ["BSCJ_DOCUMENT_STORE", "BSCJ_DOCUMENT_DIR", "AUTH_SECRET", "ACCESS_SECRET_KEY", "SCHEDULING_TOKEN_SECRET", "BSCJ_APP_ORIGIN"]) {
  if (environment[key] !== undefined) process.env[key] = environment[key];
}
for (const key of ["GOOGLE_SERVICE_ACCOUNT_EMAIL", "GOOGLE_PRIVATE_KEY", "GOOGLE_CALENDAR_ID", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "RESEND_API_KEY", "STRIPE_SECRET_KEY", "BLOB_READ_WRITE_TOKEN"]) {
  process.env[key] = "";
}

console.log("Starting the throwaway database…");
await start();
const connection = await connect();
await reset(connection);

console.log("Adding made-up records…");
const seeded = await seedDemo(connection);
const website = await seedOwnerRecords(connection, seeded);
writeFileSync(path.join(tmpdir(), "bscj-disposable-fixture-state.json"), JSON.stringify(calendarFixture(website)));

const password = randomBytes(12).toString("base64url");
const hash = await hashPassword(password);
await connection.client.query(`update app_user set password_hash = $1`, [hash]);
await connection.client.query(
  `insert into app_user (email, name, role, is_active, password_hash, password_set_at) values ($1, 'Practice Owner', 'admin', true, $2, now())`,
  [OWNER_EMAIL, hash],
);
// The practice engineer is a lead, so every engineer screen has something on it. Turn it off on their page in Team.
await connection.client.query(
  `insert into business_setting (key, value) select 'engineer.lead.' || id, '{"lead":true}'::jsonb from app_user where email = 'engineer@demo.example.invalid'`,
);

rmSync(ACCESS_FILE, { force: true });
writeFileSync(
  ACCESS_FILE,
  [
    "BSCJ practice copy. Made-up records only. This password works on this computer until the session stops.",
    "",
    `Owner and office   ${BASE_URL}/admin/login    ${OWNER_EMAIL}`,
    `Engineer           ${BASE_URL}/admin/login    engineer@demo.example.invalid`,
    `Letting agency     ${BASE_URL}/portal/login   agent@demo.example.invalid`,
    `Another agency     ${BASE_URL}/portal/login   other-agent@demo.example.invalid`,
    "",
    `Password (all four)   ${password}`,
    "",
  ].join("\n"),
  { mode: 0o600 },
);

console.log("Starting the office…");
await startServer();
console.log(
  [
    "",
    "  PRACTICE COPY. Made-up records on a throwaway database. Nothing is real, sent or paid.",
    "",
    `  Sign in at   ${BASE_URL}/admin/login`,
    `  Sign-in details are in a private file. To read it:   cat "${ACCESS_FILE}"`,
    "  Stop with Ctrl-C.",
    "",
  ].join("\n"),
);

const shutdown = async () => {
  rmSync(ACCESS_FILE, { force: true });
  await stopServer();
  await stop();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
await new Promise(() => {});
