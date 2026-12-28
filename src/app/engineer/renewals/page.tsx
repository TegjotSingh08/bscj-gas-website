import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Badge, CouldNotRead, Empty, OpsHeader, type Tone } from "@/components/ops/ui";
import { STATUS_LABELS } from "@/components/jobs/JobLabels";
import { requireEngineer } from "@/lib/auth/session";
import { bookingConfig } from "@/lib/booking/config";
import { productFor } from "@/lib/booking/products";
import { isoDateInZone } from "@/lib/booking/time";
import { listDueWork, type DueBucket } from "@/lib/compliance/due-work";
import { isoToUk } from "@/lib/documents/certificate-editor";
import { engineerView } from "@/lib/engineers/lead";
import { EngineerNav } from "../EngineerNav";
import { addressOf } from "../Visits";

export const metadata: Metadata = {
  title: "Renewals due",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

const BUCKETS: Record<DueBucket, { label: string; tone: Tone }> = {
  overdue: { label: "Overdue", tone: "bad" },
  in_range: { label: "Due in the next 60 days", tone: "warn" },
  later: { label: "Later", tone: "neutral" },
  unknown: { label: "No date on file", tone: "neutral" },
};

/** What is due next, for a lead engineer. The office's own list, to read: nobody is contacted from here. */
export default async function EngineerRenewalsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireEngineer();
  const { lead } = await engineerView(session);
  if (!lead) notFound();

  const asked = (await searchParams).page;
  const page = Math.max(0, Math.min(1000, Number.parseInt(typeof asked === "string" ? asked : "1", 10) - 1 || 0));
  const now = new Date();
  const today = isoDateInZone(now, bookingConfig.timeZone);
  const due = await listDueWork({ today, range: { from: today, to: isoDateInZone(new Date(now.getTime() + 60 * 86_400_000), bookingConfig.timeZone) }, includeLater: true, page });

  return (
    <>
      <EngineerNav user={session.user} lead={lead} current="renewals" />
      <main className="mx-auto max-w-4xl px-4 pb-10 pt-6 sm:px-6 lg:pt-8">
        <OpsHeader title="Renewals due" intro="Which properties need their next certificate, soonest first. The office contacts the customer." />
        <div className="mt-5 grid gap-2">
          {due === null ? <CouldNotRead what="Renewals" /> : due.rows.length === 0 ? <Empty>No renewals on file yet. One appears each time a certificate is issued.</Empty> : due.rows.map((row) => (
            <article key={row.key} className="ops-panel p-4 text-sm [overflow-wrap:anywhere]">
              <p className="font-bold">{addressOf(row)}, {row.postcode}</p>
              <p className="ops-muted">{[row.landlordName, row.organisationName, row.productId && productFor(row.productId).subjectName].filter(Boolean).join(" · ")}</p>
              <p className="mt-1.5 flex flex-wrap items-center gap-2">
                <Badge tone={BUCKETS[row.bucket].tone}>{BUCKETS[row.bucket].label}</Badge>
                {row.dueDate && <span>Due {isoToUk(row.dueDate)}</span>}
              </p>
              {row.jobs.map((job) => <p key={job.id} className="mt-1"><Link href={`/engineer/jobs/${job.id}`} className="ops-link">{job.reference}</Link>, {STATUS_LABELS[job.status].toLowerCase()}</p>)}
            </article>
          ))}
        </div>
        {due && due.totalPages > 1 && (
          <nav aria-label="Pages" className="mt-4 flex items-center gap-3 text-sm">
            {page > 0 && <Link href={`/engineer/renewals?page=${page}`} className="ops-button">Earlier page</Link>}
            <span>Page {page + 1} of {due.totalPages}</span>
            {page + 1 < due.totalPages && <Link href={`/engineer/renewals?page=${page + 2}`} className="ops-button">Next page</Link>}
          </nav>
        )}
      </main>
    </>
  );
}
