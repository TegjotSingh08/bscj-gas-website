/**
 * The "Access" line of a calendar event description.
 *
 * A job with a structured access arrangement (key collection, a key safe, a
 * named contact) carries those details in `job_access`, where they are scoped to
 * the office and the assigned engineer. The calendar is neither, and it syncs to
 * phones and shared calendars, so for those jobs the property's free-text
 * "access notes" are not copied across either: a code typed into a free-text box
 * must not become a calendar entry. The engineer reads the notes in the job.
 *
 * Jobs without an arrangement keep the line exactly as before.
 */
export function calendarAccessLine(
  propertyAccessNotes: string | null,
  hasAccessArrangement: boolean,
): string {
  if (hasAccessArrangement) {
    return "Access: arranged — details are on the job in the BSCJ app, not in the calendar.";
  }
  return `Access notes: ${propertyAccessNotes ?? "none given"}`;
}
