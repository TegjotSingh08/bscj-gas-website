"use server";

import { revalidatePath } from "next/cache";

import { requireAgent, requireCapability } from "@/lib/auth/session";
import { isProductId } from "@/lib/booking/products";
import { parseIsoDate } from "@/lib/booking/time";
import { BATCH_LIMIT, isBatchKey, parseRows, type BatchOutcome, type BatchQuote } from "@/lib/jobs/batch-request";
import { batchToday, submitBatch } from "@/lib/jobs/batch-service";

/**
 * Requesting work for several properties.
 *
 * The session is checked before any field is read, and the organisation is the
 * session's. The form decides which properties, which service, how many
 * appliances and by when. It also says what price was on screen, which can stop
 * the booking but never set it.
 */

export type BatchState = {
  phase: "review" | "done";
  message?: string;
  dateError?: string;
  /** Office only: who at the agency asked was not given. */
  askedError?: string;
  /** New figures, when the price moved after the page was drawn. */
  quotes?: BatchQuote[];
  outcomes?: BatchOutcome[];
};

export async function requestBatchAction(previous: BatchState, form: FormData): Promise<BatchState> {
  const session = await requireAgent();
  requireCapability(session, "job:create");

  // A refusal keeps the page as it was, so results already shown do not disappear behind an error.
  const refuse = (extra: Partial<BatchState>): BatchState => ({ ...previous, message: undefined, dateError: undefined, ...extra });

  const batchKey = String(form.get("batchKey") ?? "");
  const productId = String(form.get("productId") ?? "");
  const requestedAsap = String(form.get("timing") ?? "asap") !== "deadline";
  const completeByDate = String(form.get("completeByDate") ?? "").trim();
  const rows = parseRows(form.getAll("row"));

  // Without its key a second press would be a second set of jobs.
  if (!isBatchKey(batchKey) || !isProductId(productId) || !rows) {
    return refuse({ message: "Something on this page was not readable. Nothing was booked. Please reload the page and try again." });
  }
  if (rows.length === 0) return refuse({ message: "Choose at least one property." });
  if (rows.length > BATCH_LIMIT) {
    return refuse({ message: `You can request work for up to ${BATCH_LIMIT} properties at a time. Nothing was booked.` });
  }
  if (!requestedAsap) {
    if (!parseIsoDate(completeByDate)) return refuse({ dateError: "Enter the date you need it completed by." });
    if (completeByDate < batchToday()) return refuse({ dateError: "That date has already passed." });
  }

  const result = await submitBatch(session.organisationId, session.user.id, {
    batchKey,
    productId,
    requestedAsap,
    completeByDate: requestedAsap ? null : completeByDate,
    rows,
  });

  if (result.status === "unavailable") {
    return refuse({ message: "We could not check these properties just now, so nothing was booked. Please try again." });
  }

  if (result.outcomes.some((outcome) => outcome.result === "booked")) {
    revalidatePath("/portal/jobs");
    revalidatePath("/portal/compliance");
    revalidatePath("/portal/portfolio");
  }

  if (result.status === "price_changed") {
    const booked = result.outcomes.length;
    return {
      phase: "review",
      quotes: result.quotes,
      outcomes: result.outcomes,
      message:
        booked === 0
          ? "Your prices changed after this page was opened, so nothing was booked. The new prices are shown below. Please check them and request again."
          : `Your prices changed part way through, so we stopped. ${booked} ${booked === 1 ? "property was" : "properties were"} already booked at the earlier price. The new prices for the rest are shown below. Please check them and request again.`,
    };
  }
  return { phase: "done", outcomes: result.outcomes };
}
