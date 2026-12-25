/**
 * One or more named website bookings, made ready for review. A dry run only.
 *
 *     npm run bookings:prepare -- 96 P0
 *
 * Each argument is the end of a booking reference. Prints which details are
 * there and what a person must confirm, never the details themselves. It has
 * no option that writes. Without a database it says that it could not check
 * for an existing job, rather than assuming there is none.
 */

import { loadEnvironment, scrub } from "./load-env.mjs";

const endings = process.argv.slice(2).map((a) => a.toUpperCase());

try {
  if (!endings.length || endings.some((e) => !/^[A-Z0-9]{2,6}$/.test(e))) throw new Error("Give the end of each booking reference, for example: npm run bookings:prepare -- 96 P0");
  await loadEnvironment();
  const { readWebsiteBookings } = await import("../src/lib/ops/website-bookings");
  const { fetchWebsiteBookingEvents } = await import("../src/lib/google/calendar");
  const { planWebsiteBookings, readWebsiteBooking } = await import("../src/lib/ops/website-booking-plan");
  const { prepareWebsiteBooking } = await import("../src/lib/ops/website-booking-prepare");

  const now = new Date();
  const compared = await readWebsiteBookings(now);
  if (compared.status === "calendar_not_connected" || compared.status === "calendar_unavailable") throw new Error("The booking calendar could not be read.");
  const rows = compared.status === "ok"
    ? compared.rows
    : planWebsiteBookings((await fetchWebsiteBookingEvents(new Date(now.getTime() - 365 * 86_400_000), new Date(now.getTime() + 180 * 86_400_000))).map(readWebsiteBooking), []);

  console.log("Dry run. Nothing is written, sent or changed.");
  if (compared.status !== "ok") console.log("NOT compared with recorded jobs: no database could be read here.");
  for (const ending of endings) {
    const found = rows.filter((r) => r.booking.reference.endsWith(ending));
    if (found.length !== 1) {
      console.log(`\n••••${ending}: ${found.length ? "more than one booking ends like this. Give more of the reference." : "no website booking ends like this."}`);
      continue;
    }
    const { booking } = found[0]!;
    const { draft, blocked, confirm } = prepareWebsiteBooking(found[0]!, now);
    const at = booking.start?.toLocaleString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
    console.log(`\n••••${ending}  ${booking.serviceText}  £${(booking.pricePence ?? 0) / 100}  ${at}`);
    if (!draft) {
      console.log(`  Stopped: ${blocked.join(" ")}`);
      continue;
    }
    const has = (value: unknown) => (value === null || value === "" ? "none given" : "present");
    console.log(`  Customer ${has(draft.fullName)}, phone ${has(draft.phone)}, email ${has(draft.email)}, type ${draft.customerType}`);
    console.log(`  House ${has(draft.houseOrName)}, street ${has(draft.street)}, town ${has(draft.town)}, postcode ${has(draft.postcode)}`);
    console.log(`  Tenant ${has(draft.tenantName ?? draft.tenantPhone ?? null)}, access notes ${has(draft.accessNotes ?? null)}, appliances ${draft.applianceCount ?? "not given"}, ${draft.durationMinutes} minutes`);
    console.log("  To confirm:");
    for (const question of confirm) console.log(`   - ${question}`);
  }
} catch (error) {
  console.error(scrub(error instanceof Error ? error.message : error));
  process.exit(1);
}
process.exit(0);
