import "server-only";

import { eq } from "drizzle-orm";

import { releaseHold } from "@/lib/booking/holds";
import { isProductId } from "@/lib/booking/products";
import { getDb } from "@/lib/db/client";
import { jobs } from "@/lib/db/schema";
import { reconcileJobCalendar } from "./confirm";

/**
 * Writes a new appointment to the calendar, then gives back the reserved time.
 *
 * In that order. The public website has no database, so between the appointment
 * being saved here and the calendar showing it, the reservation is the only
 * thing it can see. Giving it back first left a gap in which a website customer
 * could take the same time. If the calendar could not be written, the
 * reservation is left to run out on its own while the write is tried again.
 */
export async function settleAppointment(input: { jobId: string; slotStart: string; holdToken: string }): Promise<void> {
  const { sync } = await reconcileJobCalendar(input.jobId);
  if (sync !== "synced") return;
  try {
    const [job] = (await getDb()?.select({ productId: jobs.productId }).from(jobs).where(eq(jobs.id, input.jobId)).limit(1)) ?? [];
    if (job && isProductId(job.productId)) await releaseHold(input.slotStart, input.holdToken, job.productId);
  } catch {
    // It runs out by itself.
  }
}
