import { test } from "node:test";
import assert from "node:assert/strict";

import { sharedDiaryProblems } from "./shared-diary";
import { tenantRequestsOpen, tenantsMayChooseTimes } from "./tenant-requests";
import { conflictingSlotStarts, acquireHold } from "../booking/holds";
import type { KvClient } from "../kv/store";

const SHARED = {
  BSCJ_TENANT_REQUESTS: "1",
  GOOGLE_CALENDAR_ID: "diary@calendar.example.invalid",
  BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID: "diary@calendar.example.invalid",
  UPSTASH_REDIS_REST_URL: "https://one.store.example.invalid",
  BSCJ_WEBSITE_HOLD_STORE: "one.store.example.invalid",
  BSCJ_WEBSITE_DAY_PLACES: "shared-1",
} as unknown as NodeJS.ProcessEnv;
const env = (change: Record<string, string>) => ({ ...SHARED, ...change }) as NodeJS.ProcessEnv;

test("open only with one calendar, one store of held times and one daily limit, all named", () => {
  assert.deepEqual(sharedDiaryProblems(SHARED), []);
  assert.equal(tenantRequestsOpen(SHARED), true);
  assert.equal(tenantRequestsOpen(env({ BSCJ_WEBSITE_HOLD_STORE: "https://ONE.store.example.invalid/" })), true, "pasted as an address");
  for (const change of [
    { BSCJ_TENANT_REQUESTS: "" },
    { BSCJ_MARKETING_ONLY: "1" },
    { BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID: "" },
    { BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID: "website@calendar.example.invalid" },
    { BSCJ_WEBSITE_HOLD_STORE: "" },
    { BSCJ_WEBSITE_HOLD_STORE: "two.store.example.invalid" },
    { BSCJ_WEBSITE_HOLD_STORE: "not a host" },
    { UPSTASH_REDIS_REST_URL: "" },
    { BSCJ_WEBSITE_DAY_PLACES: "" },
    { BSCJ_WEBSITE_DAY_PLACES: "shared-0" },
  ] as Record<string, string>[]) assert.equal(tenantRequestsOpen(env(change)), false, JSON.stringify(change));
});

test("no tenant chooses a time while the website keeps a diary of its own", () => {
  assert.equal(tenantsMayChooseTimes(SHARED), true);
  assert.equal(tenantsMayChooseTimes(env({ BSCJ_TENANT_REQUESTS: "" })), true, "a letting agent's tenants do not need the private landlords' page");
  assert.equal(tenantsMayChooseTimes(env({ BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID: "" })), true, "no other site to clash with");
  for (const change of [{ BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID: "website@calendar.example.invalid" }, { BSCJ_WEBSITE_HOLD_STORE: "" }, { BSCJ_WEBSITE_DAY_PLACES: "" }] as Record<string, string>[]) {
    assert.equal(tenantsMayChooseTimes(env(change)), false, JSON.stringify(change));
  }
});

test("what is wrong is said without repeating a calendar or store name", () => {
  const said = sharedDiaryProblems(env({ GOOGLE_CALENDAR_ID: "secretname", BSCJ_WEBSITE_HOLD_STORE: "secretstore" })).join(" ");
  assert.equal(sharedDiaryProblems(env({ GOOGLE_CALENDAR_ID: "secretname", BSCJ_WEBSITE_HOLD_STORE: "secretstore" })).length, 2);
  assert.ok(!/secret|example/.test(said), said);
});

/*
  The public website is a separate build with its own copy of the hold code. One
  store only works while both write the same keys for the same visit, so the form
  is fixed here. If this fails, change the website and this office together.
*/
test("a held time is written the way the public website writes it", async () => {
  const at = "2027-01-12T10:00:00.000Z";
  const written: [string, number][] = [];
  const store = {
    setIfAbsent: async (key: string, _value: string, ttl: number) => (written.push([key, ttl]), true),
    ttl: async () => 1800,
    get: async () => null,
  } as unknown as KvClient;
  await acquireHold(at, "cp12-boiler-service", undefined, store);
  assert.deepEqual(written, [["booking-hold:2027-01-12T10:00:00.000Z", 1800], ["booking-hold:2027-01-12T11:00:00.000Z", 1800]]);
  assert.deepEqual(conflictingSlotStarts(at, "cp12"), [at]);
  assert.equal(conflictingSlotStarts(at, "boiler-service").length, 2);
});
