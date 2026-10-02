import "server-only";

import { and, asc, eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { appUsers, engineerCertificateProfiles } from "@/lib/db/schema";
import { assertCan } from "@/lib/auth/roles";
import type { Session } from "@/lib/auth/session";
import { recordAudit } from "@/lib/audit/record";
import {
  EMPTY_ENGINEER_CERTIFICATE_PROFILE,
  parseEngineerCertificateProfile,
  validateProfile,
  type EngineerCertificateProfile,
} from "./certificate-profile";

/**
 * Reading and writing the engineers' certificate profiles.
 *
 * **Who may write one: administrators, and nobody else.** Every write asserts
 * `user:manage` *and* that the session's scope is the whole business, because
 * these details are BSCJ's statement about who carried out an inspection. An
 * engineer cannot edit their own — not because they would lie, but because a
 * Gas Safe registration printed on a compliance document is the office's
 * record, and an engineer who could change it could change it mid-visit.
 *
 * **Reading is different and is deliberately not a capability check.** The
 * prefill needs the profile of whichever engineer is *assigned to the job* —
 * which may not be the person asking, when an administrator opens the
 * generator on somebody's job. So `getProfileFor` takes a user id the caller
 * has already derived from the job row on the server and returns the strings;
 * it is never handed an id from a browser. The access decision belongs to the
 * job, and `canAccessAssignedJob` has already made it by the time this runs.
 *
 * Every read degrades to the empty profile when there is no database or no
 * row. A missing profile is a normal state — a new engineer has none — and it
 * must produce visible gaps on the certificate rather than an error.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const NOT_FOUND = "That engineer could not be found.";
const NO_DATABASE = "The database is not configured.";

/** The profile stored against one account, or an empty one. */
export async function getProfileFor(
  userId: string | null,
): Promise<EngineerCertificateProfile> {
  const db = getDb();
  if (!db || !userId || !UUID.test(userId)) {
    return { ...EMPTY_ENGINEER_CERTIFICATE_PROFILE, addressLines: [] };
  }

  try {
    const [row] = await db
      .select({
        printName: engineerCertificateProfiles.printName,
        companyName: engineerCertificateProfiles.companyName,
        addressLines: engineerCertificateProfiles.addressLines,
        postcode: engineerCertificateProfiles.postcode,
        phone: engineerCertificateProfiles.phone,
        gasSafeNumber: engineerCertificateProfiles.gasSafeNumber,
        idCardNumber: engineerCertificateProfiles.idCardNumber,
      })
      .from(engineerCertificateProfiles)
      .where(eq(engineerCertificateProfiles.userId, userId))
      .limit(1);

    if (!row) {
      return { ...EMPTY_ENGINEER_CERTIFICATE_PROFILE, addressLines: [] };
    }

    /*
      Parsed on the way out as well as in. The address column is `jsonb` and a
      row could predate a change to the shape; a reader should never have to
      wonder whether what it holds is what this module means by a profile.
    */
    return parseEngineerCertificateProfile(row);
  } catch {
    return { ...EMPTY_ENGINEER_CERTIFICATE_PROFILE, addressLines: [] };
  }
}

export type StaffMember = {
  id: string;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  /** Whether a certificate profile has been written for this account. */
  hasProfile: boolean;
  companyName: string | null;
};

/**
 * The engineers an administrator can hold a profile for.
 *
 * **Engineers only**, and that is the whole of the filter. An administrator's
 * account does not carry out inspections, and an agency user is not BSCJ's
 * staff at all — listing either here would invite somebody to fill in a
 * profile that can never reach a certificate.
 */
export async function listEngineers(
  session: Session,
): Promise<StaffMember[] | null> {
  assertCan(session.user.role, "user:manage");
  if (session.scope.kind !== "all") return null;

  const db = getDb();
  if (!db) return null;

  try {
    const rows = await db
      .select({
        id: appUsers.id,
        name: appUsers.name,
        email: appUsers.email,
        role: appUsers.role,
        isActive: appUsers.isActive,
        companyName: engineerCertificateProfiles.companyName,
        profileId: engineerCertificateProfiles.id,
      })
      .from(appUsers)
      .leftJoin(
        engineerCertificateProfiles,
        eq(engineerCertificateProfiles.userId, appUsers.id),
      )
      .where(eq(appUsers.role, "engineer"))
      .orderBy(asc(appUsers.name));

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      isActive: row.isActive,
      hasProfile: row.profileId !== null,
      companyName: row.companyName,
    }));
  } catch {
    return null;
  }
}

export type EngineerWithProfile = {
  user: { id: string; name: string; email: string; isActive: boolean };
  profile: EngineerCertificateProfile;
  updatedAt: Date | null;
  updatedByName: string | null;
};

