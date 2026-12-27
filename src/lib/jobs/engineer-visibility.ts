import "server-only";

import { and, eq, notInArray, sql, type SQL } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { certificates, documents, jobAccess, jobs } from "@/lib/db/schema";
import { includesGasSafetyRecord, PRODUCT_IDS } from "@/lib/booking/products";
import { TERMINAL_STATUSES } from "./lifecycle";

/**
 * How long an engineer sees names, numbers and access details, in one place.
 *
 * Decided by **what is left to do**, never by a number of days. The engineer's
 * screens and the office's use the same conditions, so what the office is told is
 * what the engineer's login can actually read. Nothing here deletes anything.
 *
 * | | How to get in | Names and numbers | Names on the record form |
 * | --- | --- | --- | --- |
 * | Visit not finished, further work included | yes | yes | yes |
 * | Finished, its gas safety record not released | no | yes | yes |
 * | Finished, no record needed | no | no | no |
 * | Record released | no | no | no |
 * | Released, and a correction sent back | no | no | yes |
 * | Cancelled | no | no | no |
 *
 * Keys are separate: whoever collected a set can see where it goes back until it is
 * back, whatever has happened to the job. See `access/service.ts`.
 */
export const visitOpen = notInArray(jobs.lifecycleStatus, [...TERMINAL_STATUSES]);

/** Finished work of a kind that has a record. A boiler service alone never has one. */
const recordExpected = and(
  eq(jobs.lifecycleStatus, "completed"),
  notInArray(jobs.productId, PRODUCT_IDS.filter((id) => !includesGasSafetyRecord(id))),
)!;

/** Finished, and no gas safety record has ever been released for it. */
export const recordUnreleased: SQL = sql`(${recordExpected} and not exists (select 1 from ${certificates} where ${certificates.jobId} = ${jobs.id}))`;

/** A record was released, and a later one has been sent back and not yet answered. */
export const correctionOpen: SQL = sql`(${recordExpected}
  and exists (select 1 from ${certificates} where ${certificates.jobId} = ${jobs.id})
  and exists (
    select 1 from ${documents} sent_back
    where sent_back.job_id = ${jobs.id} and sent_back.kind = 'certificate' and sent_back.returned_at is not null
      and not exists (
        select 1 from ${documents} answer
        where answer.job_id = ${jobs.id} and answer.kind = 'certificate' and answer.uploaded_at > sent_back.returned_at
      )
  ))`;

/** Somebody may still have to be spoken to. */
export const contactNeeded: SQL = sql`(${visitOpen} or ${recordUnreleased})`;

/** The names that are printed on the record. A correction needs these and nothing else. */
export const recordNamesNeeded: SQL = sql`(${contactNeeded} or ${correctionOpen})`;

export type EngineerSight = {
  /** Why names and numbers are still shown, or that they are not. */
  contacts: "visit_open" | "record_unreleased" | "closed";
  correctionOpen: boolean;
  keysOut: boolean;
};

/** For the office: what the engineer's login can still read about one job. `null` when it could not be checked. */
export async function engineerSight(jobId: string): Promise<EngineerSight | null> {
  const db = getDb();
  if (!db) return null;
  try {
    const [row] = await db
      .select({
        open: sql<boolean>`${visitOpen}`,
        unreleased: sql<boolean>`${recordUnreleased}`,
        correction: sql<boolean>`${correctionOpen}`,
        keysOut: sql<boolean>`(${jobAccess.keysCollectedAt} is not null and ${jobAccess.keysReturnedAt} is null)`,
      })
      .from(jobs)
      .leftJoin(jobAccess, eq(jobAccess.jobId, jobs.id))
      .where(eq(jobs.id, jobId))
      .limit(1);
    if (!row) return null;
    return {
      contacts: row.open ? "visit_open" : row.unreleased ? "record_unreleased" : "closed",
      correctionOpen: row.correction,
      keysOut: row.keysOut,
    };
  } catch {
    return null;
  }
}
