"use server";

import { revalidatePath } from "next/cache";

import { recordAudit } from "@/lib/audit/record";
import { assertCan } from "@/lib/auth/roles";
import { requireAdmin } from "@/lib/auth/session";
import {
  autoInvoiceJob,
  invoiceOlderJobs,
  OLDER_JOBS_PER_PRESS,
} from "@/lib/billing/automation";
import {
  ATTENTION_CODES,
  invoiceAttentionKey,
  resolveAttention,
  resolveAttentionById,
} from "@/lib/billing/attention";
import { placeHold, releaseHold } from "@/lib/billing/holds";
import {
  BILLING_AUTOMATION_KEY,
  updateCategory,
  type BillingCategory,
} from "@/lib/billing/settings";
import { parseInvoiceTerms } from "@/lib/settings/business-identity";
import { getBillingAutomation, putSetting } from "@/lib/settings/store";

/**
 * The billing controls. Every action starts with a verified administrator and
 * the capability it needs; nothing here trusts anything the form says beyond the
 * value being changed.
 */

export type BillingState = { message?: string; error?: string };

function text(form: FormData, key: string): string | null {
  const value = String(form.get(key) ?? "").trim();
  return value === "" ? null : value;
}

function parseOffsets(raw: string | null): number[] | null {
  if (!raw) return [];
  const parts = raw.split(/[,\s]+/).filter(Boolean);
  const numbers = parts.map(Number);
  if (numbers.some((n) => !Number.isInteger(n) || n < -30 || n > 365)) return null;
  return [...new Set(numbers)].sort((a, b) => a - b).slice(0, 5);
}

export async function saveBillingAutomationAction(
  _previous: BillingState,
  form: FormData,
): Promise<BillingState> {
  const session = await requireAdmin();
  assertCan(session.user.role, "settings:write");

  const current = await getBillingAutomation();
  const now = new Date();
  const next = { ...current, directUsePropertyAddress: form.get("directUsePropertyAddress") === "on" };

  for (const category of ["direct", "agency"] as const satisfies readonly BillingCategory[]) {
    const dueRaw = text(form, `${category}.paymentDueDays`);
    const dueDays = dueRaw === null ? null : Number(dueRaw);
    if (dueDays !== null && (!Number.isInteger(dueDays) || dueDays < 0 || dueDays > 365)) {
      return { error: `Payment days for ${category} work has to be a whole number of days, or empty.` };
    }
    const offsets = parseOffsets(text(form, `${category}.reminders`));
    if (offsets === null) {
      return { error: `Reminder days for ${category} work must be whole numbers (negative is before the due date).` };
    }

    next[category] = updateCategory(
      current[category],
      {
        enabled: form.get(`${category}.enabled`) === "on",
        terms: parseInvoiceTerms({
          paymentTerms: text(form, `${category}.paymentTerms`),
          paymentDueDays: dueDays,
          paymentInstructions: text(form, `${category}.paymentInstructions`),
        }),
        reminderOffsetsDays: offsets,
      },
      now,
    );
  }

  try {
    await putSetting(BILLING_AUTOMATION_KEY, next, session.user.id);
  } catch {
    return { error: "Those settings could not be saved." };
  }

  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind: "settings.billing_automation_updated",
    subjectType: "business_setting",
    subjectId: BILLING_AUTOMATION_KEY,
    detail: {
      directEnabled: next.direct.enabled,
      agencyEnabled: next.agency.enabled,
      directReminders: next.direct.reminderOffsetsDays.length,
      agencyReminders: next.agency.reminderOffsetsDays.length,
    },
  });

  revalidatePath("/admin/billing");
  return {
    message:
      "Saved. Automatic invoicing applies only to jobs completed from now on; earlier jobs are listed below for you to choose.",
  };
}

export async function retryJobBillingAction(
  _previous: BillingState,
  form: FormData,
): Promise<BillingState> {
  const session = await requireAdmin();
  assertCan(session.user.role, "invoice:write");
  const jobId = String(form.get("jobId") ?? "");
  if (!jobId) return { error: "No job was named." };

  const outcome = await autoInvoiceJob(jobId, "sweep");
  revalidatePath("/admin/billing");
  if (outcome.status === "invoiced") return { message: `Invoiced as ${outcome.number}.` };
  if (outcome.status === "attention") return { error: outcome.detail };
  return { message: `Nothing to do (${outcome.reason.replace(/_/g, " ")}).` };
}

export async function resolveAttentionAction(
  _previous: BillingState,
  form: FormData,
): Promise<BillingState> {
  const session = await requireAdmin();
  assertCan(session.user.role, "invoice:write");
  const id = String(form.get("id") ?? "");
  const done = id ? await resolveAttentionById(id) : false;
  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind: "billing.attention_resolved",
    subjectType: "billing_attention",
    subjectId: id || null,
  });
  revalidatePath("/admin/billing");
  return done ? { message: "Marked as dealt with." } : { error: "That was already closed." };
}

