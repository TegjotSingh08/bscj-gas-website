import "server-only";

import { inArray } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { outboundEmails } from "@/lib/db/schema";
import { drainOutbox, OUTBOX_BATCH_LIMIT } from "./outbox";
import { describeError } from "./queue-state";

/**
 * Sending what a person has just approved, now.
 *
 * On 28 December 2026 a certificate was released with the customer waiting for it. The
 * email had to be asked for separately, then waited nine minutes for a timer, and the
 * screen only said "the next run", so the office sent a screenshot instead. So the
 * moment somebody presses the button, these rows go through the ordinary worker, with
 * its claim, its checks and its provider key, and the button says what happened. The
 * timer is the second chance, not the only one, and the two cannot send twice because
 * each has to win the same claim.
 *
 * It never throws and never undoes anything: the row was recorded first and stays.
 */
export type SendNowResult = {
  /** Every one was accepted by the email provider. That is not proof anybody read it. */
  sent: boolean;
  /** One plain sentence for the person who pressed the button. */
  message: string;
};

const LATER = "It is saved and is tried again on its own.";

export async function sendNow(queuedIds: readonly string[]): Promise<SendNowResult> {
  const unknown: SendNowResult = { sent: false, message: `The email has not gone yet. ${LATER}` };
  const db = getDb();
  if (!db || queuedIds.length === 0) return unknown;
  try {
    await drainOutbox(OUTBOX_BATCH_LIMIT, queuedIds);
    const rows = await db
      .select({ state: outboundEmails.state, lastError: outboundEmails.lastError })
      .from(outboundEmails)
      .where(inArray(outboundEmails.id, [...queuedIds]));
    if (rows.length === 0) return unknown;
    if (rows.every((row) => row.state === "sent")) {
      return { sent: true, message: rows.length === 1 ? "The email has been sent, with the PDF attached." : `${rows.length} emails have been sent, with the PDF attached.` };
    }
    const held = rows.find((row) => row.state !== "sent")!;
    const reason = describeError(held.lastError);
    const start = rows.some((row) => row.state === "sent") ? "One email went and another did not." : held.state === "pending" ? "The email has not gone yet." : "The email was not sent.";
    return { sent: false, message: [start, reason, held.state === "pending" ? LATER : null].filter(Boolean).join(" ") };
  } catch {
    return unknown;
  }
}
