import "server-only";

import { randomBytes } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";

import { recordAudit } from "@/lib/audit/record";
import { rateLimit, rateLimits } from "@/lib/booking/rate-limit";
import { getDb } from "@/lib/db/client";
import { appUsers } from "@/lib/db/schema";
import { verifyPassword } from "./password";
import { openSetup, openStored, sealSetup, sealStored, secondStepAvailable } from "./second-step-secret";
import type { Session } from "./session";
import { base32, matchingStep, normaliseCode, otpauthUri } from "./totp";

/**
 * The optional second step at sign-in: a code from an authenticator app.
 *
 * `app_user.totp_secret` is null for an account without it, and a sealed value
 * for one with it. There is no third state in the database: a set-up that was
 * started and never confirmed lives only in the page that started it, sealed,
 * so it can never be mistaken for one that is on.
 *
 * **Anything in that column means a code is needed**, whatever the account's
 * role and whether or not the value can be read. Turning it on is offered to
 * office accounts only; ignoring it is offered to nobody.
 */

/** Long enough to install an app; short enough that a forgotten tab is no use to anyone. */
const SETUP_MINUTES = 15;
const ISSUER = "BSCJ Office";

export const LOST_PHONE_HELP =
  "It can only be removed from the terminal. See “Lost phone” in docs/OPERATIONS_SECURITY.md.";

const UNREADABLE = `The second step on this account cannot be checked, because the server key it was saved with has changed. ${LOST_PHONE_HELP}`;

async function storedFor(userId: string) {
  const db = getDb();
  if (!db) throw new Error("No database.");
  const [row] = await db
    .select({ sealed: appUsers.totpSecret, passwordHash: appUsers.passwordHash })
    .from(appUsers)
    .where(eq(appUsers.id, userId))
    .limit(1);
  // The account was there a moment ago. Refuse rather than read this as "off".
  if (!row) throw new Error("No such account.");
  return row;
}

export type SecondStepState = "off" | "on" | "unreadable";

/** Throws when it cannot be read: a caller must never take a fault for "off". */
export async function secondStepState(userId: string): Promise<SecondStepState> {
  const { sealed } = await storedFor(userId);
  if (sealed === null) return "off";
  return openStored(userId, sealed) ? "on" : "unreadable";
}

export type SpendResult = "ok" | "wrong" | "limited" | "unreadable";

/**
 * Checks a code and uses it up, optionally clearing the second step with it.
 *
 * The write replaces the exact sealed value that was read and nothing else, so
 * of two requests holding the same code only one can win: the other finds the
 * value has moved on and is refused.
 */
async function spend(userId: string, sealed: string, typed: unknown, now: Date, clear: boolean): Promise<SpendResult> {
  const stored = openStored(userId, sealed);
  if (!stored) return "unreadable";

  /*
    Counted before the code is looked at, per account rather than per caller:
    whoever gets here already has the password, and a million codes is a small
    number to somebody with many addresses.
  */
  const { limit, windowSeconds } = rateLimits.secondStepCode;
  if (!(await rateLimit(`second-step:${userId}`, limit, windowSeconds)).ok) return "limited";

  const code = normaliseCode(typed);
  const step = code === null ? null : matchingStep(stored.secret, code, now, stored.lastStep);
  if (step === null) return "wrong";

  const next = clear ? null : sealStored(userId, { secret: stored.secret, lastStep: step });
  if (!clear && next === null) return "unreadable";

  const db = getDb();
  if (!db) throw new Error("No database.");
  const won = await db
    .update(appUsers)
    .set({ totpSecret: next, updatedAt: now })
    .where(and(eq(appUsers.id, userId), eq(appUsers.totpSecret, sealed)))
    .returning({ id: appUsers.id });
  return won.length === 1 ? "ok" : "wrong";
}

export type SignInStep = "not_needed" | "code_needed" | SpendResult;

/** The second half of a sign-in. Only ever called once the password was right. */
export async function checkSecondStep(userId: string, typed: unknown, now = new Date()): Promise<SignInStep> {
  const { sealed } = await storedFor(userId);
  if (sealed === null) return "not_needed";
  if (!openStored(userId, sealed)) return "unreadable";
  if (typeof typed !== "string" || typed.trim() === "") return "code_needed";
  return spend(userId, sealed, typed, now, false);
}

// ---------------------------------------------------------------------------
// Setting it up and turning it off, from the office
// ---------------------------------------------------------------------------

const TOO_MANY = "Too many attempts. Wait 15 minutes and try again.";
const WRONG_PASSWORD = "That password was not right.";
const WRONG_CODE = "That code was not right, or has already been used. Wait for the next one and try again.";
const COULD_NOT = "This could not be done just now. Nothing was changed. Try again.";

export type Refusal = { ok: false; error: string };

