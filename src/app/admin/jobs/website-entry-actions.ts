"use server";

import { revalidatePath } from "next/cache";

import { requireAdmin } from "@/lib/auth/session";
import { applyWebsiteEntry, checkWebsiteEntry, type ApplyResult, type CheckResult } from "@/lib/ops/website-booking-check";

export type WebsiteEntryState = { result?: CheckResult | ApplyResult };

/**
 * One form, two steps: check, then apply what was shown. Both start with a
 * verified administrator, and the service decides everything from the row and
 * the calendar. What the form carries is only ever compared.
 */
export async function websiteEntryAction(_previous: WebsiteEntryState, form: FormData): Promise<WebsiteEntryState> {
  const session = await requireAdmin();
  const text = (name: string) => String(form.get(name) ?? "");
  const jobId = text("jobId");
  try {
    if (text("step") !== "apply") return { result: await checkWebsiteEntry({ session, jobId }) };
    const result = await applyWebsiteEntry({ session, jobId, act: text("act"), version: text("version"), seen: text("seen") });
    revalidatePath(`/admin/jobs/${jobId}`);
    if (result.status === "applied") {
      revalidatePath("/admin/jobs");
      revalidatePath("/admin/website-bookings", "layout");
    }
    return { result };
  } catch {
    return { result: { status: "could_not_check", reason: "The website calendar entry could not be compared with this job just now. That does not mean nothing has changed. Reload the page and check the job before trying again." } };
  }
}
