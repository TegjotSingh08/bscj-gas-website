/**
 * Removes the second step from one named account, for a lost phone.
 *
 * A command, not a screen, for the same reason `create-admin.mjs` is one: a
 * way round the second step inside the web application would be the first thing
 * somebody with a stolen password looked for.
 *
 * Usage:
 *   npm run admin:reset-second-step -- "name@example.com"
 *
 * It leaves the password alone, signs the account out everywhere and writes an
 * audit line. The database it is about to change is settled and shown by the
 * same checks `create-admin.mjs` uses.
 */

import { createInterface } from "node:readline/promises";
import { stdin, stdout, argv, exit, env } from "node:process";

const [email, ...extra] = argv.slice(2);

if (!email || extra.length > 0) {
  console.error('Usage: reset-second-step.mjs "<email>"');
  exit(1);
}

const { loadEnvironment, scrub } = await import("./load-env.mjs");
const { resolveTarget, assertConfirmedEndpoint, TargetError } = await import(
  "../src/lib/ops/db-target.ts"
);

let mode;
let target;
try {
  ({ mode } = await loadEnvironment());
  target = resolveTarget(env);
  // A second, independent statement of which database this is. See create-admin.mjs.
  if (mode === "pilot") assertConfirmedEndpoint(target, env.BSCJ_PILOT_ENDPOINT);
} catch (error) {
  console.error(error instanceof TargetError ? `\n${error.message}\n` : scrub(error?.message ?? error));
  exit(1);
}

const normalised = email.trim().toLowerCase();

console.log(`Mode      : ${mode}`);
console.log(`Target    : ${target.identity}  (via ${target.source})`);
if (mode === "pilot") console.log(`Confirmed : ${env.BSCJ_PILOT_ENDPOINT}`);
console.log(`Account   : ${normalised}`);

if (!stdin.isTTY || !stdout.isTTY) {
  console.error(
    "\nThis command needs an interactive terminal, because it asks you to\n" +
      "confirm. Run it directly, not through a pipe or a CI job.\n" +
      "Nothing was changed.",
  );
  exit(1);
}

const { neon } = await import("@neondatabase/serverless");
const { clearSecondStep } = await import("../src/lib/auth/second-step-reset.ts");
const sql = neon(target.url);

try {
  const [account] = await sql`
    SELECT role, is_active, totp_secret IS NOT NULL AS has_second_step
    FROM app_user WHERE email = ${normalised}`;

  if (!account) {
    console.error("\nThere is no account with that address. Nothing was changed.");
    exit(1);
  }
  if (!account.has_second_step) {
    console.log("\nThat account has no second step. Nothing was changed.");
    exit(0);
  }

  console.log("");
  console.log(`  role   : ${account.role}`);
  console.log(`  active : ${account.is_active}`);
  console.log("");
  console.log("  Continuing will remove the second step, so the password alone will");
  console.log("  sign this account in, and will sign it out everywhere.");
  console.log("  The password is NOT changed.");
  console.log("");

  const rl = createInterface({ input: stdin, output: stdout });
  // Ctrl-D closes the prompt without an answer. That has to mean stop.
  const typed = await Promise.race([
    rl.question("  Type the address again to confirm, or anything else to stop: "),
    new Promise((resolve) => rl.once("close", () => resolve(""))),
  ]).catch(() => "");
  rl.close();
  if (typed.trim().toLowerCase() !== normalised) {
    console.error("\nStopped. Nothing was changed.");
    exit(1);
  }

  const cleared = await clearSecondStep((text, params) => sql.query(text, params), normalised);
  console.log(
    cleared
      ? "\nSecond step removed. Sign in with the password, then set it up again\nin the office under Sign-in security."
      : "\nIt had already been removed. Nothing was changed.",
  );
} catch (error) {
  console.error(scrub(error?.message ?? error));
  exit(1);
}