/** One engineer and their profile, for the editor. Administrators only. */
export async function getEngineerWithProfile(
  session: Session,
  userId: string,
): Promise<EngineerWithProfile | null> {
  assertCan(session.user.role, "user:manage");
  if (session.scope.kind !== "all") return null;

  const db = getDb();
  if (!db || !UUID.test(userId)) return null;

  const [user] = await db
    .select({
      id: appUsers.id,
      name: appUsers.name,
      email: appUsers.email,
      isActive: appUsers.isActive,
      role: appUsers.role,
    })
    .from(appUsers)
    .where(and(eq(appUsers.id, userId), eq(appUsers.role, "engineer")))
    .limit(1);

  if (!user) return null;

  const [row] = await db
    .select({
      printName: engineerCertificateProfiles.printName,
      companyName: engineerCertificateProfiles.companyName,
      addressLines: engineerCertificateProfiles.addressLines,
      postcode: engineerCertificateProfiles.postcode,
      phone: engineerCertificateProfiles.phone,
      gasSafeNumber: engineerCertificateProfiles.gasSafeNumber,
      idCardNumber: engineerCertificateProfiles.idCardNumber,
      updatedAt: engineerCertificateProfiles.updatedAt,
      updatedBy: engineerCertificateProfiles.updatedBy,
    })
    .from(engineerCertificateProfiles)
    .where(eq(engineerCertificateProfiles.userId, userId))
    .limit(1);

  let updatedByName: string | null = null;
  if (row?.updatedBy) {
    const [editor] = await db
      .select({ name: appUsers.name })
      .from(appUsers)
      .where(eq(appUsers.id, row.updatedBy))
      .limit(1);
    updatedByName = editor?.name ?? null;
  }

  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      isActive: user.isActive,
    },
    profile: row
      ? parseEngineerCertificateProfile(row)
      : { ...EMPTY_ENGINEER_CERTIFICATE_PROFILE, addressLines: [] },
    updatedAt: row?.updatedAt ?? null,
    updatedByName,
  };
}

export type SaveProfileResult =
  | { ok: true; profile: EngineerCertificateProfile }
  | { ok: false; error: string; problems?: readonly string[] };

/**
 * Writes an engineer's certificate profile.
 *
 * **It changes no document.** Certificates already drawn carry a copy of
 * these values rendered into a PDF, and nothing here reaches back into one. A
 * draft an engineer is part-way through is not rewritten either: the
 * generator lays the stored draft over the prefill, so what somebody has
 * already typed always wins, and a difference is shown rather than applied.
 *
 * Upsert rather than insert-or-update by hand, so two administrators saving
 * at once produce one row and a last-write-wins rather than a unique
 * violation.
 */
export async function saveEngineerProfile(input: {
  session: Session;
  userId: string;
  profile: unknown;
}): Promise<SaveProfileResult> {
  const { session, userId } = input;
  assertCan(session.user.role, "user:manage");
  if (session.scope.kind !== "all") {
    return { ok: false, error: NOT_FOUND };
  }

  const db = getDb();
  if (!db) return { ok: false, error: NO_DATABASE };
  if (!UUID.test(userId)) return { ok: false, error: NOT_FOUND };

  /*
    The account has to exist and has to be an engineer. The id arrives from a
    form and is treated as nothing more than a lookup key — writing a
    certificate profile against an administrator or an agency user would be
    storing detail that can never reach a certificate.
  */
  const [user] = await db
    .select({ id: appUsers.id, name: appUsers.name })
    .from(appUsers)
    .where(and(eq(appUsers.id, userId), eq(appUsers.role, "engineer")))
    .limit(1);

  if (!user) return { ok: false, error: NOT_FOUND };

  const profile = parseEngineerCertificateProfile(input.profile);
  const problems = validateProfile(profile);
  if (problems.length > 0) {
    return {
      ok: false,
      error: "That profile could not be saved.",
      problems,
    };
  }

  const now = new Date();
  await db
    .insert(engineerCertificateProfiles)
    .values({
      userId,
      printName: profile.printName,
      companyName: profile.companyName,
      addressLines: profile.addressLines,
      postcode: profile.postcode,
      phone: profile.phone,
      gasSafeNumber: profile.gasSafeNumber,
      idCardNumber: profile.idCardNumber,
      updatedBy: session.user.id,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: engineerCertificateProfiles.userId,
      set: {
        printName: profile.printName,
        companyName: profile.companyName,
        addressLines: profile.addressLines,
        postcode: profile.postcode,
        phone: profile.phone,
        gasSafeNumber: profile.gasSafeNumber,
        idCardNumber: profile.idCardNumber,
        updatedBy: session.user.id,
        updatedAt: now,
      },
    });

  /*
    Audited by account, never by value. Who changed whose certificate details
    and when is worth keeping; a log line carrying a Gas Safe registration is
    a copy of the thing in a second place for no benefit.
  */
  await recordAudit({
    kind: "engineer.certificate_profile_saved",
    actorUserId: session.user.id,
    subjectType: "app_user",
    subjectId: userId,
    detail: { engineer: user.name },
  });

  return { ok: true, profile };
}
