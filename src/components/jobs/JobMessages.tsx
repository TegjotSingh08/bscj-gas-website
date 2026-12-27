import { reason } from "@/lib/notifications/reason-text";
import { bookingConfig } from "@/lib/booking/config";
import type { JobNotification } from "@/lib/notifications/outbox";

/** The kind as stored, like the literals in `label` below. */
const CANCELLATION = "tenant-appointment-cancelled";

/**
 * Every message this job has queued, and what became of it.
 *
 * The wording is the point. `sent` in the database means **the provider
 * accepted it** — nothing in this system knows whether it arrived, was opened
 * or went to spam — so this never says "delivered", and a queued message is
 * never described as sent.
 *
 * No address appears here, and no token: an invitation's link exists in the
 * message body and nowhere else.
 */
export function JobMessages({
  notifications,
  jobReference,
  children,
}: {
  notifications: JobNotification[];
  /** Quoted in the recovery note when a tenant has no address. */
  jobReference?: string;
  /** The resend control, when the viewer is allowed one. */
  children?: React.ReactNode;
}) {
  return (
    <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
      <h2 className="text-sm font-extrabold text-navy-900">Messages</h2>

      {notifications.length === 0 ? (
        <p className="mt-2 text-sm text-navy-600">Nothing has been queued.</p>
      ) : (
        <ul className="mt-3 grid gap-2">
          {notifications.map((n) => (
            <li
              key={`${n.kind}-${n.recipient}-${n.createdAt.toISOString()}`}
              className="border-b border-navy-100 pb-2 text-sm last:border-0 last:pb-0"
            >
              <p className="font-semibold text-navy-900">
                {label(n.kind)} → {who(n.recipient)}
              </p>
              <p className={n.state === "failed" ? "text-flame-700" : "text-navy-700"}>
                {describe(n)}
              </p>
              {n.recipient === "tenant" &&
                n.lastError === "tenant_replaced" &&
                (n.state === "pending" || n.state === "failed") && (
                  <p className="mt-1 rounded-lg bg-navy-50 px-3 py-2 text-xs text-navy-800">
                    <strong>What to do.</strong> The agency has recorded a different
                    tenant for this property but has not given them this job.
                    Nothing is sent to the person who left. Ask the agency to open the
                    job and choose &ldquo;Use the current tenant for this job&rdquo;, or to cancel it
                    {n.state === "failed"
                      ? "; after that use “Send the tenant their link again”."
                      : "; a message still queued then goes to the new tenant by itself."}
                  </p>
                )}
              {n.kind === CANCELLATION &&
                (n.state === "failed" ||
                  (n.state === "pending" && n.lastError !== null) ||
                  (n.state === "cancelled" && n.lastError === "cancelled_time_passed")) && (
                  <p className="mt-1 rounded-lg bg-navy-50 px-3 py-2 text-xs text-navy-800">
                    <strong>What to do.</strong> Ring the {who(n.recipient)}: they may still be
                    expecting the cancelled visit.
                    {n.state === "failed" ? " Failed messages can be sent again from Reconciliation." : ""}
                  </p>
                )}
              {n.recipient === "tenant" &&
                n.kind !== CANCELLATION &&
                n.lastError === "tenant_email_missing" &&
                (n.state === "pending" || n.state === "failed") && (
                  <p className="mt-1 rounded-lg bg-navy-50 px-3 py-2 text-xs text-navy-800">
                    <strong>What to do.</strong> Ask the agency to add the
                    tenant&rsquo;s email on the property (Change tenant).{" "}
                    {n.state === "pending"
                      ? "While this message is still queued it is sent by itself once an address exists."
                      : "This one has stopped trying; once an address exists use “Send the tenant their link again”."}{" "}
                    Until then the tenant can book at <code>/schedule</code>
                    {jobReference ? (
                      <>
                        {" "}
                        with reference <strong>{jobReference}</strong>
                      </>
                    ) : null}{" "}
                    and the property postcode. Nothing has been sent to them.
                  </p>
                )}
            </li>
          ))}
        </ul>
      )}

      {children}
    </section>
  );
}

function label(kind: string): string {
  if (kind === "tenant-scheduling-invitation") return "Invitation to book";
  if (kind === "tenant-appointment-confirmation") return "Appointment confirmation";
  if (kind === CANCELLATION) return "Appointment cancellation";
  if (kind === "agency-approval-needed") return "Further work to answer";
  if (kind === "agency-access-needed") return "Help needed to arrange the visit";
  if (kind === "agency-visit-cancelled") return "Visit cancelled";
  if (kind === "tenant-request-received") return "New request alert";
  if (kind === "tenant-request-accepted") return "Landlord told we are contacting the tenant";
  if (kind === "landlord-appointment-booked") return "Landlord told the time";
  if (kind === "late-booking-exception") return "Late-booking alert";
  if (kind === "certificate-release") return "Gas safety record email";
  if (kind === "invoice-issue") return "Invoice email";
  return kind;
}

function who(recipient: string): string {
  if (recipient === "tenant") return "tenant";
  if (recipient === "agent") return "agency";
  if (recipient === "bscj") return "BSCJ";
  if (recipient === "customer") return "customer";
  return recipient;
}

/** Reasons a text cannot go, each fixed by a person rather than by trying again. */
const SMS_NAMED = [
  "sms_not_enabled",
  "sms_permission_missing",
  "tenant_mobile_missing",
  "tenant_mobile_invalid",
  "tenant_office_contact",
  "tenant_prefers_text",
  "sms_outcome_unknown",
  "sms_undelivered",
  "sms_rejected",
];

/**
 * Never says "delivered" for an email.
 *
 * A provider accepting a message is the furthest thing this system knows.
 */
function describe(n: JobNotification): string {
  if (n.channel === "sms" && n.state === "sent") {
    const at = (d: Date | null | undefined) =>
      d ? d.toLocaleString("en-GB", { timeZone: bookingConfig.timeZone, dateStyle: "medium", timeStyle: "short" }) : null;
    if (n.deliveryStatus === "delivered") return `Text delivered${at(n.deliveredAt) ? ` on ${at(n.deliveredAt)}` : ""}`;
    return `Text accepted by the provider${at(n.sentAt) ? ` on ${at(n.sentAt)}` : ""}; delivery not yet confirmed${n.deliveryStatus ? ` (last report: ${n.deliveryStatus})` : ""}`;
  }

  if (n.state === "sent") {
    const when = n.sentAt
      ? n.sentAt.toLocaleString("en-GB", {
          timeZone: bookingConfig.timeZone,
          dateStyle: "medium",
          timeStyle: "short",
        })
      : null;
    return when
      ? `Accepted by the email provider on ${when}`
      : "Accepted by the email provider";
  }

  if (n.state === "cancelled") {
    return `Stood down — ${reason(n.lastError)}`;
  }

  if (n.state === "failed") {
    return n.lastError?.endsWith("_email_missing") || SMS_NAMED.includes(n.lastError ?? "")
      ? `Not sent — ${reason(n.lastError)}`
      : `Given up after ${n.attempts} attempts — ${reason(n.lastError)}`;
  }

  if (n.lastError?.endsWith("_email_missing") || n.lastError === "tenant_replaced" || SMS_NAMED.includes(n.lastError ?? "")) {
    return `Cannot be sent — ${reason(n.lastError)}`;
  }

  return n.attempts > 0
    ? `Queued, ${n.attempts} attempt${n.attempts === 1 ? "" : "s"} so far — ${reason(n.lastError)}`
    : "Queued, not yet attempted";
}

/** Plain English for the categories the worker records. */
