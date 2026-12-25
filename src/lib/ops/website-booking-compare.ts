/**
 * One recorded job against the website calendar entry it came from. Pure.
 *
 * It says what is different and the one thing a person may choose to apply
 * here. Three rules decide what that can be:
 *
 * - An entry that is not there proves nothing. It might have been deleted,
 *   moved to another calendar, or cancelled, so nothing is offered.
 * - A different service or price changes what was agreed with the customer. It
 *   is shown and never applied.
 * - What this office's own rules refuse (started, finished, invoiced) stays
 *   refused, whatever the calendar says.
 */

import { entryVersion, readWebsiteBooking, type CalendarText } from "./website-booking-plan";

export type Act =
  /** Take the entry's time onto the job. */
  | "time"
  /** Cancel the job here, because the entry has been cancelled. */
  | "cancel"
  /** Nothing on the job changes. Record that a person saw the entry as it is now. */
  | "agree";

export type ComparedJob = { status: string; start: Date | null; end: Date | null; productId: string; pricePence: number };
export type AgreedEntry = { calendarKey: string | null; version: string | null; start: Date | null; end: Date | null };
export type Times = { start: Date | null; end: Date | null };

export type Comparison = {
  entry: "live" | "cancelled" | "gone";
  version: string | null;
  time: { here: Times; there: Times } | null;
  /** Something other than the time was edited since a person last agreed the entry. */
  otherDetails: boolean;
  /** Differences only a person can settle, in words. Never a customer's details. */
  needsPerson: string[];
  act: Act | null;
  /** Why a difference that could be applied cannot be, in words. */
  blocked: string | null;
};

const same = (a: Date | null, b: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);

export function compareWithEntry(input: {
  job: ComparedJob;
  agreed: AgreedEntry;
  event: CalendarText | null;
  /** Why this office's rules refuse a new time or a cancellation. Null when they allow it. */
  refusals: { time: string | null; cancel: string | null };
}): Comparison {
  const { job, agreed, event, refusals } = input;
  const nothing: Comparison = { entry: "gone", version: null, time: null, otherDetails: false, needsPerson: [], act: null, blocked: null };
  if (!event) return nothing;

  const version = entryVersion(event);
  if (event.status === "cancelled") {
    return { ...nothing, entry: "cancelled", version, act: refusals.cancel ? null : "cancel", blocked: refusals.cancel };
  }

  const entry = readWebsiteBooking(event);
  const needsPerson: string[] = [];
  if (entry.productId !== job.productId) needsPerson.push(entry.serviceText ? "The service on the entry is not the one on this job." : "The entry no longer says which service was booked.");
  if (entry.pricePence !== job.pricePence) needsPerson.push(entry.pricePence === null ? "The entry no longer gives a price that can be read." : "The price on the entry is not the one on this job.");

  const timed = event.start !== null && event.end !== null && event.end > event.start;
  if (!timed) needsPerson.push("The entry has no clear start and finish time.");
  const moved = timed && !(same(event.start, job.start) && same(event.end, job.end));

  // The same entry with its old time put back. If that is what was agreed, only the time was edited.
  const onlyTime = agreed.version === entryVersion({ ...event, status: "confirmed", start: agreed.start, end: agreed.end });
  const otherDetails = agreed.version !== null && agreed.version !== version && !onlyTime;

  const compared: Comparison = {
    entry: "live",
    version,
    time: moved ? { here: { start: job.start, end: job.end }, there: { start: event.start, end: event.end } } : null,
    otherDetails,
    needsPerson,
    act: null,
    blocked: null,
  };
  if (moved) return refusals.time ? { ...compared, blocked: refusals.time } : { ...compared, act: "time" };
  if (needsPerson.length === 0 && (agreed.version !== version || agreed.calendarKey === null)) return { ...compared, act: "agree" };
  return compared;
}
