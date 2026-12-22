import type { DraftSummary } from "@/lib/documents/draft-summary";

/**
 * Beside the release control: what the record does not say. Two lists, kept
 * apart. What the server would refuse today is "missing under the current rules";
 * other blanks are "not answered", which is not an error and not a pass — the
 * engineer is the one who can say whether it applies. The one blank that stops a
 * release is the landlord's name or address, and the note says so: the rule
 * itself lives in `lib/documents/certificates.ts`.
 */
export function DraftSummaryNote({ summary, filename }: { summary: DraftSummary; filename: string }) {
  if (summary.empty) return null;
  const u = summary.unanswered;
  const landlord = [u.landlordAddress ? "address" : null, u.landlordPostcode ? "postcode" : null].filter(Boolean).join(" and ");
  return (
    <div role="note" aria-label={`Unanswered fields on ${filename}`} className="mt-2 rounded-lg border-2 border-flame-500 bg-white px-3 py-2 text-sm text-navy-900">
      <p className="text-xs font-bold uppercase tracking-wide text-navy-600">About {filename}</p>
      {summary.requiredForSubmission.length > 0 && (
        <div>
          <p className="font-bold">Missing under the current rules</p>
          <p className="mt-1 text-xs text-navy-700">A record submitted before a rule applied can show items here. Nothing on it has been changed.</p>
          <ul className="mt-1 list-disc pl-5">
            {summary.requiredForSubmission.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      )}
      {summary.recorded.length > 0 && (
        <div className={summary.requiredForSubmission.length > 0 ? "mt-3" : undefined}>
          <p className="font-bold">Reasons the engineer recorded</p>
          {summary.recorded.map((r) => (
            <div key={r.row} className="mt-1">
              <p className="font-semibold">
                Appliance {r.row}: {r.title}
              </p>
              {r.notInspected && <p>Not inspected: {r.notInspected}</p>}
              {r.unsafe && <p>Not safe to use: {r.unsafe}</p>}
              {r.safeWithoutInspection && <p className="font-bold">Recorded as safe to use without being inspected.</p>}
            </div>
          ))}
          <p className="mt-1 text-xs text-navy-700">Read these with the defects and warning notice on the PDF. A note does not replace the engineer&apos;s unsafe-situation procedure.</p>
        </div>
      )}
      {(u.appliances.length > 0 || landlord || u.receivedByName) && (
        <div className={summary.requiredForSubmission.length > 0 || summary.recorded.length > 0 ? "mt-3" : undefined}>
          <p className="font-bold">Not answered on the record</p>
          <p className="mt-1 text-xs text-navy-700">
            These are blanks, not errors and not passes: nothing has been assumed or turned into N/A. Whether each one applies is the
            engineer&apos;s call, so raise it with them before you release if it matters.{" "}
            {summary.landlordDetailsMissing
              ? "The missing landlord name or address does stop the release; the other blanks do not."
              : "This does not block the release."}
          </p>
          {u.appliances.map((a) => (
            <div key={a.row} className="mt-2">
              <p className="font-semibold">
                Appliance {a.row}: {a.title}
              </p>
              <p>Readings not entered: {a.readings.join(", ")}.</p>
            </div>
          ))}
          {landlord && (
            <p className="mt-2">
              The landlord&apos;s {landlord} {u.landlordAddress && u.landlordPostcode ? "are" : "is"} blank. The application does not hold
              these for a customer, and the property address is not used in their place. Before release the PDF must show the landlord&apos;s
              name and address, or an explicitly identified agent&apos;s.
            </p>
          )}
          {u.receivedByName && <p className="mt-2">No “received by” name was recorded (nobody may have been present).</p>}
        </div>
      )}
    </div>
  );
}
