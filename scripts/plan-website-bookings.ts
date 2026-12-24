/**
 * What the calendar holds that the database does not. A dry run, and only that.
 *
 *     npm run bookings:plan
 *
 * Reads the website's calendar entries and the recorded jobs, and prints one
 * masked line each. No name, address, phone number, email or full reference is
 * printed, so the output can be pasted into a message. There is no option that
 * writes: importing a booking needs a person's answers for each one and a
 * separate, approved change.
 */

import { loadEnvironment, scrub } from "./load-env.mjs";

const mask = (reference: string) => `${reference.slice(0, 5)}••••${reference.slice(-2)}`;

try {
  const { mode } = await loadEnvironment();
  const { readWebsiteBookings } = await import("../src/lib/ops/website-bookings");
  const { UNKNOWN_FROM_CALENDAR } = await import("../src/lib/ops/website-booking-plan");
  const result = await readWebsiteBookings();
  console.log(`Dry run (${mode}). Nothing is written.`);
  if (result.status !== "ok") {
    console.log(`Could not compare: ${result.status.replace(/_/g, " ")}.`);
    process.exit(1);
  }
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "no date");
  console.log(`Website bookings between ${day(result.from)} and ${day(result.to)}: ${result.rows.length}`);
  for (const { booking, decision, reasons } of result.rows) {
    const price = booking.pricePence === null ? "price unread" : `£${booking.pricePence / 100}`;
    console.log(`  ${mask(booking.reference)}  ${day(booking.start)}  ${booking.productId ?? "service unread"}  ${price}  ${decision}${reasons.length ? `  (${reasons.join(" ")})` : ""}`);
  }
  const waiting = result.rows.filter((r) => ["needs_review", "incomplete", "possible_duplicate"].includes(r.decision)).length;
  if (waiting) {
    console.log(`\n${waiting} would need a person to answer, one by one:`);
    for (const question of UNKNOWN_FROM_CALENDAR) console.log(`  - ${question}`);
  }
} catch (error) {
  console.error(scrub(error instanceof Error ? error.message : error));
  process.exit(1);
}