export async function invoiceOlderJobsAction(
  _previous: BillingState,
  form: FormData,
): Promise<BillingState> {
  const session = await requireAdmin();
  assertCan(session.user.role, "invoice:write");

  const ids = form.getAll("jobId").map(String).filter(Boolean);
  if (ids.length === 0) return { error: "Select at least one job." };
  if (ids.length > OLDER_JOBS_PER_PRESS) {
    return { error: `Select at most ${OLDER_JOBS_PER_PRESS} at a time.` };
  }
  if (String(form.get("confirm") ?? "").trim().toUpperCase() !== "INVOICE") {
    return { error: "Type INVOICE to confirm. Nothing was invoiced." };
  }

  const result = await invoiceOlderJobs({
    actor: { userId: session.user.id, description: session.user.email },
    jobIds: ids,
  });

  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind: "billing.older_jobs_invoiced",
    subjectType: "job",
    detail: { selected: ids.length, invoiced: result.invoiced, blocked: result.blocked, skipped: result.skipped },
  });
  revalidatePath("/admin/billing");
  revalidatePath("/admin/invoices");
  return {
    message: `${result.invoiced} invoiced, ${result.blocked} need attention (see above), ${result.skipped} skipped.`,
  };
}

export async function placeHoldAction(
  _previous: BillingState,
  form: FormData,
): Promise<BillingState> {
  const session = await requireAdmin();
  assertCan(session.user.role, "invoice:write");

  const subjectType = String(form.get("subjectType") ?? "");
  const subjectId = String(form.get("subjectId") ?? "");
  const reason = String(form.get("reason") ?? "").trim();
  if (!["job", "organisation", "customer", "invoice"].includes(subjectType) || !subjectId) {
    return { error: "Say what to hold." };
  }
  if (reason.length < 3) return { error: "Say why. It stays on the record." };

  const placed = await placeHold({
    subjectType: subjectType as "job" | "organisation" | "customer" | "invoice",
    subjectId,
    source: "admin",
    reason,
    by: session.user.id,
  });
  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind: "billing.hold_placed",
    subjectType,
    subjectId,
    detail: { reason },
  });
  revalidatePath("/admin/billing");
  revalidatePath(`/admin/jobs/${subjectId}`);
  return placed
    ? { message: "Held. Automatic invoicing and reminders stop for it." }
    : { error: "That is already held." };
}

export async function releaseHoldAction(
  _previous: BillingState,
  form: FormData,
): Promise<BillingState> {
  const session = await requireAdmin();
  assertCan(session.user.role, "invoice:write");

  const subjectType = String(form.get("subjectType") ?? "");
  const subjectId = String(form.get("subjectId") ?? "");
  const rawSource = String(form.get("source") ?? "");
  const source = rawSource === "dispute" ? "dispute" : rawSource === "refund" ? "refund" : "admin";
  const released = await releaseHold({ subjectType, subjectId, source, by: session.user.id });
  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind: "billing.hold_released",
    subjectType,
    subjectId,
    detail: { source },
  });
  revalidatePath("/admin/billing");
  revalidatePath(`/admin/jobs/${subjectId}`);
  return released ? { message: "Released." } : { error: "That was not held." };
}

/**
 * Resuming collection after a refund or a lost dispute.
 *
 * A deliberate decision that **something is still payable**: it lifts the
 * review holds on this one invoice, closes their flags, and lets the payment
 * link, Checkout and reminders work again for whatever is outstanding by the
 * payment record. It changes no invoice and no payment. If the right answer is
 * "nothing more is owed", the way to say so is the existing void (and, if
 * something smaller is owed, a new invoice) — not this button.
 */
export async function resumeCollectionAction(
  _previous: BillingState,
  form: FormData,
): Promise<BillingState> {
  const session = await requireAdmin();
  assertCan(session.user.role, "invoice:write");
  const invoiceId = String(form.get("invoiceId") ?? "");
  if (!invoiceId) return { error: "No invoice was named." };
  if (String(form.get("confirm") ?? "") !== "yes") {
    return { error: "Tick the box to confirm that the remaining balance is payable." };
  }

  const refund = await releaseHold({ subjectType: "invoice", subjectId: invoiceId, source: "refund", by: session.user.id });
  const dispute = await releaseHold({ subjectType: "invoice", subjectId: invoiceId, source: "dispute", by: session.user.id });
  await resolveAttention(invoiceAttentionKey(invoiceId, ATTENTION_CODES.refund));
  await resolveAttention(invoiceAttentionKey(invoiceId, ATTENTION_CODES.dispute));

  await recordAudit({
    actorUserId: session.user.id,
    actorDescription: session.user.email,
    kind: "billing.collection_resumed",
    subjectType: "invoice",
    subjectId: invoiceId,
    detail: { releasedRefundHold: refund, releasedDisputeHold: dispute },
  });
  revalidatePath(`/admin/invoices/${invoiceId}`);
  revalidatePath("/admin/billing");
  return refund || dispute
    ? { message: "Collection resumed. The pay link, Checkout and reminders work again for what is outstanding." }
    : { error: "Collection was not suspended." };
}
