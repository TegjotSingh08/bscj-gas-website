import Link from "next/link";

import { Badge, type Tone } from "@/components/ops/ui";
import { STAGE_LABELS, type CertificateStage } from "@/lib/documents/certificate-stage";
import type { OpenCertificate } from "@/lib/documents/engineer-certificates";
import { addressOf, shortDay, Whose } from "./Visits";

const TONES: Record<CertificateStage, Tone> = { sent_back: "bad", to_write: "warn", draft: "info", to_sign: "warn", with_office: "neutral", issued: "good" };
const ACTION: Record<OpenCertificate["stage"], string> = { sent_back: "Correct it", to_write: "Fill it in", draft: "Carry on", to_sign: "Read and sign", with_office: "Open the job" };

/**
 * One unfinished record. The form opens for the engineer whose visit it is, and for the
 * office, which copies paper certificates into it; a lead looking at somebody else's gets the job.
 */
export function CertificateRow({ record, userId, office = false, lead = false }: { record: OpenCertificate; userId: string; office?: boolean; /** May read it and release it. */ lead?: boolean }) {
  const mine = record.assignedEngineerId === userId;
  const form = (mine || office) && record.stage !== "with_office";
  const waiting = record.waitingDocumentId !== null;
  // Nobody signs for the engineer from the office, so the office only looks at one that is ready.
  const signElsewhere = office && !mine && record.stage === "to_sign";
  const releasable = waiting && (office || lead);
  const job = office ? `/admin/jobs/${record.jobId}` : `/engineer/jobs/${record.jobId}${releasable ? "#release" : ""}`;
  return (
    <div className="ops-panel p-4 text-sm">
      <div className={`flex ${waiting ? "flex-wrap" : ""} items-start justify-between gap-x-4 gap-y-3`}>
        <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <p className="font-bold">{addressOf(record)}, <span className="whitespace-nowrap">{record.postcode}</span></p>
          <p className="ops-muted flex flex-wrap gap-x-2">
            {record.appointmentStart && <span>{shortDay(record.appointmentStart)}</span>}
            <span className="whitespace-nowrap">{record.reference}</span>
          </p>
          <p className="mt-1.5 flex flex-wrap gap-2">
            <Badge tone={releasable ? "warn" : TONES[record.stage]}>{releasable ? "Ready to release" : STAGE_LABELS[record.stage]}</Badge>
            <Whose job={record} userId={userId} />
          </p>
          {record.stage === "sent_back" && record.returnReason && <p className="mt-2 whitespace-pre-wrap">The office says: {record.returnReason}</p>}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {record.waitingDocumentId && (
            <a href={`/api/documents/${record.waitingDocumentId}`} target="_blank" rel="noopener" className="ops-button">See the PDF</a>
          )}
          <Link href={form ? `/engineer/jobs/${record.jobId}/record` : job} className="ops-button" data-variant={(form && !signElsewhere) || releasable ? "primary" : undefined}>
            {signElsewhere ? "Open it" : form ? ACTION[record.stage] : releasable ? (office ? "Release it" : "Check and release") : "Open the job"}
          </Link>
        </div>
      </div>
    </div>
  );
}
