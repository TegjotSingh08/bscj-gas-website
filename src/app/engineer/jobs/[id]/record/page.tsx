import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { requireEngineer } from "@/lib/auth/session";
import { getAssignedJob } from "@/lib/jobs/engineer-queries";
import { getJobAccess } from "@/lib/access/service";
import { includesGasSafetyRecord } from "@/lib/booking/products";
import { draftSummaryFor } from "@/lib/documents/certificate-drafts";
import { engineerView } from "@/lib/engineers/lead";
import { EngineerNav } from "../../../EngineerNav";
import { CertificateEditor } from "./CertificateEditor";

export const metadata: Metadata = {
  title: "Gas safety record",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

/**
 * The gas safety record, entered on a phone. Same authorisation as the job page:
 * out of scope, unassigned and non-existent are all a 404. The draft itself is
 * loaded and saved through the existing certificate API, which re-checks.
 */
export default async function RecordPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireEngineer();
  const { user, scope } = session;
  const { id } = await params;
  // The session's own scope, not a lead's wider view: a record is written by the engineer whose visit it is.
  const job = await getAssignedJob(scope, id);
  if (!job || !includesGasSafetyRecord(job.productId)) notFound();

  const office = user.role === "admin" && job.assignedEngineerId !== user.id ? { signer: job.assignedTo } : null;
  // Opened to sign, not to type: when only the signature is missing, start there.
  const written = await draftSummaryFor(session, job.id);
  const access = await getJobAccess(job.id, user.role === "admin" ? { kind: "office" } : { kind: "engineer", userId: user.id });
  const occupancy = access && "occupancy" in access ? (access.occupancy as "occupied" | "vacant" | "unconfirmed") : null;

  const { lead } = await engineerView(session);

  return (
    <>
      <EngineerNav user={user} lead={lead} current="certificates" form />
      <main className="mx-auto max-w-2xl px-4 pb-6">
        <CertificateEditor jobId={job.id} occupancy={occupancy} includesService={job.productId === "cp12-boiler-service"} office={office} canRelease={lead} startAt={written?.readyToSign && !office ? "sign" : "details"} />
      </main>
    </>
  );
}
