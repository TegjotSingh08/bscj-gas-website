import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { compareWithEntry } from "./website-booking-compare";
import { entryVersion, planWebsiteBookings, readWebsiteBooking, type CalendarText } from "./website-booking-plan";
import { prepareWebsiteBooking } from "./website-booking-prepare";

const start = new Date("2026-12-29T11:00:00Z");
const end = new Date("2026-12-29T11:45:00Z");
const event = (over: Partial<CalendarText> = {}): CalendarText => ({
  id: "bscja", status: "confirmed", start, end, createdAt: null,
  description: "Service: Gas Safety Certificate (CP12)\nPrice: £45 total (£45 base)\nBooking source: website", ...over,
});
const agreed = { calendarKey: "k", version: entryVersion(event()), start, end };
const job = { status: "scheduled", start, end, productId: "cp12", pricePence: 4500 };
const none = { time: null, cancel: null };
const compare = (over: Partial<Parameters<typeof compareWithEntry>[0]> = {}) => compareWithEntry({ job, agreed, event: event(), refusals: none, ...over });

describe("comparing a job with its entry", () => {
  test("nothing to do when they agree", () => assert.deepEqual([compare().act, compare().needsPerson], [null, []]));

  test("an entry with no clear time is a question, never a time to apply", () => {
    for (const over of [{ start: null }, { end: null }, { end: start }]) {
      const c = compare({ event: event(over) });
      assert.deepEqual([c.time, c.act, c.needsPerson], [null, null, ["The entry has no clear start and finish time."]]);
    }
  });

  test("a new length alone counts as a new time", () => {
    const c = compare({ event: event({ end: new Date("2026-12-29T12:00:00Z") }) });
    assert.deepEqual([c.act, c.time?.here.end], ["time", end]);
  });

  test("a different service or price stays on show beside a new time, and alone offers nothing", () => {
    const description = "Service: Annual Boiler Service\nPrice: £60 total\nBooking source: website";
    assert.deepEqual([compare({ event: event({ description }) }).act, compare({ event: event({ description }) }).needsPerson.length], [null, 2]);
    const both = compare({ event: event({ description, start: new Date("2026-12-29T10:00:00Z") }) });
    assert.deepEqual([both.act, both.needsPerson.length], ["time", 2]);
  });

  test("this office's own refusals win over the calendar, with the reason", () => {
    const refusals = { time: "The visit has started.", cancel: "It is invoiced." };
    const moved = compare({ refusals, event: event({ start: new Date("2026-12-29T10:00:00Z") }) });
    assert.deepEqual([moved.act, moved.blocked], [null, "The visit has started."]);
    const cancelled = compare({ refusals, event: event({ status: "cancelled" }) });
    assert.deepEqual([cancelled.act, cancelled.blocked], [null, "It is invoiced."]);
  });

  test("gone offers nothing, even where cancelling would be allowed", () => assert.deepEqual([compare({ event: null }).entry, compare({ event: null }).act], ["gone", null]));
});

describe("a test mark", () => {
  const mark = { reason: "Trying the site", markedAt: start, markedByName: null };
  test("applies to its own entry only, and cannot be prepared as a job", () => {
    const rows = planWebsiteBookings([event(), event({ id: "bscjb" })].map(readWebsiteBooking), [], new Map([["bscja", mark]]));
    const by = Object.fromEntries(rows.map((r) => [r.booking.eventId, r]));
    assert.equal(by.bscja!.decision, "marked_test");
    assert.notEqual(by.bscjb!.decision, "marked_test");
    assert.match(prepareWebsiteBooking(by.bscja!, start).blocked.join(" "), /marked as a test/);
  });
  test("never hides a booking that is recorded as a job", () => {
    const recorded = { id: "j", reference: "x", calendarEventId: "bscja", calendarPreviousEventId: null, appointmentStart: start, pricePence: 4500, productId: "cp12", postcode: null };
    assert.equal(planWebsiteBookings([readWebsiteBooking(event())], [recorded], new Map([["bscja", mark]]))[0]!.decision, "recorded");
  });
});
