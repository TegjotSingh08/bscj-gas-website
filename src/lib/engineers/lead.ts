import "server-only";

import { and, eq } from "drizzle-orm";

import { recordAudit } from "@/lib/audit/record";
import { assertCan } from "@/lib/auth/roles";
import type { AccessScope } from "@/lib/auth/scope";
import type { Session } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { appUsers, businessSettings } from "@/lib/db/schema";
import { putSetting } from "@/lib/settings/store";

/**
 * The lead engineer: an ordinary engineer account the office lets **see** more.
 *
 * Decided by the owner, 28 December 2026. A lead sees every visit, the names and
 * phone numbers on it, every gas safety record, the renewals and the website's own
 * bookings. Starting a visit, finishing it, writing its record and signing it still
 * need the job to be theirs, because those all use the session's own scope and this
 * module never changes that.
 *
 * One thing a lead may **do** as well, decided by the owner on 30 December 2026: read a
 * finished certificate and release it to the customer without waiting for the office.
 *
 * Never shown to a lead: prices, invoices, payments and email addresses. Adding a
 * website booking, sending a record back and managing accounts stay with the office.
 *
 * Kept as one setting per account rather than a column, so no migration is needed.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const keyFor = (userId: string) => `engineer.lead.${userId.toLowerCase()}`;

/** Read on every request, like the account itself. Anything unreadable is "no". */
export async function isLeadEngineer(userId: string): Promise<boolean> {
  const db = getDb();
  if (!db || !UUID.test(userId)) return false;
  try {
    const [row] = await db.select({ value: businessSettings.value }).from(businessSettings).where(eq(businessSettings.key, keyFor(userId))).limit(1);
    return (row?.value as { lead?: unknown } | undefined)?.lead === true;
  } catch {
    return false;
  }
}

export type EngineerView = {
  /** The office, or a lead engineer. */
  lead: boolean;
  /** What the lists may read. **For reading only**: every write uses `session.scope`. */
  view: AccessScope;
};

export async function engineerView(session: Session): Promise<EngineerView> {
  if (session.scope.kind === "all") return { lead: true, view: session.scope };
  if (session.user.role === "engineer" && (await isLeadEngineer(session.user.id))) return { lead: true, view: { kind: "all" } };
  return { lead: false, view: session.scope };
}

/** Whether this person may issue a certificate and have it emailed: the office, or a lead engineer. */
export async function mayReleaseCertificates(session: Session): Promise<boolean> {
  if (session.scope.kind === "all") return true;
  return session.user.role === "engineer" && (await isLeadEngineer(session.user.id));
}

export async function setLeadEngineer(input: { session: Session; userId: string; lead: boolean }): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const { session, userId, lead } = input;
  assertCan(session.user.role, "user:manage");
  const db = getDb();
  if (!db) return { ok: false, error: "The database is not configured." };
  if (session.scope.kind !== "all" || !UUID.test(userId)) return { ok: false, error: "That engineer could not be found." };
  try {
    const [found] = await db.select({ id: appUsers.id }).from(appUsers).where(and(eq(appUsers.id, userId), eq(appUsers.role, "engineer"))).limit(1);
    if (!found) return { ok: false, error: "That engineer could not be found." };
    await putSetting(keyFor(userId), { lead }, session.user.id);
  } catch {
    return { ok: false, error: "This could not be changed just now. Try again." };
  }
  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind: lead ? "engineer.lead_granted" : "engineer.lead_removed",
    subjectType: "app_user",
    subjectId: userId,
  });
  return { ok: true, message: lead ? "They are now a lead engineer. It applies the next time they open a page." : "They now see only the jobs given to them." };
}
