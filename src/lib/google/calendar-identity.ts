import { createHash } from "node:crypto";

/**
 * Which calendar is which. Configuration only: nothing here reaches Google.
 *
 * This office writes to one calendar and may read the public website's
 * bookings from another. A job remembers which one its entry came from as a
 * fingerprint, because a calendar's id is an address and the comparison is all
 * that is ever needed.
 */

/** The one fingerprint used everywhere a calendar is remembered or compared. Null for no calendar. */
export function calendarKey(calendarId: string | null | undefined): string | null {
  const id = calendarId?.trim();
  return id ? createHash("sha256").update(`calendar|${id}`).digest("hex") : null;
}

/** The calendar this office writes its own appointments to. */
export const officeCalendarId = (): string | null => process.env.GOOGLE_CALENDAR_ID?.trim() || null;

/** The calendar website bookings are read from. The office's own unless another is named. */
export const websiteCalendarId = (): string | null => process.env.BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID?.trim() || officeCalendarId();
