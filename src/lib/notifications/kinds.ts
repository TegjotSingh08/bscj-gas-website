/**
 * What the outbox can be asked to send, and how each intent is keyed.
 *
 * Pure, and separate from the worker, so the code that *queues* an intent
 * (inside a job's own transaction) does not drag the email transport, the
 * Google client or the renderers in with it.
 *
 * Every key is unique on the thing that makes the intent distinct:
 *
 * - an **invitation** is keyed on the moment it was raised, so a deliberate
 *   resend is a new intent rather than a duplicate of the first;
 * - an **appointment confirmation** and a **late-booking alert** are keyed on
 *   the appointment, so a reschedule produces a new intent and a stale one can
 *   be recognised by comparing the key with the job's current appointment.
 */

export const OUTBOX_KINDS = {
  invitation: "tenant-scheduling-invitation",
  confirmation: "tenant-appointment-confirmation",
  lateBooking: "late-booking-exception",
  /*
    "Your appointment is cancelled", to the person who had been told that time.

    Queued only when the office ticks the box, in the same transaction as the
    cancellation. It is **not** appointment-scoped: that list is for messages
    that stop being true when the appointment goes, and this one starts being
    true then.
  */
  cancellation: "tenant-appointment-cancelled",
  /*
    Three things an agency may need telling about a job: further work waiting
    for its answer, a visit only it can unblock, and a visit or job that is off.

    Queued only when an administrator presses the button for that one message,
    after reading it. Keyed on exactly what it is about (see
    `agency-notices/model.ts`) and checked again before it goes.
  */
  agencyApproval: "agency-approval-needed",
  agencyAccess: "agency-access-needed",
  agencyCancelled: "agency-visit-cancelled",
  /*
    A private landlord asked us to arrange a time with their tenant.

    Three moments: the office has something to check, the landlord is told we
    have contacted the tenant, and the landlord is told the time chosen. The
    first two are keyed on the job alone, because each happens once. The third
    is about an appointment, so it is keyed on one and stands down with it.
  */
  requestReceived: "tenant-request-received",
  requestAccepted: "tenant-request-accepted",
  landlordAppointment: "landlord-appointment-booked",
  /*
    A released certificate, to one explicitly chosen recipient.

    Keyed on the certificate **version** and the recipient, so a corrected
    certificate is a new intent rather than a duplicate of the one already
    sent, and two recipients are two rows that succeed or fail apart.
  */
  certificate: "certificate-release",
  /*
    An issued invoice, to one explicitly chosen recipient.

    Keyed on the invoice and the recipient — an invoice has no versions, so
    there is nothing else to distinguish one send from another — plus the
    approval number, for the same reason the certificate key carries one: a
    corrected address is a *new* intent and must not be deduplicated away by
    the provider as a repeat of the message it already accepted.
  */
  invoice: "invoice-issue",
  /*
    A receipt for a card payment a verified provider event confirmed. **BSCJ
    sends it, and the payment provider's own receipt emails are switched off**
    (docs/PAYMENTS_SETUP.md) — one owner, so a customer is never sent two.
    Keyed on the payment, so a repeated event cannot send a second receipt.
  */
  invoiceReceipt: "invoice-receipt",
  /*
    A reminder that an issued invoice is unpaid. Keyed on the invoice and the
    reminder's sequence number, so each configured reminder is sent at most
    once however often the scheduler runs.
  */
  invoiceReminder: "invoice-reminder",
  /*
    Account access: an invitation, and a password reset.

    Both are about an **account**, not a job, and are the first kinds in this
    queue that are. They are here rather than sent inline for exactly the
    reason everything else is: an administrator opening an agency must not
    watch an email go out before the account exists, and must not be told the
    account failed because a mail provider was briefly unreachable.

    Each is keyed on the moment it was raised, like a tenant invitation and
    for the same reason: a second one is a deliberate act — a resend, or
    somebody asking again — not a duplicate to collapse.
  */
  accountInvitation: "account-invitation",
  passwordReset: "account-password-reset",
} as const;

