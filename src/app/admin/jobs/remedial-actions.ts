"use server";

import { revalidatePath } from "next/cache";

import { bookingConfig } from "@/lib/booking/config";
import { isoDateInZone } from "@/lib/booking/time";
import { recordPayerAgreement } from "@/lib/invoices/further-work";
import { requireAdmin } from "@/lib/auth/session";
import {
  askAgain,
  askAgency,
  markRemedialDone,
  recordCustomerAnswer,
  setRemedialEstimate,
  withdrawRemedial,
  type RemedialResult,
} from "@/lib/jobs/remedial-actions";

export type RemedialFormState = { message?: string; error?: string };

/**
 * One endpoint for the office's steps on an item. Each is a public endpoint like
 * any server action, so the session comes first, and every rule about which step
 * the item is ready for is decided again in the service, from the row.
 */
export async function officeRemedialAction(_previous: RemedialFormState, form: FormData): Promise<RemedialFormState> {
  const session = await requireAdmin();
  const remedialId = String(form.get("remedialId") ?? "");

  let result: RemedialResult;
  switch (form.get("step")) {
    case "estimate":
      result = await setRemedialEstimate({ session, remedialId, pounds: form.get("pounds") });
      break;
    case "ask":
      result = await askAgency({ session, remedialId, shownPence: form.get("shownPence") });
      break;
    case "ask_again":
      result = await askAgain({ session, remedialId, pounds: form.get("pounds") });
      break;
    case "customer_answer":
      result = await recordCustomerAnswer({
        session,
        remedialId,
        decision: form.get("decision"),
        shownPence: form.get("shownPence"),
        reason: form.get("reason"),
        answeredBy: form.get("answeredBy"),
        answeredOn: form.get("answeredOn"),
      });
      break;
    case "done":
      result = await markRemedialDone({ session, remedialId });
      break;
    case "payer_agreed":
      result = await recordPayerAgreement({
        session,
        remedialId,
        payerId: form.get("payerId"),
        shownPence: form.get("shownPence"),
        basis: form.get("basis"),
        givenBy: form.get("givenBy"),
        givenOn: form.get("givenOn"),
        evidence: form.get("evidence"),
        today: isoDateInZone(new Date(), bookingConfig.timeZone),
      });
      break;
    case "withdraw":
      result = await withdrawRemedial({ session, remedialId });
      break;
    default:
      return { error: "Choose what to do." };
  }

  // Refused or not, the page may be out of date: show the item as it now is.
  const jobId = String(form.get("jobId") ?? "");
  if (/^[0-9a-f-]{36}$/i.test(jobId)) revalidatePath(`/admin/jobs/${jobId}`);
  return result.ok ? { message: result.message } : { error: result.error };
}
