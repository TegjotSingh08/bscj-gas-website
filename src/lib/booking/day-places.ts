import {
  getKvClient,
  KvUnavailableError,
  type KvClient,
} from "@/lib/kv/store";
import { bookingConfig } from "./config";
import { acquireDailyBookingLock, lockKey, releaseDailyBookingLock } from "./daily-limit";
import {
  candidateSlotsForDate,
  countBookingsOnDate,
  isSlotStillAvailable,
  type Interval,
} from "./slots";
import { isoDateInZone } from "./time";

/**
 * A day's places, shared by every way of booking one.
 *
 * **This file is the same in the public website and in the office platform.**
 * The daily limit only holds while both use it, on one store, so change them
 * together and raise `DAY_PLACES_VERSION` if what is written ever changes.
 *
 * Google Calendar says how full a day is, but a confirmation counts first and is
 * shown there a moment later, or much later if the write fails. In that gap a
 * second confirmation for a different time would count the same seven and make a
 * ninth. So, before anything is written, a confirmation:
 *
 * 1. takes the day's short lock;
 * 2. reads the places already taken, and only then the calendar;
 * 3. counts the two together, leaving out a place the calendar already shows;
 * 4. records its own place, and checks that the lock is still its own.
 *
 * A place is one visit with its own start, not a number that is added to, so there
 * is nothing to drift: the count is worked out afresh from the calendar each time.
 * Places are read **before** the calendar because one is only ever removed after the
 * calendar shows the visit. Read the other way round, a visit could be missed by both.
 */

/** What both sides must agree on. The office compares this with what it is told. */
export const DAY_PLACES_VERSION = "shared-1";

/** A booking that writes the calendar in the same request. Long enough for a slow write to land. */
export const REQUEST_PLACE_SECONDS = 300;

/** A visit saved here whose calendar entry follows. Renewed each time the write is retried. */
export const SAVED_PLACE_SECONDS = 1800;

const PLACE_PREFIX = "booking-place:";

const placeKey = (start: Date) => `${PLACE_PREFIX}${start.toISOString()}`;
/** Times and an opaque id. Never a name, an address or a reference. */
const placeValue = (owner: string, end: Date) => `${owner}|${end.toISOString()}`;

function readPlace(value: string | null, start: Date): (Interval & { owner: string }) | null {
  if (!value) return null;
  const at = value.lastIndexOf("|");
  const end = new Date(value.slice(at + 1));
  if (at < 1 || Number.isNaN(end.getTime())) return null;
  return { start, end, owner: value.slice(0, at) };
}

/** Taken places on these dates. `null` means the store could not be asked, which is not "none". */
export async function findPlaces(
  isoDates: string[],
  exceptOwner?: string,
  client: KvClient | null = getKvClient(),
): Promise<Interval[] | null> {
  if (!client) return null;
  // Every start any service could have, whatever its length.
  const starts = isoDates.flatMap((date) =>
    candidateSlotsForDate(date, { ...bookingConfig, appointmentMinutes: 0 }).map((slot) => slot.start),
  );
  if (starts.length === 0) return [];
  try {
    const values = await client.mget(starts.map(placeKey));
    return starts.flatMap((start, index) => {
      const place = readPlace(values[index], start);
      return place && place.owner !== exceptOwner ? [{ start: place.start, end: place.end }] : [];
    });
  } catch (error) {
    if (error instanceof KvUnavailableError) return null;
    throw error;
  }
}

/** The calendar, plus places it does not show yet. One it already shows is not counted twice. */
export function withPlaces(busy: readonly Interval[], places: readonly Interval[] | null): Interval[] {
  return [
    ...busy,
    ...(places ?? []).filter((place) => !busy.some((period) => period.start <= place.start && period.end >= place.end)),
  ];
}

