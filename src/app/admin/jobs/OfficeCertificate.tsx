import Link from "next/link";

import type { OfficeRecord } from "@/lib/documents/draft-gaps";

/**
 * Where the office copies a paper certificate into the form.
 *
 * It is the same form and the same record the engineer uses on their phone. The office
 * fills it in; the engineer who did the inspection reads it and signs; the office releases it.
 */
export function OfficeCertificate({ jobId, happened, state, sentBack, engineerName }: { jobId: string; happened: boolean; state: OfficeRecord | null; sentBack: boolean; engineerName: string | null }) {
  const who = engineerName ?? "the engineer";
  if (!happened) return <p className="mt-2 text-sm text-navy-700">The form opens once the visit has started or been recorded as finished. You or {who} can fill it in.</p>;
  if (state === "sent") return null;
  const ready = state === "to_sign" && !sentBack;
  return (
    <div className="mt-2" data-testid="office-certificate">
      <p className="text-sm leading-relaxed text-navy-700">
        {ready
          ? `Filled in, and ready for ${who} to sign. It is on their phone under Certificates. Once they sign and send it, it comes back here for you to release.`
          : sentBack
            ? `You or ${who} can correct it. ${engineerName ?? "The engineer"} then signs it again and sends it back.`
            : `Copy it from the paper certificate, or leave it to ${who}. Addresses, dates and the engineer’s details are filled in already. ${engineerName ?? "The engineer"} signs it at the end, and it comes back here for you to release.`}
      </p>
      <Link href={`/engineer/jobs/${jobId}/record`} className="ops-button mt-3" data-variant={ready ? undefined : "primary"}>
        {ready ? "Look at it or change it" : sentBack ? "Correct the certificate" : state === "started" ? "Carry on with the certificate" : "Fill in the certificate"}
      </Link>
    </div>
  );
}
