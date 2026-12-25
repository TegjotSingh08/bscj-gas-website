import "server-only";

import { and, count, eq, notInArray, sql } from "drizzle-orm";

import { recordAudit } from "@/lib/audit/record";
import { revokeCredentials } from "@/lib/auth/credentials";
import { assertCan } from "@/lib/auth/roles";
import type { Session } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { appUsers, jobs } from "@/lib/db/schema";
import { TERMINAL_STATUSES } from "@/lib/jobs/lifecycle";

/**
 * Stopping, or letting back, one engineer's sign-in.
 *
 * For a lost phone or somebody who has left. A password reset is not enough
 * for either: a leaver still has the inbox the reset goes to.
 *
 * Every request re-reads the account, so stopping takes effect on the next tap.
 * The session version moves as well, so letting somebody back in does not let
 * back in the phone it was stopped for.
 *
 * **Engineer accounts only**, in the WHERE. An office account cannot be stopped
 * here, so nobody can lock the office out of its own system. Nothing is
 * deleted, and no job is moved: who takes the work over is a decision.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AccessResult = { ok: true; message: string } | { ok: false; error: string };

export async function setEngineerAccess(input: {
  session: Session;
  userId: string;
  isActive: boolean;
}): Promise<AccessResult> {
  const { session, userId, isActive } = input;
  assertCan(session.user.role, "user:manage");
  if (session.scope.kind !== "all" || !UUID.test(userId)) return { ok: false, error: "That engineer could not be found." };
  const db = getDb();
  if (!db) return { ok: false, error: "The database is not configured." };

  const engineer = and(eq(appUsers.id, userId), eq(appUsers.role, "engineer"));
  try {
    const changed = await db
      .update(appUsers)
      .set({ isActive, updatedAt: new Date(), sessionVersion: sql`${appUsers.sessionVersion} + 1` })
      .where(and(engineer, eq(appUsers.isActive, !isActive)))
      .returning({ id: appUsers.id });

    if (changed.length === 0) {
      const [found] = await db.select({ id: appUsers.id }).from(appUsers).where(engineer).limit(1);
      if (!found) return { ok: false, error: "That engineer could not be found." };
      return { ok: true, message: isActive ? "They can already sign in." : "Their access is already stopped." };
    }
  } catch {
    return { ok: false, error: "This could not be changed just now. Nothing was changed. Try again." };
  }

  // An unused invitation or reset link must not outlive the decision. Redeeming one checks the account too.
  if (!isActive) {
    try {
      await revokeCredentials(userId);
    } catch {
      // The account is already refused; the link would be refused with it.
    }
  }

  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind: isActive ? "user.activated" : "user.suspended",
    subjectType: "app_user",
    subjectId: userId,
  });
  return {
    ok: true,
    message: isActive
      ? "They can sign in again with their own password."
      : "Access stopped. They are signed out everywhere and cannot sign in.",
  };
}

/** Jobs still allocated to them that somebody else may need to take over. Null when it cannot be read. */
export async function openJobsFor(session: Session, userId: string): Promise<number | null> {
  assertCan(session.user.role, "user:manage");
  const db = getDb();
  if (!db || session.scope.kind !== "all" || !UUID.test(userId)) return null;
  try {
    const [row] = await db
      .select({ n: count() })
      .from(jobs)
      .where(and(eq(jobs.assignedEngineerId, userId), notInArray(jobs.lifecycleStatus, [...TERMINAL_STATUSES])));
    return row?.n ?? 0;
  } catch {
    return null;
  }
}
