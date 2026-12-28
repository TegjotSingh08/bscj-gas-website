import "server-only";

import type { ProductId } from "@/lib/booking/products";
import { readWebsiteBookings, type ReadEvents } from "./website-bookings";

/**
 * Bookings taken on the public website that are not jobs here yet, for a lead engineer.
 *
 * What the visit needs and no more: no price, no email address and none of the raw
 * calendar entry. **Reading only.** They stay the website calendar's word until the
 * office adds them, so there is nothing to start, finish or certificate from here.
 */
export type WebsiteVisit = {
  reference: string;
  start: Date;
  end: Date | null;
  productId: ProductId | null;
  serviceText: string | null;
  customerName: string | null;
  phone: string | null;
  address: string | null;
  postcode: string | null;
  tenant: string | null;
  accessNotes: string | null;
};

export type WebsiteVisits = { status: "ok"; visits: WebsiteVisit[] } | { status: "hidden" } | { status: "unavailable" };

export async function websiteVisitsFor(lead: boolean, now: Date = new Date(), readEvents?: ReadEvents): Promise<WebsiteVisits> {
  if (!lead) return { status: "hidden" };
  let found;
  try {
    found = await readWebsiteBookings(now, readEvents);
  } catch {
    return { status: "unavailable" };
  }
  if (found.status === "calendar_not_connected") return { status: "hidden" };
  if (found.status !== "ok") return { status: "unavailable" };
  return {
    status: "ok",
    visits: found.rows
      .filter((row) => ["needs_review", "incomplete", "possible_duplicate"].includes(row.decision))
      .flatMap(({ booking: b }) =>
        b.start
          ? [{ reference: b.reference, start: b.start, end: b.end, productId: b.productId, serviceText: b.serviceText, customerName: b.customerName, phone: b.phone, address: b.address, postcode: b.postcode, tenant: b.tenant, accessNotes: b.accessNotes }]
          : [],
      )
      .sort((a, b) => a.start.getTime() - b.start.getTime()),
  };
}