/** The office account's own password, typed again. A session alone is not enough to change how it is protected. */
async function passwordAgain(session: Session, password: unknown): Promise<Refusal | { ok: true; sealed: string | null }> {
  if (session.user.role !== "admin") return { ok: false, error: "This is for office accounts only." };
  const { limit, windowSeconds } = rateLimits.secondStepPassword;
  if (!(await rateLimit(`second-step-password:${session.user.id}`, limit, windowSeconds)).ok) return { ok: false, error: TOO_MANY };
  const { sealed, passwordHash } = await storedFor(session.user.id);
  if (typeof password !== "string" || !passwordHash || !(await verifyPassword(password, passwordHash))) return { ok: false, error: WRONG_PASSWORD };
  return { ok: true, sealed };
}

export type Setup = { ok: true; key: string; uri: string; setup: string };

/** Makes a new secret. Nothing is stored and nothing is on until `turnOnSecondStep` sees a code from it. */
export async function startSecondStep(input: { session: Session; password: unknown; now?: Date }): Promise<Setup | Refusal> {
  const { session, now = new Date() } = input;
  if (!secondStepAvailable()) {
    return { ok: false, error: "This cannot be set up yet: the server has no secret to lock it with. ACCESS_SECRET_KEY or AUTH_SECRET must be set to at least 16 characters first." };
  }
  try {
    const checked = await passwordAgain(session, input.password);
    if (!checked.ok) return checked;
    if (checked.sealed !== null) return { ok: false, error: "The second step is already on for this account. Reload the page." };

    const secret = randomBytes(20);
    const setup = sealSetup(session.user.id, { secret, sessionVersion: session.user.sessionVersion, expiresAt: now.getTime() + SETUP_MINUTES * 60_000 });
    if (!setup) return { ok: false, error: COULD_NOT };
    const key = base32(secret);
    return { ok: true, key, uri: otpauthUri({ key, account: session.user.email, issuer: ISSUER }), setup };
  } catch {
    return { ok: false, error: COULD_NOT };
  }
}

/**
 * Turns it on, once a code proves the app has the secret.
 *
 * The code counts as used, so it cannot also sign somebody in. Every session
 * the account holds ends, this one included: the point of the second step is
 * lost if a session opened without it carries on.
 */
export async function turnOnSecondStep(input: { session: Session; setup: unknown; code: unknown; now?: Date }): Promise<{ ok: true } | Refusal> {
  const { session, now = new Date() } = input;
  const userId = session.user.id;
  if (session.user.role !== "admin") return { ok: false, error: "This is for office accounts only." };

  const setup = typeof input.setup === "string" ? openSetup(userId, input.setup) : null;
  if (!setup || setup.expiresAt <= now.getTime() || setup.sessionVersion !== session.user.sessionVersion) {
    return { ok: false, error: "This set-up has run out. Reload the page and start again. Nothing was turned on." };
  }
  try {
    const { limit, windowSeconds } = rateLimits.secondStepCode;
    if (!(await rateLimit(`second-step:${userId}`, limit, windowSeconds)).ok) return { ok: false, error: TOO_MANY };

    const code = normaliseCode(input.code);
    const step = code === null ? null : matchingStep(setup.secret, code, now, -1);
    if (step === null) return { ok: false, error: "That code was not right. Check the phone sets its own time, wait for the next code and try again." };

    const sealed = sealStored(userId, { secret: setup.secret, lastStep: step });
    const db = getDb();
    if (!sealed || !db) return { ok: false, error: COULD_NOT };

    const won = await db
      .update(appUsers)
      .set({ totpSecret: sealed, sessionVersion: sql`${appUsers.sessionVersion} + 1`, updatedAt: now })
      .where(
        and(
          eq(appUsers.id, userId),
          eq(appUsers.role, "admin"),
          eq(appUsers.isActive, true),
          eq(appUsers.sessionVersion, session.user.sessionVersion),
          isNull(appUsers.totpSecret),
        ),
      )
      .returning({ id: appUsers.id });
    if (won.length !== 1) return { ok: false, error: "This account changed while you were setting this up. Reload the page to see where it stands." };
  } catch {
    return { ok: false, error: COULD_NOT };
  }
  await record(session, "on");
  return { ok: true };
}

/** Needs the password and a current code. Without the phone there is only the terminal. */
export async function turnOffSecondStep(input: { session: Session; password: unknown; code: unknown; now?: Date }): Promise<{ ok: true } | Refusal> {
  const { session, now = new Date() } = input;
  try {
    const checked = await passwordAgain(session, input.password);
    if (!checked.ok) return checked;
    if (checked.sealed === null) return { ok: false, error: "The second step is already off for this account. Reload the page." };

    const result = await spend(session.user.id, checked.sealed, input.code, now, true);
    if (result === "limited") return { ok: false, error: TOO_MANY };
    if (result === "unreadable") return { ok: false, error: UNREADABLE };
    if (result !== "ok") return { ok: false, error: WRONG_CODE };
  } catch {
    return { ok: false, error: COULD_NOT };
  }
  await record(session, "off");
  return { ok: true };
}

/** That it happened and who did it. Never the secret, the code or the sealed value. */
function record(session: Session, what: "on" | "off"): Promise<void> {
  return recordAudit({
    actorUserId: session.user.id,
    actorDescription: "account holder",
    kind: `account.second_step.${what}`,
    subjectType: "app_user",
    subjectId: session.user.id,
  });
}
