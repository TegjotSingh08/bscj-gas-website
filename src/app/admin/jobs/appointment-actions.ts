"use server";

import { revalidatePath } from "next/cache";

import { requireAdmin } from "@/lib/auth/session";
import { cancelAppointment, cancelJob } from "@/lib/scheduling/office";
import type { NoticeOutcome, OfficeCancelResult } from "@/lib/scheduling/office";

/**
 * The office's two cancellations. A server action is a public endpoint with a
 * generated name, so each starts with a verified administrator session and
 * hands everything else to the service, which re-reads the job and applies
 * the same rules the screen previewed.
 */

export type CancelState = { message?: string; error?: string };

/** What was, or was not, said to the person expecting the visit. Never vague: the office acts on it. */
function describeNotice(notice: NoticeOutcome): string {
  const ring = notice.phone ? ` Ring them on ${notice.phone}.` : "";
  if (notice.status === "queued") {
    return `An email telling the ${notice.audience} is queued. Check Messages below to see that it was accepted${
      notice.phone ? `, and ring ${notice.phone} if the visit was soon` : ""
    }.`;
  }
  if (notice.status === "not_asked") return `Nothing has been sent to the ${notice.audience}.${ring}`;
  return `${notice.asked ? "The cancellation email was not sent" : "Nobody has been emailed"}. ${notice.reason}${ring}`;
}

function describe(result: OfficeCancelResult, whole: boolean): CancelState {
  if (result.status === "not_found") return { error: "That job could not be found." };
  if (result.status === "conflict") {
    return { error: "This job changed while you were looking at it. Reload the page and look again. Nothing was cancelled." };
  }
  if (result.status === "refused") return { error: result.reason };

  const parts: string[] = [whole ? "The job is cancelled." : "The appointment is cancelled and the job is waiting for a new time."];
  if (result.engineerRemoved) parts.push("The engineer has been taken off the job.");
  if (result.calendar === "queued") {
    parts.push("The calendar entry could not be removed just now. It is queued and will be retried automatically; check the Record section if it persists.");
  } else if (result.calendar === "cleaned") {
    parts.push("The calendar entry was removed.");
  }
  if (result.invitationQueued) parts.push("A fresh booking link is queued for the tenant.");
  if (result.notice) parts.push(describeNotice(result.notice));
  return { message: parts.join(" ") };
}

/** The appointment the page was showing. Only ever compared, never used. */
function shown(form: FormData): string | undefined {
  const value = form.get("expectedStart");
  return typeof value === "string" ? value : undefined;
}

export async function cancelAppointmentAction(
  _previous: CancelState,
  form: FormData,
): Promise<CancelState> {
  const session = await requireAdmin();
  const jobId = String(form.get("jobId") ?? "");
  if (!jobId) return { error: "No job was named." };
  try {
    const result = await cancelAppointment({
      session,
      jobId,
      reason: form.get("reason"),
      sendFreshLink: form.get("sendFreshLink") === "on",
      tellThem: form.get("tellThem") === "on",
      expectedStart: shown(form),
    });
    revalidatePath(`/admin/jobs/${jobId}`);
    return describe(result, false);
  } catch {
    return { error: "The appointment could not be cancelled. Reload and check the job before trying again." };
  }
}

export async function cancelJobAction(
  _previous: CancelState,
  form: FormData,
): Promise<CancelState> {
  const session = await requireAdmin();
  const jobId = String(form.get("jobId") ?? "");
  if (!jobId) return { error: "No job was named." };
  // Typed confirmation: an irreversible act should not be one stray click.
  if (String(form.get("confirm") ?? "").trim().toUpperCase() !== "CANCEL") {
    return { error: "Type CANCEL to confirm. Nothing was changed." };
  }
  try {
    const result = await cancelJob({
      session,
      jobId,
      reason: form.get("reason"),
      tellThem: form.get("tellThem") === "on",
      expectedStart: shown(form),
    });
    revalidatePath(`/admin/jobs/${jobId}`);
    revalidatePath("/admin/jobs");
    return describe(result, true);
  } catch {
    return { error: "The job could not be cancelled. Reload and check the job before trying again." };
  }
}
