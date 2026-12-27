"use server";

import { revalidatePath } from "next/cache";

import { requireAdmin } from "@/lib/auth/session";
import { logTenantContact } from "@/lib/jobs/arrange-queries";
import { prepareTenantMessage } from "@/lib/jobs/tenant-message";
import { acceptTenantRequest, correctRequestTenant } from "@/lib/jobs/tenant-request";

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

export type RequestActionState = { message?: string; error?: string };
export type PrepareState = { text?: string; phone?: string | null; error?: string };

function refresh(jobId: string) {
  revalidatePath("/admin/arrange");
  revalidatePath(`/admin/jobs/${jobId}`);
}

/** Accepts a private landlord's request, which is what lets their tenant be contacted. */
export async function acceptRequestAction(_previous: RequestActionState, form: FormData): Promise<RequestActionState> {
  const session = await requireAdmin();
  const jobId = String(form.get("jobId") ?? "");
  const result = await acceptTenantRequest({ session, jobId });
  if (result.status === "refused") return { error: result.reason };
  refresh(jobId);
  return { message: result.emailed ? "Accepted. The tenant’s link and the landlord’s email are queued." : "Accepted. The landlord’s email is queued. Now contact the tenant." };
}

/** Writes a message for the office to send. It sends nothing, so the page is not refreshed and the text stays put. */
export async function prepareMessageAction(_previous: PrepareState, form: FormData): Promise<PrepareState> {
  const session = await requireAdmin();
  const result = await prepareTenantMessage({ session, jobId: String(form.get("jobId") ?? "") });
  return result.ok ? { text: result.text, phone: result.phone } : { error: result.error };
}

export async function correctTenantAction(_previous: RequestActionState, form: FormData): Promise<RequestActionState> {
  const session = await requireAdmin();
  const jobId = String(form.get("jobId") ?? "");
  const result = await correctRequestTenant({ session, jobId, name: form.get("name"), email: form.get("email"), phone: form.get("phone"), seenAt: String(form.get("seenAt") ?? "") });
  if (!result.ok) return { error: result.error };
  refresh(jobId);
  return { message: result.changed ? "Saved." : "Nothing was different." };
}
