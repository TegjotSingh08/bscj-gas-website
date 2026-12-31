"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAdmin } from "@/lib/auth/session";
import {
  createInvoiceDraft,
  discardInvoiceDraft,
  issueInvoice,
  markInvoicePaid,
  updateInvoiceDraft,
  voidInvoice,
  type InvoiceResult,
} from "@/lib/invoices/invoices";
import {
  queueInvoiceEmail,
  requeueInvoiceEmail,
} from "@/lib/invoices/delivery";
import { addFurtherWork, removeFurtherWork } from "@/lib/invoices/further-work";
import { setInvoiceAddress } from "@/lib/invoices/address-corrections";
import { MAX_LINES, type LineInput } from "@/lib/invoices/model";
import { readCopyAddress } from "@/lib/notifications/copies";
import { sendNow } from "@/lib/notifications/send-now";
import {
  prepareMonthlyDraft,
  removeJobFromMonthlyDraft,
  saveMonthlyBillingAddress,
} from "@/lib/invoices/monthly";

/**
 * The invoice mutations, as server actions.
 *
 * Every one of these is a public HTTP endpoint with a generated name, so each
 * starts with `requireAdmin()` against a verified session **before it looks at
 * anything in the form**. The library functions then re-check the capability
 * and the scope from the session they are given, so a mistake here is caught
 * there rather than becoming a hole.
 *
 * The form is a transport, never an authority. It carries descriptions,
 * quantities, unit prices and a chosen payer; it does not carry a total, a
 * status, an invoice number or a job ownership claim, and nothing here would
 * read one if it did.
 */

export type ActionState = {
  message?: string;
  error?: string;
  errors?: Record<string, string>;
};

/*
  Nothing but async functions is exported from this file.

  A `"use server"` module may only export server actions; exporting a constant
  alongside them fails the whole module at runtime with "can only export async
  functions" — which the production build does not catch, because the rule is
  enforced when the actions loader evaluates the module. A shared empty state
  belongs in the component that needs one.
*/

function toState(result: InvoiceResult): ActionState {
  return result.ok
    ? { message: result.message }
    : { error: result.error, errors: result.errors };
}

function refresh(invoiceId?: string) {
  revalidatePath("/admin/invoices");
  if (invoiceId) revalidatePath(`/admin/invoices/${invoiceId}`);
}

/**
 * Raising a draft from a job.
 *
 * Redirects to the draft on success, because the next thing anybody wants is
 * to read it. A failure stays where it was and says why — most often that the
 * job already has an invoice nobody voided.
 */
export async function createDraftAction(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await requireAdmin();

  const jobId = String(form.get("jobId") ?? "");
  if (!jobId) return { error: "No job was named." };

  const result = await createInvoiceDraft({ session, jobId });

  if (!result.ok) return toState(result);

  revalidatePath(`/admin/jobs/${jobId}`);
  refresh();
  redirect(`/admin/invoices/${result.invoiceId}`);
}

/**
 * Reading the lines back off the form.
 *
 * Indexed fields rather than a JSON blob, so the browser posts something a
 * person can read in a network log and the server parses something with a
 * shape. Anything past `MAX_LINES` is ignored here and refused again in
 * `validateLines` — the limit exists in one place and is enforced in two.
 */
function linesFrom(form: FormData): LineInput[] {
  const lines: LineInput[] = [];

  for (let index = 0; index < MAX_LINES; index++) {
    const description = form.get(`line-${index}-description`);
    if (description === null) continue;

    // A line emptied on screen is a line removed, not an error.
    if (String(description).trim() === "") continue;

    lines.push({
      description,
      quantity: form.get(`line-${index}-quantity`),
      unitPrice: form.get(`line-${index}-unitPrice`),
      // The form never sends one. A line that names approved further work is refused, not quietly rewritten.
      remedialId: form.get(`line-${index}-remedialId`),
    });
  }

  return lines;
}

export async function saveDraftAction(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await requireAdmin();

  const invoiceId = String(form.get("invoiceId") ?? "");
  if (!invoiceId) return { error: "No invoice was named." };

  const result = await updateInvoiceDraft({
    session,
    invoiceId,
    lines: linesFrom(form),
    payerId: form.get("payerId"),
    billingAddressText: form.get("billingAddress"),
    billingPostcode: form.get("billingPostcode"),
  });

  refresh(invoiceId);
  return toState(result);
}

export async function discardDraftAction(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await requireAdmin();

  const invoiceId = String(form.get("invoiceId") ?? "");
  if (!invoiceId) return { error: "No invoice was named." };

  const result = await discardInvoiceDraft({ session, invoiceId });
  if (!result.ok) return toState(result);

  refresh();
  redirect("/admin/invoices");
}

/**
 * Issuing.
 *
 * The confirmation is a typed word rather than a second button, for the same
 * reason releasing a certificate asks somebody to open the PDF first: issuing
 * allocates a number, freezes the document and makes it visible to the agency,
 * and none of that is undoable by pressing back.
 */
/** Sends what was just queued, now, and says what happened to it. */
async function sendInvoice(queued: InvoiceResult): Promise<ActionState> {
  if (!queued.ok) return toState(queued);
  return { message: (await sendNow(queued.queuedIds ?? [])).message };
}

