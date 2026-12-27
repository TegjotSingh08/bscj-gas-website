import { NextResponse } from "next/server";

import { requireAdminOrThrow } from "@/lib/auth/session";
import { NotPermittedError } from "@/lib/auth/roles";
import { checkSameOrigin } from "@/lib/scheduling/origin";
import { officeSchedule } from "@/lib/scheduling/office";
import {
  clientKey,
  pruneRateLimits,
  rateLimit,
  rateLimits,
} from "@/lib/booking/rate-limit";

export const dynamic = "force-dynamic";

/**
 * Booking or moving an appointment on a tenant's behalf.
 *
 * The same confirmation the tenant's own route runs (`confirmTenantAppointment`
 * through `officeSchedule`), reached by an administrator rather than by a
 * signed scheduling cookie. The job is named in the path because an
 * administrator may act on any job — but it is the **server** that reads the
 * job, decides whether it may be booked or moved, and derives price, length
 * and status. The body carries a slot, a hold token and the late-booking
 * acknowledgement, and nothing else.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!checkSameOrigin(request).ok) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }

  let session;
  try {
    session = await requireAdminOrThrow();
  } catch {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }

  pruneRateLimits();
  const limited = await rateLimit(
    `office-schedule:${clientKey(request)}`,
    rateLimits.booking.limit,
    rateLimits.booking.windowSeconds,
  );
  if (!limited.ok) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(limited.retryAfterSeconds) } },
    );
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "bad_json" }, { status: 400 });
  }
  const body = (payload ?? {}) as {
    slotStart?: unknown;
    holdToken?: unknown;
    acknowledgedLateBooking?: unknown;
  };
  const slotStart = typeof body.slotStart === "string" ? body.slotStart : "";
  const holdToken = typeof body.holdToken === "string" ? body.holdToken : "";
  if (!slotStart) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  const { id } = await context.params;

  let result: Awaited<ReturnType<typeof officeSchedule>>;
  try {
    result = await officeSchedule({
      session,
      jobId: id,
      slotStart,
      holdToken,
      acknowledgedLateBooking: body.acknowledgedLateBooking === true,
    });
  } catch (error) {
    if (error instanceof NotPermittedError) {
      return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
    }
    return NextResponse.json(
      { ok: false, error: "unavailable", message: MESSAGES.unavailable },
      { status: 503 },
    );
  }

  if (result.status === "confirmed" || result.status === "already") {
    return NextResponse.json({
      ok: true,
      start: result.start.toISOString(),
      end: result.end.toISOString(),
    });
  }

  if (result.status === "refused") {
    return NextResponse.json(
      { ok: false, error: "refused", message: result.reason },
      { status: 409 },
    );
  }

  if (result.status === "deadline_exceeded") {
    return NextResponse.json(
      {
        ok: false,
        error: result.status,
        message: result.overdue ? MESSAGES.deadline_overdue : MESSAGES.deadline_exceeded,
        deadline: result.deadline,
        overdue: result.overdue,
      },
      { status: 409 },
    );
  }

  return NextResponse.json(
    { ok: false, error: result.status, message: MESSAGES[result.status] ?? MESSAGES.unavailable },
    { status: result.status === "not_found" ? 404 : result.status === "unavailable" ? 503 : 409 },
  );
}

const MESSAGES: Record<string, string> = {
  hold_expired: "The reservation expired. Choose a time again.",
  slot_taken: "That time has just been taken. Choose another.",
  day_full: "That day is now full. Choose another date.",
  day_busy: "Somebody else is booking that day. Try again in a moment.",
  not_schedulable: "This job's appointment cannot be changed from here in its current state. Reload the page.",
  not_found: "That job could not be found.",
  conflict: "This job changed while you were looking at it. Reload the page and look again.",
  deadline_exceeded:
    "That time is after the date this work needs to be completed by. Confirm you understand before it is booked.",
  deadline_overdue:
    "The date this work needed to be completed by has already passed. Any time will be after it. Confirm you understand before it is booked.",
  unavailable: "The appointment could not be confirmed. Try again.",
};
