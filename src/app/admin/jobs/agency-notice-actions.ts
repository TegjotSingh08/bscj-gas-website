"use server";

import { revalidatePath } from "next/cache";

import { sendAgencyNotice } from "@/lib/agency-notices/service";
import { requireAdmin } from "@/lib/auth/session";

export type AgencyNoticeState = { message?: string; error?: string };

/** One reviewed email to the job's agency. The service reads the job again and decides everything itself. */
export async function sendAgencyNoticeAction(_previous: AgencyNoticeState, form: FormData): Promise<AgencyNoticeState> {
  const session = await requireAdmin();
  const jobId = String(form.get("jobId") ?? "");
  const result = await sendAgencyNotice({ session, jobId, reason: form.get("reason"), version: form.get("version") });
  if (!result.ok) return { error: result.error };
  revalidatePath(`/admin/jobs/${jobId}`);
  return { message: result.message };
}
