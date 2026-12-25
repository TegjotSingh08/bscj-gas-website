import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { planWebsiteBookings, readWebsiteBooking, type JobIdentity } from "./website-booking-plan";
import { prepareWebsiteBooking, splitAddress } from "./website-booking-prepare";

const NOW = new Date("2026-12-25T09:00:00Z");
/** The live website's own format. Fictional customer. */
const prepare = (over: Record<string, string | null> = {}, start = "2026-12-28T11:00:00Z", jobs: JobIdentity[] = [], minutes = 45) => {
  const v: Record<string, string | null> = { Service: "Gas Safety Certificate (CP12)", Customer: "Sample Customer", Phone: "+447700900999", Email: "sample@example.invalid", "Customer type": "Homeowner", Property: "1 Sample Street, Wolverhampton, WV1 1AA", Tenant: "not applicable", "Access notes": "none given", Appliances: "1", Price: "£45 total (£45 base)", "Booking source": "website", ...over };
  const description = Object.entries(v).filter(([, x]) => x !== null).map(([k, x]) => `${k}: ${x}`).join("\n");
  const from = new Date(start);
  const booking = readWebsiteBooking({ id: "bscjsample", status: "confirmed", description, start: from, end: new Date(from.getTime() + minutes * 60_000), createdAt: null });
  return prepareWebsiteBooking(planWebsiteBookings([booking], jobs)[0]!, NOW);
};

describe("preparing one website booking", () => {
  test("the draft is what the booking path would have written, and nothing it could not know", () => {
    const { draft, blocked } = prepare();
    assert.deepEqual(blocked, []);
    assert.deepEqual([draft!.houseOrName, draft!.street, draft!.town, draft!.postcode], ["1", "Sample Street", "Wolverhampton", "WV1 1AA"]);
    assert.deepEqual([draft!.productId, draft!.priceTotal, draft!.applianceCount, draft!.durationMinutes, draft!.tenantName], ["cp12", 45, 1, 45, null]);
    for (const guess of ["certificate", "invoice", "paid", "completedAt", "engineer", "status"]) assert.ok(!Object.keys(draft!).some((k) => k.toLowerCase().includes(guess.toLowerCase())), guess);
  });

  test("a date that has passed is not taken as a visit that happened", () => {
    assert.ok(prepare({}, "2026-10-14T09:00:00Z").confirm.some((c) => c.startsWith("Whether the visit happened")));
    assert.ok(prepare().confirm.some((c) => c.startsWith("Whether the appointment still stands")));
  });

  test("extra appliances and the tenant come across", () => {
    const { draft } = prepare({ Appliances: "4", Price: "£60 total (£45 base + £15 for 1 extra)", "Customer type": "Landlord", Tenant: "not given — 07700 900123" });
    assert.deepEqual([draft!.priceTotal, draft!.extraAppliances, draft!.tenantName, draft!.tenantPhone, draft!.customerType], [60, 1, null, "07700 900123", "landlord"]);
  });

  test("a price the list does not give, a missing field or an existing job stops it", () => {
    const job: JobIdentity = { id: "j", reference: "BSCJ-OTHER1", calendarEventId: "bscjsample", calendarPreviousEventId: null, appointmentStart: null, pricePence: 4500, productId: "cp12", postcode: null };
    for (const result of [prepare({ Price: "£50 total (£50 base)" }), prepare({ Phone: null }), prepare({}, "2026-12-28T11:00:00Z", [job]), prepare({}, "2026-12-28T11:00:00Z", [{ ...job, calendarEventId: null, postcode: "WV1 1AA", appointmentStart: new Date("2026-12-28T11:00:00Z") }])]) {
      assert.equal(result.draft, null);
      assert.ok(result.blocked.length > 0);
    }
  });

  test("a named house is put to a person rather than split by guesswork", () => {
    assert.equal(splitAddress("Rose Cottage Mill Lane, Wolverhampton, WV1 1AA", "WV1 1AA").certain, false);
    assert.equal(splitAddress("Flat 2 10 High Street, WV1 1AA", "WV1 1AA").certain, false);
    assert.ok(prepare({ Property: "Rose Cottage Mill Lane, Wolverhampton, WV1 1AA" }).confirm.some((c) => c.startsWith("Which part of the address")));
  });

  test("nothing said to a person carries the customer's details", () => {
    for (const p of [prepare(), prepare({ Phone: null })]) assert.doesNotMatch(JSON.stringify([p.confirm, p.blocked]), /Sample|7700|example\.invalid|WV1/);
  });
});
