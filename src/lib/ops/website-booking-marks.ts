import "server-only";

import { and, eq, isNull, sql } from "drizzle-orm";

import { recordAudit } from "@/lib/audit/record";
import { assertCan } from "@/lib/auth/roles";
import type { Session } from "@/lib/auth/session";
import { bookingReference } from "@/lib/booking/reference";
import { getDb } from "@/lib/db/client";
import { websiteBookingMarks } from "@/lib/db/schema";
import { lockWebsiteEntry } from "./website-entry-lock";
import { readWebsiteBookings, type ReadEvents } from "./website-bookings";

/**
 * Saying that a website booking is a test, and taking that back.
 *
 * Always a person, always one entry, always by its exact calendar id. Nothing
 * looks at a name, price or date to guess. The calendar entry is not touched:
 * a mark only takes it off the list of bookings to add.
 */

export type MarkResult = { status: "ok" } | { status: "refused"; reason: string };

const refused = (reason: string): MarkResult => ({ status: "refused", reason });
const RECORDED = "This booking is recorded as a job, so it cannot be marked as a test.";
export const MARK_REASON_MAX = 200;

export async function markWebsiteBookingAsTest(input: { session: Session; eventId: string; reason: unknown; now?: Date; readEvents?: ReadEvents }): Promise<MarkResult> {
  const { session, eventId } = input;
  assertCan(session.user.role, "job:schedule");

  const reason = typeof input.reason === "string" ? input.reason.trim().replace(/\s+/g, " ") : "";
  if (reason.length < 3 || reason.length > MARK_REASON_MAX) return refused(`Say why it is a test, in 3 to ${MARK_REASON_MAX} characters.`);

  const db = getDb();
  if (!db) return refused("The database is not available, so nothing was changed.");

  const found = await readWebsiteBookings(input.now, input.readEvents);
  if (found.status === "database_unavailable") return refused("The recorded jobs could not be read, so nothing was changed. Try again.");
  if (found.status !== "ok") return refused("The booking calendar could not be read just now, so nothing was changed. Try again.");
  const row = found.rows.find((r) => r.booking.eventId === eventId);
  if (!row) return refused("This booking is not in the website calendar, so nothing was changed.");
  if (row.decision === "marked_test") return refused("This booking is already marked as a test.");
  if (row.decision === "recorded" || row.decision === "recorded_differs") return refused(RECORDED);

  /* The same questions again inside the transaction, behind the lock that adding a booking also takes. */
  const reference = bookingReference(eventId);
  const [, written] = (await db.batch([
    lockWebsiteEntry(db, eventId),
    db.execute(sql`
      insert into website_booking_mark (calendar_event_id, reason, marked_by)
      select ${eventId}::text, ${reason}::text, ${session.user.id}::uuid
       where not exists (select 1 from job where calendar_event_id = ${eventId} or calendar_previous_event_id = ${eventId} or reference = ${reference})
         and not exists (select 1 from website_booking_source where calendar_event_id = ${eventId})
      on conflict (calendar_event_id) do update
         set reason = excluded.reason, marked_by = excluded.marked_by, marked_at = now(), restored_by = null, restored_at = null
       where website_booking_mark.restored_at is not null
      returning calendar_event_id`),
  ])) as unknown as { rows: unknown[] }[];
  if (written!.rows.length === 0) {
    const [marked] = await db
      .select({ id: websiteBookingMarks.calendarEventId })
      .from(websiteBookingMarks)
      .where(and(eq(websiteBookingMarks.calendarEventId, eventId), isNull(websiteBookingMarks.restoredAt)));
    return refused(marked ? "This booking is already marked as a test." : RECORDED);
  }

  await audit(session, "website_booking.marked_test", reference);
  return { status: "ok" };
}

/** Puts it back on the list. Needs no calendar: it only undoes what a person said here. */
export async function restoreWebsiteBooking(input: { session: Session; eventId: string }): Promise<MarkResult> {
  const { session, eventId } = input;
  assertCan(session.user.role, "job:schedule");
  const db = getDb();
  if (!db) return refused("The database is not available, so nothing was changed.");

  const restored = await db
    .update(websiteBookingMarks)
    .set({ restoredAt: new Date(), restoredBy: session.user.id })
    .where(and(eq(websiteBookingMarks.calendarEventId, eventId), isNull(websiteBookingMarks.restoredAt)))
    .returning({ id: websiteBookingMarks.calendarEventId });
  if (restored.length === 0) return refused("This booking is not marked as a test. Load the page again.");

  await audit(session, "website_booking.restored", bookingReference(eventId));
  return { status: "ok" };
}

/** The reference and who. The reason is free text and may name somebody, so it stays on the mark. */
const audit = (session: Session, kind: string, reference: string) =>
  recordAudit({ actorUserId: session.user.id, actorDescription: session.user.email, kind, subjectType: "website_booking", subjectId: reference, detail: { reference } });
