"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAdmin } from "@/lib/auth/session";
import { addWebsiteBooking, type AddResult } from "@/lib/ops/website-booking-add";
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
