import { randomBytes, timingSafeEqual } from "node:crypto";

import {
  getKvClient,
  KvUnavailableError,
  type KvClient,
} from "@/lib/kv/store";

/**
 * One confirmation at a time for each day.
 *
 * Counting a day and then taking a place on it is two steps, and two requests
 * could otherwise both count seven. The lock covers only those two steps; see
 * `day-places.ts`, which is the one thing that takes it.
 *
 * **Shared with the public website**, on the same key. The lock runs out by itself,
 * so a request that dies cannot close a day.
 */

/** Long enough for one calendar read; short enough that a dead request clears quickly. */
export const DAILY_LOCK_TTL_SECONDS = 15;

/** About six seconds in all, so two customers confirming together both get an answer. */
const LOCK_ATTEMPTS = 24;
const LOCK_RETRY_MS = 250;

const LOCK_PREFIX = "booking-day:";

export function lockKey(isoDate: string): string {
  return `${LOCK_PREFIX}${isoDate}`;
}

export type DailyLock =
  | { status: "acquired"; token: string }
  /** Another booking for this date is in flight. The caller should back off. */
  | { status: "busy" }
  /** No store, so nothing is shared. `takePlace` decides what that allows. */
  | { status: "unavailable" };

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Constant-time comparison, so a token cannot be probed byte by byte. */
function tokensMatch(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * Takes the lock for one local date, retrying briefly if another booking holds
 * it. It is held across one calendar read, so a collision is a slight pause.
 */
export async function acquireDailyBookingLock(
  isoDate: string,
  client: KvClient | null = getKvClient(),
  attempts = LOCK_ATTEMPTS,
  waitMs = LOCK_RETRY_MS,
): Promise<DailyLock> {
  if (!client) return { status: "unavailable" };

  try {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const token = randomBytes(32).toString("hex");
      const won = await client.setIfAbsent(
        lockKey(isoDate),
        token,
        DAILY_LOCK_TTL_SECONDS,
      );
      if (won) return { status: "acquired", token };

      if (attempt < attempts - 1) await sleep(waitMs);
    }
    return { status: "busy" };
  } catch (error) {
    if (error instanceof KvUnavailableError) return { status: "unavailable" };
    throw error;
  }
}

/** Releases the lock, but only if this caller still owns it. */
export async function releaseDailyBookingLock(
  isoDate: string,
  token: string,
  client: KvClient | null = getKvClient(),
): Promise<boolean> {
  if (!client) return false;
  try {
    return await client.deleteIfEqual(lockKey(isoDate), token);
  } catch (error) {
    if (error instanceof KvUnavailableError) return false;
    throw error;
  }
}

/** Exported for tests that need to reason about ownership directly. */
export function dailyLockTokensMatch(a: string, b: string): boolean {
  return tokensMatch(a, b);
}
