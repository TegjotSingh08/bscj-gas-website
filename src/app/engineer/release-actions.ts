"use server";

import { revalidatePath } from "next/cache";

import { requireEngineer } from "@/lib/auth/session";
import { bookingConfig } from "@/lib/booking/config";
import { isoDateInZone } from "@/lib/booking/time";
import { releaseFromPhone } from "@/lib/documents/release-and-send";

export type PhoneReleaseState = { message?: string; error?: string; errors?: Record<string, string> };

/**
 * A lead engineer issuing a certificate. The guard says "is this an engineer"; whether
 * they are a lead is read again from the setting inside, on every press.
 */
export async function releaseFromPhoneAction(_previous: PhoneReleaseState, form: FormData): Promise<PhoneReleaseState> {
  const session = await requireEngineer();
  const jobId = String(form.get("jobId") ?? "");
  const documentId = String(form.get("documentId") ?? "");
  if (!jobId || !documentId) return { error: "Nothing was named to release." };

  const result = await releaseFromPhone({
    session,
    jobId,
    documentId,
    details: {
      certificateNumber: form.get("certificateNumber"),
      inspectionDate: form.get("inspectionDate"),
      nextDueDate: form.get("nextDueDate"),
      correctionReason: form.get("correctionReason"),
      landlordDetailsConfirmed: form.get("landlordDetailsConfirmed") === "yes",
    },
    today: isoDateInZone(new Date(), bookingConfig.timeZone),
  });
  if (!result.ok) return { error: result.error, errors: result.errors };

  for (const path of [`/engineer/jobs/${jobId}`, "/engineer/certificates", "/engineer", `/admin/jobs/${jobId}`, `/portal/jobs/${jobId}`]) revalidatePath(path);
  return { message: result.message };
}
