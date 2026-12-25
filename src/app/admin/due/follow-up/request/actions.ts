"use server";

import { revalidatePath } from "next/cache";

import type { BatchState } from "@/app/(portal)/portal/compliance/request/actions";
import { recordAudit } from "@/lib/audit/record";
import { requireAdminOrThrow, requireCapability } from "@/lib/auth/session";
import { isProductId } from "@/lib/booking/products";
import { parseIsoDate } from "@/lib/booking/time";
import { BATCH_LIMIT, isBatchKey, parseRows } from "@/lib/jobs/batch-request";
import { batchToday, submitBatch } from "@/lib/jobs/batch-service";
import { activeAgency } from "@/lib/renewal-followup/queue";

const MAX_ASKED_BY = 80;

/**
 * Requesting work for an agency that has asked BSCJ to.
 *
 * The agency is named by the form because an administrator belongs to none, and
 * is looked up again here: it must exist and be switched on, and every property
 * is then read under it. Somebody at the agency must have asked. Their name says
 * who wanted the work; it is never read as anybody's agreement to pay.
 */
export async function requestForAgencyAction(previous: BatchState, form: FormData): Promise<BatchState> {
  const session = await requireAdminOrThrow();
  requireCapability(session, "job:create");

  const refuse = (extra: Partial<BatchState>): BatchState => ({ ...previous, message: undefined, dateError: undefined, askedError: undefined, ...extra });

  const agency = await activeAgency(form.get("organisationId"));
  if (!agency) return refuse({ message: "That agency was not found, or is switched off. Nothing was requested." });

  const batchKey = String(form.get("batchKey") ?? "");
  const productId = String(form.get("productId") ?? "");
  const requestedAsap = String(form.get("timing") ?? "asap") !== "deadline";
  const completeByDate = String(form.get("completeByDate") ?? "").trim();
  const rows = parseRows(form.getAll("row"));
  if (!isBatchKey(batchKey) || !isProductId(productId) || !rows) {
    return refuse({ message: "Something on this page was not readable. Nothing was requested. Reload the page and try again." });
  }
  if (rows.length === 0) return refuse({ message: "Choose at least one property." });
  if (rows.length > BATCH_LIMIT) return refuse({ message: `The most in one request is ${BATCH_LIMIT} properties. Nothing was requested.` });

  const today = batchToday();
  if (!requestedAsap) {
    if (!parseIsoDate(completeByDate)) return refuse({ dateError: "Enter the date it is needed by." });
    if (completeByDate < today) return refuse({ dateError: "That date has already passed." });
  }

  const askedBy = String(form.get("askedBy") ?? "").trim().replace(/\s+/g, " ");
  const askedOn = String(form.get("askedOn") ?? "").trim();
  if (askedBy.length < 2 || askedBy.length > MAX_ASKED_BY) return refuse({ askedError: "Give the name of the person at the agency who asked.", message: "Nothing was requested yet." });
  if (!parseIsoDate(askedOn) || askedOn > today) return refuse({ askedError: "Enter the day they asked. It cannot be in the future.", message: "Nothing was requested yet." });

  const seen = new Map(
    form.getAll("seen").map((value) => {
      const text = String(value);
      const at = text.indexOf("|");
      return [text.slice(0, at).toLowerCase(), text.slice(at + 1)] as const;
    }),
  );

  const result = await submitBatch(agency.id, session.user.id, {
    batchKey,
    productId,
    requestedAsap,
    completeByDate: requestedAsap ? null : completeByDate,
    rows,
    office: { askedBy, askedOn, seen },
  });
  if (result.status === "unavailable") return refuse({ message: "These properties could not be checked just now, so nothing was requested. Try again." });

  const made = result.outcomes.filter((outcome) => outcome.result === "booked" && outcome.job);
  if (made.length > 0) {
    await recordAudit({
      actorUserId: session.user.id,
      actorDescription: session.user.email,
      kind: "job.requested_for_agency",
      subjectType: "organisation",
      subjectId: agency.id,
      detail: { askedBy, askedOn, productId, references: made.map((outcome) => outcome.job!.reference) },
    });
    for (const path of ["/admin/due", "/admin/due/follow-up", "/admin/arrange", "/admin/jobs"]) revalidatePath(path);
  }

  if (result.status === "price_changed") {
    const n = result.outcomes.length;
    return {
      phase: "review",
      quotes: result.quotes,
      outcomes: result.outcomes,
      message: `The agency’s prices changed after this page was opened, so ${n === 0 ? "nothing was requested" : `it stopped after ${n}`}. The new prices are shown below. Check them, and check the agency still agrees.`,
    };
  }
  return { phase: "done", outcomes: result.outcomes };
}
