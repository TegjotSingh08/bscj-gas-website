import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import { KvUnavailableError, type KvClient } from "@/lib/kv/store";
import { bookingConfigFor } from "./config";
import { DAY_PLACES_VERSION, findPlaces, givePlaceBack, keepPlace, REQUEST_PLACE_SECONDS, takePlace, withPlaces } from "./day-places";
import { zonedTimeToUtc } from "./time";

/*
  One day, a calendar and one shared store, with a clock that can be moved. This
  file is the same in the public website and in the office platform.
*/
const config = { ...bookingConfigFor("cp12"), minimumNoticeHours: 0 };
/** A working day a fortnight off, whenever this runs. */
const day = (() => {
  for (let ahead = 14; ; ahead += 1) {
    const at = new Date(Date.now() + ahead * 86_400_000);
    if (at.getUTCDay() !== 6) return { year: at.getUTCFullYear(), month: at.getUTCMonth() + 1, day: at.getUTCDate() };
  }
})();
const at = (hour: number) => zonedTimeToUtc({ ...day, hour, minute: 0 }, "Europe/London");
const visit = (hour: number) => ({ start: at(hour), end: new Date(at(hour).getTime() + 45 * 60_000) });
const isoDate = `${day.year}-${String(day.month).padStart(2, "0")}-${String(day.day).padStart(2, "0")}`;

const later = () => new Promise((resolve) => setTimeout(resolve, Math.random() * 4));

class Store implements KvClient {
  data = new Map<string, { value: string; until: number }>();
  now = 0;
  down = false;
  private live(key: string) {
    if (this.down) throw new KvUnavailableError();
    const entry = this.data.get(key);
    return entry && entry.until > this.now ? entry.value : null;
  }
  async setIfAbsent(key: string, value: string, ttl: number) {
    await later();
    if (this.live(key) !== null) return false;
    this.data.set(key, { value, until: this.now + ttl });
    return true;
  }
  async get(key: string) { await later(); return this.live(key); }
  async set(key: string, value: string, ttl: number) { this.live(key); this.data.set(key, { value, until: this.now + ttl }); }
  async deleteIfEqual(key: string, value: string) { return this.live(key) === value && this.data.delete(key); }
  async mget(keys: string[]) { await later(); return keys.map((key) => this.live(key)); }
  async ttl(key: string) { return this.live(key) === null ? -2 : this.data.get(key)!.until - this.now; }
  async incrementWithTtl() { return 1; }
}

let store: Store;
let calendar: { start: Date; end: Date }[];
/** Seven entries of the engineer's own, early in the day and clear of the times booked below. */
const seven = () => Array.from({ length: 7 }, (_, i) => ({ start: new Date(at(1).getTime() + i * 3_600_000), end: new Date(at(1).getTime() + i * 3_600_000 + 60_000) }));
beforeEach(() => { store = new Store(); calendar = seven(); });

const readTaken = async () => { const seen = [...calendar]; await later(); return seen; };
const take = (hour: number, owner: string, over: Partial<Parameters<typeof takePlace>[0]> = {}) =>
  takePlace({ ...visit(hour), owner, seconds: REQUEST_PLACE_SECONDS, config, readTaken, ...over }, store);

test("what is written in the shared store has not changed", async () => {
  // Read by another site. If this fails, change both together and raise the version.
  assert.equal(DAY_PLACES_VERSION, "shared-1");
  await keepPlace({ start: new Date("2027-01-12T10:00:00.000Z"), end: new Date("2027-01-12T10:45:00.000Z"), owner: "job:1", seconds: 60 }, store);
  assert.deepEqual([...store.data].map(([key, { value }]) => [key, value]), [["booking-place:2027-01-12T10:00:00.000Z", "job:1|2027-01-12T10:45:00.000Z"]]);
});

describe("the eighth place", () => {
  test("goes to one of many confirming different times together, though none has reached the calendar", async () => {
    for (let round = 0; round < 25; round += 1) {
      store = new Store();
      const outcomes = await Promise.all([11, 13, 15, 17, 19].map((hour) => take(hour, `customer-${hour}`)));
      assert.equal(outcomes.filter((o) => o.status === "taken_for_you").length, 1, JSON.stringify(outcomes));
      assert.ok(outcomes.every((o) => ["taken_for_you", "day_full"].includes(o.status)), JSON.stringify(outcomes));
    }
  });

  test("with two places left, two together both get one", async () => {
    calendar = seven().slice(1);
    const outcomes = await Promise.all([take(13, "a"), take(17, "b")]);
    assert.deepEqual(outcomes.map((o) => o.status), ["taken_for_you", "taken_for_you"]);
  });

  test("the same time goes to one of two", async () => {
    calendar = [];
    const outcomes = await Promise.all([take(13, "a"), take(13, "b")]);
    assert.deepEqual(outcomes.map((o) => o.status).sort(), ["slot_taken", "taken_for_you"]);
  });

  test("the same attempt sent again is not refused by its own place, and does not use a second", async () => {
    calendar = seven().slice(1);
    assert.equal((await take(13, "a")).status, "taken_for_you");
    assert.equal((await take(13, "a")).status, "taken_for_you");
    assert.equal((await take(17, "b")).status, "taken_for_you");
    assert.equal((await take(19, "c")).status, "day_full");
  });
});

