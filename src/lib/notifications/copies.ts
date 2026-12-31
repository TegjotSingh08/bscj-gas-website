import "server-only";

import { and, eq } from "drizzle-orm";

import type { getDb } from "@/lib/db/client";
import { outboundEmails } from "@/lib/db/schema";
import { copyNumberFromKey, type OUTBOX_KINDS } from "./kinds";

/**
 * A copy of a certificate or invoice email, to an address the office typed.
 *
 * It is the same email, in the same design with the same PDF, for a second landlord or
 * an accountant. The address is used for that one send: it is not put on the customer's
 * record, and nothing later goes there by itself. Only the office may do it, because a
 * typed address is not checked against anybody on file.
 */
const ADDRESS = /^[^\s@<>()",;:\\]+@[^\s@<>()",;:\\]+\.[^\s@<>()",;:\\.]{2,}$/;

export function readCopyAddress(value: unknown): { ok: true; address: string | null } | { ok: false; error: string } {
  const address = typeof value === "string" ? value.trim() : "";
  if (address === "") return { ok: true, address: null };
  if (address.length > 254 || !ADDRESS.test(address)) return { ok: false, error: "That does not look like one email address. Check it and try again." };
  return { ok: true, address };
}

/** A second press of the same button is not a second decision. */
const SAME_PRESS_MS = 2 * 60_000;

/** The number the next copy takes, or why there should not be one yet. */
export async function nextCopy(
  db: NonNullable<ReturnType<typeof getDb>>,
  input: { kind: (typeof OUTBOX_KINDS)["certificate" | "invoice"]; jobId: string; subjectId: string; address: string },
): Promise<{ ok: true; number: number } | { ok: false; error: string }> {
  const rows = await db
    .select({ key: outboundEmails.idempotencyKey, address: outboundEmails.recipientAddress, state: outboundEmails.state, createdAt: outboundEmails.createdAt })
    .from(outboundEmails)
    .where(and(eq(outboundEmails.kind, input.kind), eq(outboundEmails.jobId, input.jobId), eq(outboundEmails.recipient, "copy")));
  const mine = rows.filter((row) => row.key.startsWith(`${input.kind}:${input.subjectId}:copy:`));
  const same = mine.filter((row) => row.address?.toLowerCase() === input.address.toLowerCase());
  if (same.some((row) => row.state === "pending")) return { ok: false, error: "A copy to that address is already waiting to go." };
  if (same.some((row) => row.state === "sent" && Date.now() - row.createdAt.getTime() < SAME_PRESS_MS)) return { ok: false, error: "A copy has just been sent to that address." };
  return { ok: true, number: mine.reduce((highest, row) => Math.max(highest, copyNumberFromKey(row.key) ?? 0), 0) + 1 };
}
