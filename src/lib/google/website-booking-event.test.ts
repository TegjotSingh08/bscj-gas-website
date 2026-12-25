import { afterEach, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";

import { fetchWebsiteBookingEvent } from "./calendar";
import { calendarKey, officeCalendarId, websiteCalendarId } from "./calendar-identity";

/** Reading one website entry: from the right calendar, by GET, and never mistaking a failure for an answer. */

const realFetch = globalThis.fetch;
const NAMES = ["GOOGLE_CALENDAR_ID", "GOOGLE_SERVICE_ACCOUNT_EMAIL", "GOOGLE_PRIVATE_KEY", "BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID"] as const;
const saved = Object.fromEntries(NAMES.map((n) => [n, process.env[n]]));
let asked: { url: string; method: string }[] = [];
let answer: () => Response;

beforeEach(() => {
  process.env.GOOGLE_CALENDAR_ID = "office@example.invalid";
  process.env.BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID = "website@example.invalid";
  process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL = "reader@example.invalid";
  process.env.GOOGLE_PRIVATE_KEY = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }) as string;
  asked = [];
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    if (String(input).includes("oauth2")) return Response.json({ access_token: "synthetic", expires_in: 3600 });
    asked.push({ url: String(input), method: init?.method ?? "GET" });
    return answer();
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const n of NAMES) {
    if (saved[n] === undefined) delete process.env[n];
    else process.env[n] = saved[n];
  }
});

describe("fetchWebsiteBookingEvent", () => {
  test("one GET, to the website's calendar and not the office's", async () => {
    answer = () => Response.json({ id: "bscja", status: "cancelled", start: { dateTime: "2026-12-29T11:00:00Z" } });
    const found = await fetchWebsiteBookingEvent("bscja");
    assert.deepEqual([found?.status, found?.start?.toISOString(), found?.end, found?.description], ["cancelled", "2026-12-29T11:00:00.000Z", null, ""]);
    assert.equal(asked.length, 1);
    assert.equal(asked[0]!.method, "GET");
    assert.match(asked[0]!.url, /calendars\/website%40example\.invalid\/events\/bscja\?/);
  });

  test("not there is null; refused, broken or a different entry raises", async () => {
    for (const status of [404, 410]) {
      answer = () => new Response("", { status });
      assert.equal(await fetchWebsiteBookingEvent("bscja"), null);
    }
    for (const bad of [() => new Response("", { status: 403 }), () => new Response("", { status: 500 }), () => Response.json({ id: "bscjb" }), () => Response.json({})]) {
      answer = bad;
      await assert.rejects(fetchWebsiteBookingEvent("bscja"));
    }
  });
});

test("a calendar is remembered by fingerprint, and no calendar matches nothing", () => {
  assert.equal(calendarKey(" website@example.invalid "), calendarKey("website@example.invalid"));
  assert.notEqual(calendarKey("website@example.invalid"), calendarKey("office@example.invalid"));
  assert.doesNotMatch(calendarKey("website@example.invalid")!, /website/);
  assert.deepEqual([calendarKey(null), calendarKey(" ")], [null, null]);
  delete process.env.BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID;
  assert.equal(websiteCalendarId(), officeCalendarId());
});