/** Records or renews a place. False when somebody else has that start. */
export async function keepPlace(
  input: { start: Date; end: Date; owner: string; seconds: number },
  client: KvClient | null = getKvClient(),
): Promise<boolean | null> {
  if (!client) return null;
  const key = placeKey(input.start);
  const value = placeValue(input.owner, input.end);
  try {
    if (await client.setIfAbsent(key, value, input.seconds)) return true;
    const held = readPlace(await client.get(key), input.start);
    // Gone between the two calls: it ran out. Try once more, on the same terms.
    if (!held) return await client.setIfAbsent(key, value, input.seconds);
    if (held.owner !== input.owner) return false;
    await client.set(key, value, input.seconds);
    return true;
  } catch (error) {
    if (error instanceof KvUnavailableError) return null;
    throw error;
  }
}

/** Gives a place back, only if it is still this owner's. Otherwise it runs out by itself. */
export async function givePlaceBack(
  start: Date,
  owner: string,
  client: KvClient | null = getKvClient(),
): Promise<void> {
  if (!client) return;
  try {
    const value = await client.get(placeKey(start));
    if (value && readPlace(value, start)?.owner === owner) await client.deleteIfEqual(placeKey(start), value);
  } catch (error) {
    if (!(error instanceof KvUnavailableError)) throw error;
  }
}

export type PlaceOutcome =
  | { status: "taken_for_you" }
  /** Somebody else is confirming on that day. Trying again in a moment is right. */
  | { status: "day_busy" }
  | { status: "day_full" }
  | { status: "slot_taken" }
  /** The shared store cannot be reached and this could be the day's last place. */
  | { status: "cannot_tell" };

/**
 * Takes a place on a day, or says why not. Nothing may be written to the calendar
 * or saved as an appointment until this has answered `taken_for_you`.
 *
 * `readTaken` is asked after the shared places, and its errors are the caller's.
 *
 * **When the shared store cannot be reached** nobody can be stopped from confirming
 * at the same moment, so the day's last place is not given out online; the customer
 * is asked to get in touch. Below that, bookings carry on from the calendar alone,
 * as they always have.
 */
export async function takePlace(
  input: {
    start: Date;
    end: Date;
    owner: string;
    seconds: number;
    config: typeof bookingConfig;
    readTaken: () => Promise<Interval[]>;
  },
  client: KvClient | null = getKvClient(),
): Promise<PlaceOutcome> {
  const { start, end, owner, config } = input;
  const isoDate = isoDateInZone(start, config.timeZone);

  const check = async (places: Interval[] | null): Promise<PlaceOutcome> => {
    const taken = withPlaces(await input.readTaken(), places);
    const count = countBookingsOnDate(taken, isoDate, config);
    if (count >= config.maximumBookingsPerDay) return { status: "day_full" };
    if (!isSlotStillAvailable(start.toISOString(), taken, new Date(), config)) return { status: "slot_taken" };
    if (places === null && count >= config.maximumBookingsPerDay - 1) return { status: "cannot_tell" };
    return { status: "taken_for_you" };
  };

  const lock = await acquireDailyBookingLock(isoDate, client);
  if (lock.status === "busy") return { status: "day_busy" };
  if (lock.status === "unavailable") return check(null);

  try {
    const places = await findPlaces([isoDate], owner, client);
    const outcome = await check(places);
    if (outcome.status !== "taken_for_you" || places === null) return outcome;

    const kept = await keepPlace({ start, end, owner, seconds: input.seconds }, client);
    if (kept === false) return { status: "slot_taken" };
    // The store went away after the count. Same answer as if it had been away throughout.
    if (kept === null) return check(null);

    /*
      The lock runs out by itself, so a very slow request may have outlived it. If it
      is still ours here, whoever takes it next will see the place just recorded. If
      it is not, somebody may have counted without it: give it back and start again.
    */
    const ours = client !== null && (await holdsDay(isoDate, lock.token, client));
    if (ours) return { status: "taken_for_you" };
    await givePlaceBack(start, owner, client);
    return { status: "day_busy" };
  } finally {
    await releaseDailyBookingLock(isoDate, lock.token, client);
  }
}

async function holdsDay(isoDate: string, token: string, client: KvClient): Promise<boolean> {
  try {
    return (await client.get(lockKey(isoDate))) === token;
  } catch (error) {
    if (error instanceof KvUnavailableError) return false;
    throw error;
  }
}
