import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { LinkButton } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { requireAgent } from "@/lib/auth/session";
import { invoicePayerFor } from "@/lib/billing/invoice-payer";
import { MAX_APPLIANCES } from "@/lib/booking/pricing";
import { business } from "@/lib/business";
import { BATCH_LIMIT, isBatchKey, parseSelection } from "@/lib/jobs/batch-request";
import { batchQuotes, batchToday, loadBatchRows } from "@/lib/jobs/batch-service";
import { PortalNav } from "../../PortalNav";
import { BatchRequestForm } from "./BatchRequestForm";

export const metadata: Metadata = {
  title: "Request work",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";
/** A full batch is worked through one property at a time; this leaves it room to finish. */
export const maxDuration = 60;

/**
 * Reviewing a request for several properties before anything is booked.
 *
 * The chosen ids arrive in the address and are only ever the subject of a check:
 * they are read under the signed-in agency's organisation, so somebody else's id
 * is counted as not found, exactly like one that never existed.
 *
 * The submission key is put in the address too, once. Reloading the page, or
 * coming back to it, is then the same request rather than a new one.
 */
export default async function RequestWorkPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user, organisationId, organisationName } = await requireAgent();
  const query = await searchParams;
  const ids = parseSelection(query.p);
  const withinLimit = ids.length > 0 && ids.length <= BATCH_LIMIT;

  if (withinLimit && !isBatchKey(query.k)) {
    const next = new URLSearchParams(ids.map((id) => ["p", id]));
    next.set("k", randomUUID());
    redirect(`/portal/compliance/request?${next}`);
  }

  const [rows, quotes, invoicePayer] = withinLimit
    ? await Promise.all([loadBatchRows(organisationId, ids), batchQuotes(organisationId), invoicePayerFor(organisationId)])
    : [null, [], "landlord" as const];
  const missing = rows ? ids.length - rows.length : 0;

  return (
    <>
      <PortalNav organisationName={organisationName} userName={user.name} current="renewals" />
      <main id="portal-main" tabIndex={-1} className="focus:outline-none mx-auto max-w-4xl px-4 pb-24 pt-6 sm:px-8 sm:pt-10">
        <Link href="/portal/compliance" className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-navy-700 hover:text-navy-900">
          <Icon name="back" className="h-4 w-4" />
          Renewals
        </Link>
        <h1 className="mt-1 text-3xl font-black tracking-tight text-navy-900 sm:text-4xl">Request work</h1>
        <p className="mt-2 text-base text-navy-700">
          These are requests, not appointments. BSCJ contacts each tenant to agree a time. Up to {BATCH_LIMIT} properties at a time.
        </p>

        {ids.length === 0 ? (
          <Stop>Choose one or more properties first.</Stop>
        ) : !withinLimit ? (
          <Stop>
            You chose {ids.length} properties. The most in one request is {BATCH_LIMIT}. Please choose fewer, then send the rest as a second request.
          </Stop>
        ) : rows === null ? (
          <Stop>We could not load these properties just now. Please try again, or call {business.phoneDisplay}.</Stop>
        ) : rows.length === 0 ? (
          <Stop>None of the properties you chose were found in your portfolio.</Stop>
        ) : (
          <>
            {missing > 0 && (
              <p role="status" className="mt-6 rounded-xl border border-navy-200 bg-navy-50 px-4 py-3 text-sm font-semibold text-navy-900">
                {missing} of the properties you chose {missing === 1 ? "was" : "were"} not found in your portfolio, so {missing === 1 ? "it is" : "they are"} not shown.
              </p>
            )}
            <BatchRequestForm
              key={String(query.k)}
              batchKey={String(query.k)}
              rows={rows}
              quotes={quotes}
              maxAppliances={MAX_APPLIANCES}
              today={batchToday()}
              invoicePayer={invoicePayer}
              agencyName={organisationName}
            />
          </>
        )}
      </main>
    </>
  );
}

function Stop({ children }: { children: React.ReactNode }) {
  return (
    <div role="alert" className="mt-6 rounded-3xl bg-white p-6 shadow-card ring-1 ring-navy-900/5">
      <p className="text-base font-semibold text-navy-900">{children}</p>
      <div className="mt-4 flex flex-wrap gap-3">
        <LinkButton href="/portal/compliance" variant="primary">Choose from renewals</LinkButton>
        <LinkButton href="/portal/portfolio">Choose from portfolio</LinkButton>
      </div>
    </div>
  );
}
