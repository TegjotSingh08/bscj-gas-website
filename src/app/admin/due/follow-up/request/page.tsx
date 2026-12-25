import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { BatchRequestForm } from "@/app/(portal)/portal/compliance/request/BatchRequestForm";
import { CouldNotRead, Empty, OpsHeader } from "@/components/ops/ui";
import { requireAdmin, requireCapability } from "@/lib/auth/session";
import { invoicePayerFor } from "@/lib/billing/invoice-payer";
import { MAX_APPLIANCES } from "@/lib/booking/pricing";
import { BATCH_LIMIT, isBatchKey, parseSelection } from "@/lib/jobs/batch-request";
import { batchQuotes, batchToday, loadBatchRows } from "@/lib/jobs/batch-service";
import { activeAgency } from "@/lib/renewal-followup/queue";
import { AdminNav } from "../../../AdminNav";
import { requestForAgencyAction } from "./actions";

export const metadata: Metadata = { title: "Request work for an agency", robots: { index: false, follow: false, nocache: true } };
export const dynamic = "force-dynamic";
/** The same room to finish as the agency's own page. */
export const maxDuration = 60;

/** The agency's own review page, seen by the office. Nothing is made until it is confirmed there. */
export default async function RequestForAgencyPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireAdmin();
  requireCapability(session, "job:create");
  const query = await searchParams;
  const ids = parseSelection(query.p);
  const agency = await activeAgency(query.org);
  const withinLimit = ids.length > 0 && ids.length <= BATCH_LIMIT;

  if (agency && withinLimit && !isBatchKey(query.k)) {
    const next = new URLSearchParams([["org", agency.id], ...ids.map((id) => ["p", id])]);
    next.set("k", randomUUID());
    redirect(`/admin/due/follow-up/request?${next}`);
  }

  const backHref = agency ? `/admin/due/follow-up?org=${agency.id}` : "/admin/due/follow-up";
  const [rows, quotes, invoicePayer] =
    agency && withinLimit ? await Promise.all([loadBatchRows(agency.id, ids), batchQuotes(agency.id), invoicePayerFor(agency.id)]) : [[], [], "landlord" as const];

  return (
    <>
      <AdminNav userName={session.user.name} current="due" />
      <main className="mx-auto max-w-4xl px-4 pb-16 pt-6 sm:px-6 lg:pt-8">
        <Link href={backHref} className="ops-link inline-flex min-h-11 items-center text-sm">Renewal follow-up</Link>
        <OpsHeader
          title={agency ? `Request work for ${agency.name}` : "Request work for an agency"}
          intro="Confirming does two things at once: it creates the jobs, and it queues a link for each tenant shown below as being sent one. Nothing happens until you press the button at the bottom."
        />
        {!agency ? (
          <div className="mt-6"><Empty>That agency was not found, or is switched off.</Empty></div>
        ) : !withinLimit ? (
          <div className="mt-6"><Empty>{ids.length === 0 ? "Choose one or more properties first." : `You chose ${ids.length} properties. The most in one request is ${BATCH_LIMIT}.`}</Empty></div>
        ) : rows === null ? (
          <div className="mt-6"><CouldNotRead what="These properties" /></div>
        ) : rows.length === 0 ? (
          <div className="mt-6"><Empty>None of the properties you chose belong to this agency.</Empty></div>
        ) : (
          <>
            {ids.length > rows.length && <p role="status" className="mt-6 font-semibold">{ids.length - rows.length} of the properties you chose could not be found for this agency, so they are not shown.</p>}
            <BatchRequestForm
              key={String(query.k)}
              batchKey={String(query.k)}
              rows={rows}
              quotes={quotes}
              maxAppliances={MAX_APPLIANCES}
              today={batchToday()}
              invoicePayer={invoicePayer}
              agencyName={agency.name}
              office={{ organisationId: agency.id, action: requestForAgencyAction, backHref }}
            />
          </>
        )}
      </main>
    </>
  );
}