export type OutboxKind = (typeof OUTBOX_KINDS)[keyof typeof OUTBOX_KINDS];

/**
 * The kinds that are about an account rather than a job.
 *
 * The worker branches on this **before** it tries to load a job, because
 * these rows deliberately have no `job_id` and never will.
 */
export const ACCOUNT_SCOPED_KINDS: OutboxKind[] = [
  OUTBOX_KINDS.accountInvitation,
  OUTBOX_KINDS.passwordReset,
];

/** To an agency, about a job. The worker checks these against the job as it is now, cancelled or not. */
export const AGENCY_NOTICE_KIND_LIST: OutboxKind[] = [
  OUTBOX_KINDS.agencyApproval,
  OUTBOX_KINDS.agencyAccess,
  OUTBOX_KINDS.agencyCancelled,
];

/** Who a row is for. A role, never an address — resolved at send time. */
export type OutboxRecipient =
  | "tenant"
  | "agent"
  | "bscj"
  | "customer"
  /** An address the office typed for one copy of a certificate or invoice. Always frozen on the row. */
  | "copy"
  /** The account holder themselves. The only address a credential may go to. */
  | "account";

/** The kinds whose message describes a specific appointment. */
export const APPOINTMENT_SCOPED_KINDS: OutboxKind[] = [
  OUTBOX_KINDS.confirmation,
  OUTBOX_KINDS.lateBooking,
  OUTBOX_KINDS.landlordAppointment,
];

export const LATE_BOOKING_RECIPIENTS: OutboxRecipient[] = ["agent", "bscj"];

// ---------------------------------------------------------------------------
// Keys
// ---------------------------------------------------------------------------

/**
 * An invitation, keyed on when it was raised.
 *
 * Two invitations for one job are a legitimate thing to want — the first was
 * never opened, the address was wrong, the tenant asked again — so the key
 * must not collapse them. It is the *resend control* that decides whether a
 * second one is warranted, not a unique index.
 */
export function invitationKey(jobId: string, issuedAt: Date): string {
  return `${OUTBOX_KINDS.invitation}:${jobId}:${issuedAt.toISOString()}`;
}

/**
 * A tenant's appointment confirmation.
 *
 * This shape predates the worker — `confirmTenantAppointment` has been writing
 * it since V2.3 — so it is kept exactly as it was rather than migrated to a
 * tidier one. A key in a unique index is not something to rewrite for looks.
 */
export function confirmationKey(jobId: string, appointmentStart: Date): string {
  return `appointment:${jobId}:${appointmentStart.toISOString()}`;
}

export function lateBookingKey(
  jobId: string,
  appointmentStart: Date,
  recipient: OutboxRecipient,
): string {
  return `${OUTBOX_KINDS.lateBooking}:${jobId}:${appointmentStart.toISOString()}:${recipient}`;
}

/**
 * One cancelled appointment, for one person.
 *
 * Everything the worker needs is frozen here, because by the time it runs the
 * job may have a new appointment and even a new tenant: **which time** was
 * cancelled, **who** had been told it (a row id, never an address), and
 * whether a fresh booking link was queued with it. `cancelledAt` keeps a time
 * that is cancelled, rebooked and cancelled again as two events.
 */
export type CancellationIntent = {
  jobId: string;
  audience: "tenant" | "customer";
  /** The tenancy, or the customer, the notice is for. */
  personId: string;
  linkFollows: boolean;
  appointmentStart: Date;
  cancelledAt: Date;
};

export function cancellationKey(intent: CancellationIntent): string {
  return [
    OUTBOX_KINDS.cancellation,
    intent.jobId,
    intent.audience,
    intent.personId,
    intent.linkFollows ? "link" : "nolink",
    intent.appointmentStart.getTime(),
    intent.cancelledAt.getTime(),
  ].join(":");
}