export async function issueInvoiceAction(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await requireAdmin();

  const invoiceId = String(form.get("invoiceId") ?? "");
  if (!invoiceId) return { error: "No invoice was named." };

  const confirm = String(form.get("confirm") ?? "").trim().toUpperCase();
  if (confirm !== "ISSUE") {
    return {
      error: "Type ISSUE to confirm. Nothing was issued.",
      errors: { confirm: "Type ISSUE." },
    };
  }

  // Checked before anything is issued, so a slip in the address does not split one decision in two.
  const copy = readCopyAddress(form.get("copyTo"));
  if (!copy.ok) return { error: `${copy.error} Nothing was issued.` };

  // A monthly invoice also needs the fingerprint of the draft the person ticked as checked.
  const result = await issueInvoice({ session, invoiceId, reviewed: form.get("reviewed") ?? undefined });
  // The boxes left ticked. An email that cannot be queued never undoes the invoice; it says so instead.
  const recipients = form.getAll("recipient").map(String);
  const email = result.ok && (recipients.length > 0 || copy.address) ? await sendInvoice(await queueInvoiceEmail({ session, invoiceId, recipients, copyTo: copy.address })) : null;
  refresh(invoiceId);
  if (result.ok && email) return { message: `${result.message} ${email.message ?? `The invoice is issued, but it was not emailed. ${email.error}`}` };
  return toState(result);
}

export async function markPaidAction(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await requireAdmin();

  const invoiceId = String(form.get("invoiceId") ?? "");
  if (!invoiceId) return { error: "No invoice was named." };

  const result = await markInvoicePaid({
    session,
    invoiceId,
    paidOn: form.get("paidOn"),
    note: form.get("paidNote"),
  });

  refresh(invoiceId);
  return toState(result);
}

export async function voidInvoiceAction(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await requireAdmin();

  const invoiceId = String(form.get("invoiceId") ?? "");
  if (!invoiceId) return { error: "No invoice was named." };

  const result = await voidInvoice({
    session,
    invoiceId,
    reason: form.get("reason"),
  });

  refresh(invoiceId);
  return toState(result);
}

/**
 * Approving a send.
 *
 * The recipients are roles; the screen showed the resolved address beside each
 * one before anybody ticked a box, and the address is frozen onto the queue
 * row here. Nothing is sent by this action — the outbox owns delivery.
 */
export async function sendInvoiceAction(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await requireAdmin();

  const invoiceId = String(form.get("invoiceId") ?? "");
  if (!invoiceId) return { error: "No invoice was named." };

  const result = await queueInvoiceEmail({
    session,
    invoiceId,
    recipients: form.getAll("recipient").map(String),
    copyTo: form.get("copyTo"),
  });
  const state = await sendInvoice(result);

  refresh(invoiceId);
  return state;
}

export async function resendInvoiceAction(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await requireAdmin();

  const invoiceId = String(form.get("invoiceId") ?? "");
  if (!invoiceId) return { error: "No invoice was named." };

  const result = await requeueInvoiceEmail({
    session,
    invoiceId,
    recipient: form.get("recipient"),
  });
  const state = await sendInvoice(result);

  refresh(invoiceId);
  return state;
}

/** One piece of approved further work, put on a draft or taken off it. The amount is the server's. */
async function changeFurtherWork(form: FormData, change: typeof addFurtherWork): Promise<ActionState> {
  const session = await requireAdmin();
  const invoiceId = String(form.get("invoiceId") ?? "");
  if (!invoiceId) return { error: "No invoice was named." };
  const result = await change({ session, invoiceId, remedialId: String(form.get("remedialId") ?? "") });
  refresh(invoiceId);
  revalidatePath("/admin/invoices/monthly");
  return toState(result);
}

export async function addFurtherWorkAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  return changeFurtherWork(form, addFurtherWork);
}

export async function removeFurtherWorkAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  return changeFurtherWork(form, removeFurtherWork);
}

/** Preparing one agency's invoice for one finished month. Creates a draft and nothing else: nothing is issued. */
export async function prepareMonthlyAction(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await requireAdmin();

  const result = await prepareMonthlyDraft({
    session,
    organisationId: form.get("organisationId"),
    payerId: form.get("payerId"),
    month: form.get("month"),
  });
  if (!result.ok) return toState(result);

  refresh();
  revalidatePath("/admin/invoices/monthly");
  redirect(`/admin/invoices/${result.invoiceId}`);
}

export async function removeMonthlyJobAction(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await requireAdmin();

  const invoiceId = String(form.get("invoiceId") ?? "");
  if (!invoiceId) return { error: "No invoice was named." };

  const result = await removeJobFromMonthlyDraft({ session, invoiceId, jobId: String(form.get("jobId") ?? "") });
  refresh(invoiceId);
  revalidatePath("/admin/invoices/monthly");
  return toState(result);
}

export async function saveMonthlyAddressAction(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await requireAdmin();

  const invoiceId = String(form.get("invoiceId") ?? "");
  if (!invoiceId) return { error: "No invoice was named." };

  const result = await saveMonthlyBillingAddress({
    session,
    invoiceId,
    billingAddressText: form.get("billingAddress"),
    billingPostcode: form.get("billingPostcode"),
  });
  refresh(invoiceId);
  return toState(result);
}

/** The address invoices for one job print. An open draft follows it; an issued invoice is never touched. */
export async function setInvoiceAddressAction(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await requireAdmin();

  const jobId = String(form.get("jobId") ?? "");
  if (!jobId) return { error: "No job was named." };

  const result = await setInvoiceAddress({
    session,
    jobId,
    mode: form.get("mode"),
    address: form.get("address") ?? undefined,
    reason: form.get("reason") ?? undefined,
  });

  revalidatePath(`/admin/jobs/${jobId}`);
  revalidatePath("/admin/invoices/[id]", "page");
  revalidatePath("/admin/invoices/monthly");
  return toState(result);
}
