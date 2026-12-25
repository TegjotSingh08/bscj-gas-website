"use server";

import { revalidatePath } from "next/cache";

import { requireEngineer } from "@/lib/auth/session";
import { recordRemedial } from "@/lib/jobs/remedial-actions";
import type { WorkState } from "./actions";

/** What was found. The form sends words and a choice, never a price, a status or who it is from. */
export async function recordRemedialAction(_previous: WorkState, form: FormData): Promise<WorkState> {
  const session = await requireEngineer();
  const jobId = String(form.get("jobId") ?? "");
  if (!jobId) return { error: "No job was named." };

  const result = await recordRemedial({
    session,
    jobId,
    itemId: form.get("itemId"),
    description: form.get("description"),
    notes: form.get("notes"),
    outcome: form.get("outcome"),
  });
  if (!result.ok) return { error: result.error };

  revalidatePath(`/engineer/jobs/${jobId}`);
  revalidatePath("/engineer");
  revalidatePath(`/admin/jobs/${jobId}`);
  return { message: result.message };
}
