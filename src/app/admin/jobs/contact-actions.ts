"use server";

import { revalidatePath } from "next/cache";

import { requireAdmin } from "@/lib/auth/session";
import { logTenantContact } from "@/lib/jobs/arrange-queries";

export type LogContactState = { message?: string; error?: string };

/** A public endpoint like any server action, so the session comes first and the service checks the job again. */
export async function logContactAction(_previous: LogContactState, form: FormData): Promise<LogContactState> {
  const session = await requireAdmin();
  const jobId = String(form.get("jobId") ?? "");
  const result = await logTenantContact({ session, jobId, outcome: form.get("outcome") });
  if (!result.ok) return { error: result.error };
  revalidatePath("/admin/arrange");
  revalidatePath(`/admin/jobs/${jobId}`);
  return { message: result.repeated ? "Already recorded a moment ago." : "Recorded in the job’s history." };
}
