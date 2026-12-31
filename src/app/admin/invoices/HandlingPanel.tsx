import { businessDateTime } from "@/lib/invoices/dates";
import { formatInvoiceDate } from "@/lib/invoices/model";
import type { InvoiceHandling, Opens } from "@/lib/invoices/handling";

function opened(opens: Opens) {
  if (!opens.last) return "No download recorded.";
  return `Downloaded ${opens.count} ${opens.count === 1 ? "time" : "times"}, last on ${businessDateTime(opens.last)}.`;
}

/** Issued, sent and opened, each said separately. A download is never described as delivery. */
export function HandlingPanel({
  issuedOn,
  handling,
  monthly,
}: {
  issuedOn: string | null;
  handling: InvoiceHandling;
  monthly: boolean;
}) {
  // A copy to somebody else says nothing about whether the payer has it.
  const emails = handling.emails.filter((e) => e.recipient !== "copy");
  const accepted = emails.filter((e) => e.state === "sent");
  const waiting = emails.filter((e) => e.state === "pending");
  const lastAccepted = accepted[accepted.length - 1];

  const sent = lastAccepted
    ? `Accepted by the email service${lastAccepted.sentAt ? ` on ${businessDateTime(lastAccepted.sentAt)}` : ""}${
        lastAccepted.recipientAddress ? ` for ${lastAccepted.recipientAddress}` : ""
      }. That is not confirmation it arrived.`
    : waiting.length > 0
      ? "Queued. Not sent yet."
      : monthly
        ? "No. Monthly invoices are not emailed or reminded by the app."
        : emails.length > 0
          ? "No. An email was prepared and did not go out; see the send history."
          : handling.emails.length > 0
            ? "Only a copy, to somebody else. The payer has not been emailed."
            : "No email has been sent by the app.";

  const rows: [string, string][] = [
    ["Issued", issuedOn ? `Yes, dated ${formatInvoiceDate(issuedOn)}.` : "Yes."],
    ["Sent by the app", sent],
    ["Agency portal", opened(handling.openedByAgency)],
    ["Office", opened(handling.openedByOffice)],
  ];

  return (
    <section data-testid="invoice-handling" className="rounded-2xl border-2 border-navy-200 bg-white p-4">
      <h3 className="text-sm font-extrabold text-navy-900">Issued, sent, downloaded</h3>
      <dl className="mt-2">
        {rows.map(([label, value]) => (
          <div key={label} className="border-b border-navy-100 py-2 last:border-0">
            <dt className="text-xs font-bold uppercase tracking-wide text-navy-600">{label}</dt>
            <dd className="mt-0.5 break-words text-sm text-navy-900">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs text-navy-700">
        A download is not delivery: it does not show anybody was sent the invoice or read it. If you send it yourself,
        the app does not know, so keep your own record.
      </p>
    </section>
  );
}
