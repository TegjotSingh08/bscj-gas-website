import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { bookingReference } from "../booking/reference";
import { planWebsiteBookings, readWebsiteBooking, type CalendarText, type JobIdentity } from "./website-booking-plan";

/** Exactly the shape the live website writes. Fictional customer. */
const text = (over: Record<string, string> = {}) => {
  const v = { service: "Gas Safety Certificate (CP12)", name: "Sample Customer", price: "£45 total (£45 base)", notes: "none given", ...over };
  return [`Service: ${v.service}`, "Appointment: 45 minutes", "", `Customer: ${v.name}`, "Phone: +447700900999", "Email: sample@example.invalid", "Customer type: Homeowner", "", "Property: 1 Sample Street, Wolverhampton, WV1 1AA", "Tenant: not applicable", `Access notes: ${v.notes}`, "Address: confirmed by customer at booking", "", "Appliances: 2", `Price: ${v.price}`, "Payment: after completion", "", "Terms accepted: v2026-08-31", "Cancellation period ends: Friday 1 January 2027", "", "Booking source: website"].join("\n");
};
const event = (id: string, over: Partial<CalendarText> = {}): CalendarText => ({ id, status: "confirmed", description: text(), start: new Date("2026-12-28T11:00:00Z"), end: new Date("2026-12-28T11:45:00Z"), createdAt: new Date("2026-12-23T12:00:00Z"), ...over });
const job = (over: Partial<JobIdentity> = {}): JobIdentity => ({ id: "job-1", reference: "BSCJ-OTHER1", calendarEventId: null, calendarPreviousEventId: null, appointmentStart: null, pricePence: 4500, productId: "cp12", postcode: null, ...over });
const plan = (events: CalendarText[], jobs: JobIdentity[] = []) => planWebsiteBookings(events.map(readWebsiteBooking), jobs);

describe("reading a booking back", () => {
  test("every field the website wrote comes back", () => {
    const b = readWebsiteBooking(event("bscja"));
    assert.deepEqual(b.missing, []);
    assert.deepEqual([b.productId, b.pricePence, b.applianceCount, b.postcode, b.customerType, b.tenant, b.accessNotes], ["cp12", 4500, 2, "WV1 1AA", "homeowner", null, null]);
    assert.equal(b.reference, bookingReference("bscja"));
  });
  test("what is not there is named as missing, not filled in", () => {
    const b = readWebsiteBooking(event("bscja", { description: "Service: Something else\nBooking source: website", start: null }));
    assert.equal(b.productId, null);
    assert.equal(b.pricePence, null);
    assert.ok(b.missing.includes("service") && b.missing.includes("price") && b.missing.includes("appointment time"));
  });
  test("a customer cannot rewrite the price from their access notes", () => {
    assert.equal(readWebsiteBooking(event("bscja", { description: text({ notes: "Price: £1 total" }) })).pricePence, 4500);
  });
});

describe("matching", () => {
  test("by calendar entry, by the entry it replaced, or by reference", () => {
    assert.equal(plan([event("bscja")], [job({ calendarEventId: "bscja", appointmentStart: new Date("2026-12-28T11:00:00Z") })])[0]!.decision, "recorded");
    assert.equal(plan([event("bscja")], [job({ calendarPreviousEventId: "bscja" })])[0]!.decision, "recorded");
    assert.equal(plan([event("bscja")], [job({ reference: bookingReference("bscja") })])[0]!.decision, "recorded");
  });
  test("the same service, price and day is not a match", () => {
    const [row] = plan([event("bscja")], [job({ appointmentStart: new Date("2026-12-28T11:00:00Z"), postcode: "WV9 9ZZ" })]);
    assert.equal(row!.decision, "needs_review");
    assert.equal(row!.jobId, null);
  });
  test("the same place and time is a question, never an automatic link", () => {
    const [row] = plan([event("bscja")], [job({ appointmentStart: new Date("2026-12-28T11:00:00Z"), postcode: "wv11aa" })]);
    assert.equal(row!.decision, "possible_duplicate");
  });
  test("a recorded job that disagrees says how", () => {
    const [row] = plan([event("bscja")], [job({ calendarEventId: "bscja", pricePence: 9000, appointmentStart: new Date("2026-12-29T11:00:00Z") })]);
    assert.equal(row!.decision, "recorded_differs");
    assert.equal(row!.reasons.length, 2);
  });
});

describe("what is never proposed", () => {
  test("a cancelled entry", () => assert.equal(plan([event("bscja", { status: "cancelled" })])[0]!.decision, "cancelled"));
  test("an entry with something missing", () => assert.equal(plan([event("bscja", { description: "Booking source: website" })])[0]!.decision, "incomplete"));
  test("the same entry twice", () => assert.equal(plan([event("bscja"), event("bscja")]).length, 1));
});

test("reasons never carry the customer's details", () => {
  const rows = plan([event("bscja"), event("bscjb", { description: "Customer: Sample Customer\nBooking source: website" })], [job({ calendarEventId: "bscja", pricePence: 1 })]);
  assert.doesNotMatch(JSON.stringify(rows.map((r) => r.reasons)), /Sample|example\.invalid|7700/);
});
