"use server";

import { revalidatePath } from "next/cache";

import { accessInputFromForm } from "@/lib/access/form";
import { updateJobAccessForAgency } from "@/lib/access/service";
import { requireAgent } from "@/lib/auth/session";

/**
 * The agency correcting its own access details. Starts with a verified agency
 * session; the organisation is the session's, never the form's, and the service
 * matches the job to it, so another agency's job is simply "not found". Nothing
 * from the form is logged or returned: a key-safe code is in it.
 */
export type ChangeAccessState = { message?: string; error?: string; errors?: Record<string, string>; needsConfirmation?: string };

export async function changeAccessAction(_previous: ChangeAccessState, form: FormData): Promise<ChangeAccessState> {
  const { user, organisationId } = await requireAgent();
  const jobId = String(form.get("jobId") ?? "");
  if (!jobId) return { error: "No job was named." };

  const access = accessInputFromForm(form);
  if (!access) return { error: "Choose how we get in." };

  const result = await updateJobAccessForAgency({
    organisationId,
    actorUserId: user.id,
    actorEmail: user.email,
    jobId,
    access,
    confirmSkipTenant: form.get("confirmSkipTenant") === "yes",
  });
  if (result.status === "invalid") return { errors: result.errors };
  if (result.status === "needs_confirmation") return { needsConfirmation: result.reason };
  if (result.status === "refused") return { error: result.reason };
  if (result.status === "not_found") return { error: "That job could not be found." };
  if (result.status !== "ok") return { error: "That could not be saved. Please try again." };

  revalidatePath(`/portal/jobs/${jobId}`);
  return {
    message: "Access details saved. If you changed where or when the keys are collected, BSCJ will confirm it again; any appointment is unchanged.",
  };
}