describe("a place and the calendar", () => {
  test("one visit is counted once, before and after it is written", async () => {
    calendar = seven().slice(1);
    assert.equal((await take(13, "a")).status, "taken_for_you");
    calendar.push(visit(13));
    assert.equal(withPlaces(calendar, await findPlaces([isoDate], undefined, store)).length, 7);
    assert.equal((await take(17, "b")).status, "taken_for_you");
    assert.equal((await take(19, "c")).status, "day_full");
  });

  test("a write that never landed frees the place when it runs out", async () => {
    assert.equal((await take(13, "a")).status, "taken_for_you");
    assert.equal((await take(17, "b")).status, "day_full");
    store.now += REQUEST_PLACE_SECONDS + 1;
    assert.equal((await take(17, "b")).status, "taken_for_you");
  });

  test("a visit saved but still not written keeps its place while it is renewed", async () => {
    const saved = { ...visit(13), owner: "job:1", seconds: 1800 };
    assert.equal(await keepPlace(saved, store), true);
    for (let passes = 0; passes < 4; passes += 1) {
      store.now += 900;
      assert.equal(await keepPlace(saved, store), true);
      assert.equal((await take(17, "b")).status, "day_full");
    }
  });

  test("a place is given back by its owner and by nobody else", async () => {
    await keepPlace({ ...visit(13), owner: "job:1", seconds: 1800 }, store);
    await givePlaceBack(at(13), "job:2", store);
    assert.equal((await findPlaces([isoDate], undefined, store))?.length, 1);
    assert.equal(await keepPlace({ ...visit(13), owner: "job:2", seconds: 1800 }, store), false);
    await givePlaceBack(at(13), "job:1", store);
    assert.equal((await findPlaces([isoDate], undefined, store))?.length, 0);
  });

  test("a visit written and given back while the calendar is being read is still seen", async () => {
    calendar = seven().slice(1);
    await keepPlace({ ...visit(13), owner: "job:1", seconds: 1800 }, store);
    // The write lands and the place goes exactly between the two reads.
    const outcome = await take(17, "b", { readTaken: async () => { calendar.push(visit(13)); await givePlaceBack(at(13), "job:1", store); return [...calendar]; } });
    assert.equal(outcome.status, "taken_for_you");
    assert.equal((await take(19, "c")).status, "day_full");
  });
});

describe("when something goes wrong", () => {
  test("a request that outlives its lock does not get a place somebody else counted without", async () => {
    let other: string | undefined;
    const slow = await take(13, "slow", {
      readTaken: async () => {
        const seen = [...calendar];
        store.now += 20; // Longer than the lock lasts, and another customer comes in meanwhile.
        other = (await take(17, "quick")).status;
        return seen;
      },
    });
    assert.equal(other, "taken_for_you");
    assert.equal(slow.status, "day_busy");
    assert.equal((await findPlaces([isoDate], undefined, store))?.length, 1);
  });

  test("the day is released when the calendar cannot be read, and nothing is left behind", async () => {
    await assert.rejects(take(13, "a", { readTaken: async () => { throw new Error("calendar down"); } }), /calendar down/);
    assert.equal(store.data.size, 0);
    assert.equal((await take(17, "b")).status, "taken_for_you");
  });

  test("with the store away, the last place is not given out and earlier ones are", async () => {
    store.down = true;
    assert.equal((await take(13, "a")).status, "cannot_tell");
    calendar = seven().slice(1);
    assert.equal((await take(13, "a")).status, "taken_for_you");
    calendar = [...seven(), visit(19)];
    assert.equal((await take(13, "a")).status, "day_full");
  });

  test("the store going away after the count is treated the same way", async () => {
    assert.equal((await take(13, "a", { readTaken: async () => { store.down = true; return [...calendar]; } })).status, "cannot_tell");
  });
});
