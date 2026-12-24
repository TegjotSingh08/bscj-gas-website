import { STATUS_LABELS } from "@/components/jobs/JobLabels";
import type { JobLifecycleStatus } from "@/lib/jobs/lifecycle";
import { Badge, type Tone } from "./ui";

const TONES: Readonly<Record<JobLifecycleStatus, Tone>> = {
  draft: "neutral",
  tenant_outreach: "neutral",
  awaiting_tenant: "neutral",
  awaiting_scheduling: "warn",
  scheduled: "info",
  engineer_assigned: "info",
  in_progress: "info",
  remedial_required: "warn",
  completed: "good",
  cancelled: "neutral",
};

/** Where the visit has got to. Says nothing about the certificate, the invoice or the money. */
export function StatusBadge({ status }: { status: JobLifecycleStatus }) {
  return <Badge tone={TONES[status]}>{STATUS_LABELS[status]}</Badge>;
}
