import "server-only";

import { sql } from "drizzle-orm";

import type { getDb } from "@/lib/db/client";
import { websiteBookingMarks } from "@/lib/db/schema";

type Db = NonNullable<ReturnType<typeof getDb>>;

/**
 * First statement of a transaction that decides what a calendar entry is.
 *
 * Adding an entry as a job and marking it as a test are two tables, so no
 * unique key keeps them apart. Both queue here on the entry's own id, and each
 * then sees what the other committed.
 */
export const lockWebsiteEntry = (db: Db, eventId: string) => db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`website-entry:${eventId}`}, 0))`);

/** Second statement when adding: a live test mark divides by zero, which rolls the whole addition back. */
export const requireNotMarkedAsTest = (db: Db, eventId: string) =>
  db.execute(sql`select 1 / (1 - count(*)::int) as unmarked from ${websiteBookingMarks} where ${websiteBookingMarks.calendarEventId} = ${eventId} and ${websiteBookingMarks.restoredAt} is null`);
