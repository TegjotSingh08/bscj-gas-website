"use server";

import { revalidatePath } from "next/cache";

import { requireAgent } from "@/lib/auth/session";
import { answerAsAgency } from "@/lib/jobs/remedial-actions";

export type AnswerState = { message?: string; error?: string };

/**
 * The agency's answer. Whose job it is comes from the session, never the form.
 * The figure that was on screen is sent back only so a changed one is noticed.
 */
export async function answerFurtherWorkAction(_previous: AnswerState, form: FormData): Promise<AnswerState> {
  const session = await requireAgent();
  const result = await answerAsAgency({
    session,
    remedialId: String(form.get("remedialId") ?? ""),
    decision: form.get("decision"),
    shownPence: form.get("shownPence"),
    reason: form.get("reason"),
  });

  // Refused or not, show the item as it now is: a refusal often means the figure has changed.
  const jobId = String(form.get("jobId") ?? "");
  if (/^[0-9a-f-]{36}$/i.test(jobId)) revalidatePath(`/portal/jobs/${jobId}`);
  revalidatePath("/portal");
  return result.ok ? { message: result.message } : { error: result.error };
}