export function cancellationFromKey(key: string): CancellationIntent | null {
  const parts = key.split(":");
  if (parts.length !== 7 || parts[0] !== OUTBOX_KINDS.cancellation) return null;
  const [, jobId, audience, personId, link, start, cancelled] = parts;
  if (audience !== "tenant" && audience !== "customer") return null;
  if (!jobId || !personId || !/^\d+$/.test(start) || !/^\d+$/.test(cancelled)) return null;
  return {
    jobId,
    audience,
    personId,
    linkFollows: link === "link",
    appointmentStart: new Date(Number(start)),
    cancelledAt: new Date(Number(cancelled)),
  };
}

export function cancellationRow(intent: CancellationIntent): OutboxRow {
  return {
    jobId: intent.jobId,
    kind: OUTBOX_KINDS.cancellation,
    recipient: intent.audience,
    idempotencyKey: cancellationKey(intent),
  };
}

/**
 * The appointment a key was written for, or null if it names none.
 *
 * An ISO instant contains colons, so the timestamp is reassembled from the
 * middle of the key rather than taken as a single field.
 */
export function appointmentFromKey(key: string): Date | null {
  const parts = key.split(":");
  if (parts.length < 3) return null;

  let iso: string;
  if (parts[0] === OUTBOX_KINDS.lateBooking) {
    // kind : jobId : <instant> : recipient
    if (parts.length < 4) return null;
    iso = parts.slice(2, -1).join(":");
  } else if (parts[0] === "appointment" || parts[0] === OUTBOX_KINDS.landlordAppointment) {
    // appointment : jobId : <instant>
    iso = parts.slice(2).join(":");
  } else {
    return null;
  }

  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

// ---------------------------------------------------------------------------
// Rows, returned rather than written
// ---------------------------------------------------------------------------

export type OutboxRow = {
  /** Null for the account-scoped kinds, which describe no job. */
  jobId: string | null;
  /** Set only for the account-scoped kinds. */
  appUserId?: string;
  kind: string;
  recipient: string;
  /** Frozen at queue time for the kinds a person approves. See the schema. */
  recipientAddress?: string;
  idempotencyKey: string;
};

/** The single row for an invitation. */
export function invitationRow(input: {
  jobId: string;
  issuedAt: Date;
}): OutboxRow {
  return {
    jobId: input.jobId,
    kind: OUTBOX_KINDS.invitation,
    recipient: "tenant",
    idempotencyKey: invitationKey(input.jobId, input.issuedAt),
  };
}

/** "There is a request to check", for the office. One per job. */
export const tenantRequestReceivedRow = (jobId: string): OutboxRow => ({ jobId, kind: OUTBOX_KINDS.requestReceived, recipient: "bscj", idempotencyKey: `${OUTBOX_KINDS.requestReceived}:${jobId}` });

/** "We are contacting your tenant", for the landlord. One per job. */
export const landlordRequestAcceptedRow = (jobId: string): OutboxRow => ({ jobId, kind: OUTBOX_KINDS.requestAccepted, recipient: "customer", idempotencyKey: `${OUTBOX_KINDS.requestAccepted}:${jobId}` });

export const landlordAppointmentKey = (jobId: string, appointmentStart: Date) => `${OUTBOX_KINDS.landlordAppointment}:${jobId}:${appointmentStart.toISOString()}`;

/** "Your tenant has chosen a time", for the landlord. One per appointment. */
export const landlordAppointmentRow = (jobId: string, appointmentStart: Date): OutboxRow => ({ jobId, kind: OUTBOX_KINDS.landlordAppointment, recipient: "customer", idempotencyKey: landlordAppointmentKey(jobId, appointmentStart) });

/** The two rows for a late booking: the agency, and BSCJ. */
export function lateBookingRows(input: {
  jobId: string;
  appointmentStart: Date;
}): OutboxRow[] {
  return LATE_BOOKING_RECIPIENTS.map((recipient) => ({
    jobId: input.jobId,
    kind: OUTBOX_KINDS.lateBooking,
    recipient,
    idempotencyKey: lateBookingKey(
      input.jobId,
      input.appointmentStart,
      recipient,
    ),
  }));
}

/**
 * A released certificate, keyed on the version, the recipient **and the
 * approval**.
 *
 * The approval number is what makes a re-approval a different message. It
 * has to be, because this key is also the provider's idempotency key: an
 * administrator who notices the address changed, corrects it and sends
 * again is asking for the document to reach a *different address*, and
 * reusing the key would have Resend recognise it as the message it already
 * accepted and quietly send nothing.
 *
 * So:
 *
 * - **A retry of the same intent** — the worker's own bounded attempts —
 *   keeps the same key and the same payload, which is what makes a retry
 *   after an ambiguous outcome safe.
 * - **A newly approved address** is a new approval number, a new row and a
 *   new key. The earlier row is left exactly as it was, because what was
 *   attempted to the old address is history and deleting it would hide an
 *   email that may well have arrived.
 */
export function certificateKey(
  certificateId: string,
  recipient: OutboxRecipient,
  approval = 1,
): string {
  return `${OUTBOX_KINDS.certificate}:${certificateId}:${recipient}:${approval}`;
}

/**
 * One row per recipient the administrator actually chose.
 *
 * The address is carried through and frozen on the row: it is the one the
 * administrator had in front of them when they ticked the box, and the
 * worker sends to that and nothing else. `approval` distinguishes a fresh
 * approval of a *different* address from a retry of the same intent — see
 * `certificateKey`.
 */
export function certificateRows(input: {
  jobId: string;
  certificateId: string;
  recipients: readonly {
    recipient: OutboxRecipient;
    address: string;
    /** 1 for the first approval, higher for a re-approval. */
    approval?: number;
  }[];
}): OutboxRow[] {
  return input.recipients.map(({ recipient, address, approval }) => ({
    jobId: input.jobId,
    kind: OUTBOX_KINDS.certificate,
    recipient,
    recipientAddress: address,
    idempotencyKey: certificateKey(input.certificateId, recipient, approval ?? 1),
  }));
}

/** The certificate a key was written for, or null if it names none. */
export function certificateFromKey(key: string): string | null {
  const parts = key.split(":");
  // kind : certificateId : recipient : approval
  if (parts.length !== 4 || parts[0] !== OUTBOX_KINDS.certificate) return null;
  return parts[1] || null;
}

/** Which approval a key belongs to, so the next one can be numbered. */
export function approvalFromKey(key: string): number | null {
  const parts = key.split(":");
  if (parts.length !== 4 || parts[0] !== OUTBOX_KINDS.certificate) return null;
  const approval = Number.parseInt(parts[3], 10);
  return Number.isInteger(approval) && approval > 0 ? approval : null;
}

/** Which copy of a certificate or an invoice a key is for, or null when it is not a copy. */
export function copyNumberFromKey(key: string): number | null {
  const parts = key.split(":");
  if (parts.length !== 4 || parts[2] !== "copy") return null;
  return approvalFromKey(key) ?? invoiceApprovalFromKey(key);
}

// ---------------------------------------------------------------------------
// Invoices
// ---------------------------------------------------------------------------

/**
 * An issued invoice, keyed on the invoice, the recipient and the approval.
 *
 * The same three-part shape as a certificate, and for the same reason: this
 * key is also the provider's idempotency key, so a **retry** of one intent
 * must keep it and a **re-approval** to a corrected address must not.
 *
 * An invoice has no version component because an issued invoice is never
 * reissued — correcting one is a void and a new invoice, which has its own
 * id and therefore its own keys.
 */
export function invoiceKey(
  invoiceId: string,
  recipient: OutboxRecipient,
  approval = 1,
): string {
  return `${OUTBOX_KINDS.invoice}:${invoiceId}:${recipient}:${approval}`;
}

/** One row per recipient the administrator actually chose. */
export function invoiceRows(input: {
  /**
   * Required. V2.8 issues per-job invoices only, and the worker needs the job
   * to describe the property the invoice is for. A consolidated invoice, when
   * it exists, will need a row shape that does not name one.
   */
  jobId: string;
  invoiceId: string;
  recipients: readonly {
    recipient: OutboxRecipient;
    address: string;
    /** 1 for the first approval, higher for a re-approval. */
    approval?: number;
  }[];
}): OutboxRow[] {
  return input.recipients.map(({ recipient, address, approval }) => ({
    jobId: input.jobId,
    kind: OUTBOX_KINDS.invoice,
    recipient,
    recipientAddress: address,
    idempotencyKey: invoiceKey(input.invoiceId, recipient, approval ?? 1),
  }));
}

/** The invoice a key was written for, or null if it names none. */
export function invoiceFromKey(key: string): string | null {
  const parts = key.split(":");
  // kind : invoiceId : recipient : approval
  if (parts.length !== 4 || parts[0] !== OUTBOX_KINDS.invoice) return null;
  return parts[1] || null;
}

/**
 * Which approval an invoice key belongs to, so the next one can be numbered.
 *
 * Separate from `approvalFromKey` rather than generalised, because that
 * function guards on the certificate kind and widening it would let a key of
 * one kind be read as the other — which is how a certificate's provider key
 * and an invoice's could collide.
 */
export function invoiceApprovalFromKey(key: string): number | null {
  const parts = key.split(":");
  if (parts.length !== 4 || parts[0] !== OUTBOX_KINDS.invoice) return null;
  const approval = Number.parseInt(parts[3], 10);
  return Number.isInteger(approval) && approval > 0 ? approval : null;
}

/** One receipt per payment. The key is also the provider's idempotency key. */
export function invoiceReceiptRow(input: {
  jobId: string;
  paymentId: string;
  address: string;
}): OutboxRow {
  return {
    jobId: input.jobId,
    kind: OUTBOX_KINDS.invoiceReceipt,
    recipient: "customer",
    recipientAddress: input.address,
    idempotencyKey: `${OUTBOX_KINDS.invoiceReceipt}:${input.paymentId}:customer:1`,
  };
}

/** One row per configured reminder, numbered from 1. */
export function invoiceReminderRow(input: {
  jobId: string;
  invoiceId: string;
  sequence: number;
  address: string;
}): OutboxRow {
  return {
    jobId: input.jobId,
    kind: OUTBOX_KINDS.invoiceReminder,
    recipient: "customer",
    recipientAddress: input.address,
    idempotencyKey: `${OUTBOX_KINDS.invoiceReminder}:${input.invoiceId}:customer:${input.sequence}`,
  };
}

/** The invoice a reminder key was written for. */
export function invoiceReminderFromKey(key: string): string | null {
  const parts = key.split(":");
  if (parts.length !== 4 || parts[0] !== OUTBOX_KINDS.invoiceReminder) return null;
  return parts[1] || null;
}

/** The payment a receipt key was written for. */
export function invoiceReceiptFromKey(key: string): string | null {
  const parts = key.split(":");
  if (parts.length !== 4 || parts[0] !== OUTBOX_KINDS.invoiceReceipt) return null;
  return parts[1] || null;
}

// ---------------------------------------------------------------------------
// Account access
// ---------------------------------------------------------------------------

/**
 * An invitation or a reset, keyed on the moment it was raised.
 *
 * Two of either for one account are a legitimate thing to want — the first was
 * never opened, the address was mistyped, somebody asked again — so the key
 * must not collapse them. What decides whether a second one is warranted is
 * the resend control and the rate limit, not a unique index.
 */
export function accountAccessKey(
  kind: OutboxKind,
  userId: string,
  issuedAt: Date,
): string {
  return `${kind}:${userId}:${issuedAt.toISOString()}`;
}

/**
 * The single row for an invitation or a reset.
 *
 * **No address is frozen onto it.** The recipient is resolved at send time
 * from the account itself, which is the only address an account credential may
 * ever go to — freezing one would mean a row could outlive a corrected email
 * and send a working link somewhere the account no longer is.
 */
export function accountAccessRow(input: {
  userId: string;
  kind: OutboxKind;
  issuedAt: Date;
}): OutboxRow {
  return {
    jobId: null,
    appUserId: input.userId,
    kind: input.kind,
    recipient: "account",
    idempotencyKey: accountAccessKey(input.kind, input.userId, input.issuedAt),
  };
}
