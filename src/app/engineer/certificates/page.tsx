import type { Metadata } from "next";
import Link from "next/link";

import { Badge, CouldNotRead, Empty, OpsHeader, OpsPanel } from "@/components/ops/ui";
import { requireEngineer } from "@/lib/auth/session";
import { isoToUk } from "@/lib/documents/certificate-editor";
import type { CertificateStage } from "@/lib/documents/certificate-stage";
import { listIssuedCertificates, listOpenCertificates, type OpenCertificate } from "@/lib/documents/engineer-certificates";
import { engineerView } from "@/lib/engineers/lead";
import { CertificateRow } from "../CertificateRow";
import { EngineerNav } from "../EngineerNav";
import { addressOf } from "../Visits";

export const metadata: Metadata = {
  title: "Certificates",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

const SECTIONS: readonly { stage: CertificateStage; title: string; note: string }[] = [
  { stage: "sent_back", title: "Sent back to correct", note: "The office found something. Correct it, sign it again and send it back." },
  { stage: "to_sign", title: "Ready to sign", note: "Filled in. The engineer who did the inspection reads it, signs it and sends it." },
  { stage: "to_write", title: "To write", note: "The visit has happened and nothing has been written yet." },
  { stage: "draft", title: "Drafts", note: "Part written and saved. Carry on from any phone or computer." },
  { stage: "with_office", title: "With the office", note: "Sent. The office reads each one before it is issued." },
];

/** A lead can finish the job off themselves, so what is waiting to be read comes near the top. */
const LEAD_SECTIONS: typeof SECTIONS = [
  SECTIONS[0]!,
  { stage: "with_office", title: "Ready to release", note: "Signed. Read the PDF, then release it and it is emailed straight away." },
  ...SECTIONS.slice(1, -1),
];

/** Every gas safety record this person may see, by what it is waiting for. */
export default async function EngineerCertificatesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireEngineer();
  const { user } = session;
  const { lead, view } = await engineerView(session);
  const office = user.role === "admin";
  const asked = (await searchParams).q;
  const search = typeof asked === "string" ? asked.trim().slice(0, 80) : "";

  const [open, issued] = await Promise.all([listOpenCertificates(view), listIssuedCertificates(view, search)]);
  const at = (stage: CertificateStage): OpenCertificate[] => open?.filter((record) => record.stage === stage) ?? [];

  return (
    <>
      <EngineerNav user={user} lead={lead} current="certificates" />
      <main className="mx-auto max-w-4xl px-4 pb-10 pt-6 sm:px-6 lg:pt-8">
        <OpsHeader title="Certificates" intro={lead ? "Every gas safety record: what is left to write, and everything issued." : "Your gas safety records: what is left to write, and everything issued."} />

        <div className="mt-5 grid gap-4">
          {open === null ? <CouldNotRead what="Unfinished certificates" /> : open.length === 0 ? (
            <Empty>Nothing is waiting. Start a visit from its job page and its record appears here to fill in.</Empty>
          ) : (
            (lead ? LEAD_SECTIONS : SECTIONS).filter(({ stage }) => at(stage).length > 0).map(({ stage, title, note }) => (
              <OpsPanel key={stage} title={`${title} (${at(stage).length})`} id={`stage-${stage}`} note={note}>
                <ul className="grid gap-2">{at(stage).map((record) => <li key={record.jobId}><CertificateRow record={record} userId={user.id} office={office} lead={lead} /></li>)}</ul>
              </OpsPanel>
            ))
          )}

          <OpsPanel title="Issued" id="issued">
            <form action="/engineer/certificates" className="flex flex-wrap items-end gap-2">
              <label className="min-w-0 flex-1 basis-56 text-sm font-semibold">
                Find a certificate
                <input type="search" name="q" defaultValue={search} placeholder="Address, postcode or number" className="mt-1 block min-h-11 w-full rounded-xl border px-3 text-base" />
              </label>
              <button type="submit" className="ops-button">Search</button>
              {search && <Link href="/engineer/certificates" className="ops-button">Clear</Link>}
            </form>
            <div className="mt-4">
              {issued === null ? <CouldNotRead what="Issued certificates" /> : issued.length === 0 ? <Empty>{search ? `No certificate matches “${search}”.` : "None issued yet."}</Empty> : (
                <ul className="grid gap-2">
                  {issued.map((record) => (
                    <li key={record.id} className="ops-panel flex flex-wrap items-start justify-between gap-x-4 gap-y-3 p-4 text-sm">
                      <div className="min-w-0 [overflow-wrap:anywhere]">
                        <p className="font-bold">{addressOf(record)}, {record.postcode}</p>
                        <p className="ops-muted">{[record.certificateNumber, record.version > 1 && `version ${record.version}`, lead && record.assignedTo].filter(Boolean).join(" · ")}</p>
                        <p className="mt-1">Inspected {isoToUk(record.inspectionDate)}, next due {isoToUk(record.nextDueDate)}</p>
                        <p className="mt-1.5"><Badge tone={record.current ? "good" : "neutral"}>{record.current ? "Current" : "Replaced by a later one"}</Badge></p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {record.documentId && <a href={`/api/documents/${record.documentId}`} target="_blank" rel="noopener" className="ops-button" data-variant="primary">Open the PDF</a>}
                        <Link href={`/engineer/jobs/${record.jobId}`} className="ops-button">Job</Link>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </OpsPanel>
        </div>
      </main>
    </>
  );
}
