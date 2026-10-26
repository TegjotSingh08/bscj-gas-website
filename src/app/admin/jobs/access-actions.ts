"use server";

import { revalidatePath } from "next/cache";

import { accessInputFromForm, londonLocalToIso } from "@/lib/access/form";
import { confirmCollection, recordKeys, updateJobAccess } from "@/lib/access/service";
import { requireAdmin } from "@/lib/auth/session";

/**
 * The office's access controls. Each starts with a verified administrator and
 * hands everything to the service, which re-reads the job and applies the same
 * rules for every caller. Nothing here logs a form value: a key-safe code is in
 * the form, and so it is never echoed back, logged or put in a message.
 */

export type AccessState = { message?: string; error?: string; errors?: Record<string, string>; needsConfirmation?: string };

export async function updateJobAccessAction(_previous: AccessState, form: FormData): Promise<AccessState> {
  const session = await requireAdmin();
  const jobId = String(form.get("jobId") ?? "");
  if (!jobId) return { error: "No job was named." };

  const access = accessInputFromForm(form);
  if (!access) return { error: "Choose how we get in." };

  const result = await updateJobAccess({
    session,
    jobId,
    access,
    confirmSkipTenant: form.get("confirmSkipTenant") === "yes",
  });
  if (result.status === "invalid") return { errors: result.errors };
  if (result.status === "needs_confirmation") return { needsConfirmation: result.reason };
  if (result.status === "refused") return { error: result.reason };
  if (result.status === "not_found") return { error: "That job could not be found." };
  if (result.status !== "ok") return { error: "That could not be saved. Please try again." };

  revalidatePath(`/admin/jobs/${jobId}`);
  return {
    message: result.skippedTenant
      ? "Access saved. The tenant's invitation has been withdrawn and the job now waits for you to fix an appointment."
      : "Access saved. Any appointment is unchanged.",
  };
}

export async function confirmCollectionAction(_previous: AccessState, form: FormData): Promise<AccessState> {
  const session = await requireAdmin();
  const jobId = String(form.get("jobId") ?? "");
  if (!jobId) return { error: "No job was named." };

  const from = londonLocalToIso(String(form.get("collectionFrom") ?? "") || undefined);
  const to = londonLocalToIso(String(form.get("collectionTo") ?? "") || undefined);
  if (from === "invalid" || to === "invalid") return { error: "Enter the window as a date and time." };

  const result = await confirmCollection({
    session,
    jobId,
    windowStart: from ? new Date(from) : null,
    windowEnd: to ? new Date(to) : null,
    note: form.get("collectionNote"),
  });
  if (result.status === "invalid") return { error: result.error };
  if (result.status === "refused") return { error: result.reason };
  if (result.status !== "ok") return { error: "That could not be saved. Please try again." };

  revalidatePath(`/admin/jobs/${jobId}`);
  return { message: "Collection confirmed. The agency can see it is confirmed." };
}

export async function recordKeysAction(_previous: AccessState, form: FormData): Promise<AccessState> {
  const session = await requireAdmin();
  const jobId = String(form.get("jobId") ?? "");
  const event = String(form.get("event") ?? "");
  if (!jobId || (event !== "collected" && event !== "returned")) return { error: "Nothing to record." };

  const result = await recordKeys({ session, jobId, event });
  if (result.status === "refused") return { error: result.reason };
  if (result.status !== "ok") return { error: "That could not be recorded. Please reload and try again." };

  revalidatePath(`/admin/jobs/${jobId}`);
  return { message: event === "collected" ? "Keys recorded as collected." : "Keys recorded as returned." };
}
