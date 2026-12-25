"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAdmin } from "@/lib/auth/session";
import { addWebsiteBooking, type AddResult } from "@/lib/ops/website-booking-add";
import { markWebsiteBookingAsTest, restoreWebsiteBooking } from "@/lib/ops/website-booking-marks";
import { readAnswers, type RawAnswers } from "@/lib/ops/website-booking-answers";

export type AddState = {
  result?: Exclude<AddResult, { status: "added" }>;
  /** What was checked, carried to the confirmation step and checked again there. */
  answers?: RawAnswers;
};

/**
 * Two presses: the first only checks and shows what would be saved, the second
 * saves it. Both run every check, so the second is safe on its own. A public
 * endpoint like any server action, so the session comes first.
 */
export async function addWebsiteBookingAction(_previous: AddState, form: FormData): Promise<AddState> {
  const session = await requireAdmin();
  const answers = readAnswers(form);
  const result = await addWebsiteBooking({
    session,
    reference: String(form.get("reference") ?? ""),
    version: String(form.get("version") ?? ""),
    answers,
    confirmed: form.get("step") === "add",
  });
  if (result.status !== "added") return { result, answers };

  revalidatePath("/admin");
  revalidatePath("/admin/jobs");
  revalidatePath("/admin/website-bookings");
  redirect(`/admin/jobs/${result.jobId}`);
}

export type MarkState = { error?: string; /** Kept when refused, so nobody types it twice. */ reason?: string };

function refreshLists() {
  revalidatePath("/admin");
  revalidatePath("/admin/website-bookings", "layout");
}

export async function markTestAction(_previous: MarkState, form: FormData): Promise<MarkState> {
  const session = await requireAdmin();
  const reason = String(form.get("reason") ?? "");
  try {
    const result = await markWebsiteBookingAsTest({ session, eventId: String(form.get("eventId") ?? ""), reason });
    if (result.status === "refused") return { error: result.reason, reason };
  } catch {
    return { error: "This could not be saved. Load the page again and check before trying again.", reason };
  }
  refreshLists();
  return {};
}

export async function restoreTestAction(_previous: MarkState, form: FormData): Promise<MarkState> {
  const session = await requireAdmin();
  try {
    const result = await restoreWebsiteBooking({ session, eventId: String(form.get("eventId") ?? "") });
    if (result.status === "refused") return { error: result.reason };
  } catch {
    return { error: "This could not be saved. Load the page again and check before trying again." };
  }
  refreshLists();
  return {};
}
