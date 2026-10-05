/**
 * Whether BSCJ may queue another tenant invitation for a job.
 *
 * Pure, so the rule can be tested without a database and so the page and the
 * action cannot disagree about it.
 *
 * Two things are refused, both for the same underlying reason — queuing a row
 * that cannot do what its button promises:
 *
 * - **No email address on the tenancy.** The worker would park the new row as
 *   "needs an email address" like the one before it, and the button would have
 *   produced noise instead of a message.
 * - **An invitation is already waiting.** Each press mints a new idempotency
 *   key, so pressing twice while the first is pending queues two. The moment
 *   an address is supplied, *both* go, and the tenant receives two links. The
 *   existing row is the one that will be sent.
 */
export type ResendDecision =
  | { ok: true }
  | { ok: false; reason: "no_tenant" | "no_email" | "already_queued" | "tenant_replaced"; message: string };

export function decideInvitationResend(input: {
  reference: string;
  tenancyId: string | null;
  tenantEmail: string | null;
  /** The job's tenancy has ended: the person it was raised for has moved out. */
  tenancyEnded?: boolean;
  pendingInvitations: number;
}): ResendDecision {
  if (!input.tenancyId) {
    return {
      ok: false,
      reason: "no_tenant",
      message: "This job has no tenant on file, so there is nobody to send a link to.",
    };
  }

  if (input.tenancyEnded) {
    return {
      ok: false,
      reason: "tenant_replaced",
      message:
        "The tenant this job was raised for has moved out, so a link would go to somebody who is no longer there. " +
        "Ask the agency to give the job to the current tenant (or cancel it) first.",
    };
  }

  if (!(input.tenantEmail ?? "").trim()) {
    return {
      ok: false,
      reason: "no_email",
      message:
        `The tenant has no email address on file, so a link has nowhere to go. ` +
        `Ask the agency to add one (Change tenant, on the property) — or give the tenant ` +
        `reference ${input.reference} and the property postcode to book at /schedule. ` +
        `An invitation that is already queued is sent once an address exists.`,
    };
  }

  if (input.pendingInvitations > 0) {
    return {
      ok: false,
      reason: "already_queued",
      message:
        "An invitation is already queued for this job. It goes on the next run of the outbox; " +
        "queuing a second would send the tenant two links.",
    };
  }

  return { ok: true };
}
