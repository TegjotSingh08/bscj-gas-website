import Link from "next/link";

import { Badge, type Tone } from "@/components/ops/ui";
import { STAGE_LABELS, type CertificateStage } from "@/lib/documents/certificate-stage";
import type { OpenCertificate } from "@/lib/documents/engineer-certificates";
import { addressOf, shortDay, Whose } from "./Visits";

const TONES: Record<CertificateStage, Tone> = { sent_back: "bad", to_write: "warn", draft: "info", with_office: "neutral", issued: "good" };
const ACTION: Record<OpenCertificate["stage"], string> = { sent_back: "Correct it", to_write: "Fill it in", draft: "Carry on", with_office: "Open the job" };

/** One unfinished record. The form opens only for the engineer whose visit it is; anybody else gets the job. */
export function CertificateRow({ record, userId }: { record: OpenCertificate; userId: string }) {
  const mine = record.assignedEngineerId === userId;
  const form = mine && record.stage !== "with_office";
  return (
    <div className="ops-panel p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <p className="font-bold">{addressOf(record)}, {record.postcode}</p>
          <p className="ops-muted">{[record.appointmentStart && shortDay(record.appointmentStart), record.reference].filter(Boolean).join(" · ")}</p>
          <p className="mt-1.5 flex flex-wrap gap-2">
            <Badge tone={TONES[record.stage]}>{STAGE_LABELS[record.stage]}</Badge>
            <Whose job={record} userId={userId} />
          </p>
          {record.stage === "sent_back" && record.returnReason && <p className="mt-2 whitespace-pre-wrap">The office says: {record.returnReason}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {record.waitingDocumentId && (
            <a href={`/api/documents/${record.waitingDocumentId}`} target="_blank" rel="noopener" className="ops-button">See the PDF</a>
          )}
          <Link href={form ? `/engineer/jobs/${record.jobId}/record` : `/engineer/jobs/${record.jobId}`} className="ops-button" data-variant={form ? "primary" : undefined}>
            {form ? ACTION[record.stage] : "Open the job"}
          </Link>
        </div>
      </div>
    </div>
  );
}
