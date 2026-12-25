import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AdminNav } from "@/app/admin/AdminNav";
import { Badge, CouldNotRead, OpsHeader, OpsPanel } from "@/components/ops/ui";
import { requireAdmin } from "@/lib/auth/session";
import { productList } from "@/lib/booking/products";
import { formatPence } from "@/lib/invoices/model";
import { pricesFromStart, readAgencyPricing, type AgencyPricing, type AgreementView } from "@/lib/pricing/agreement-admin";
import { aboveListWarning, describeDates, describeEffect, extraApplianceRule, longDate } from "@/lib/pricing/agreement-model";
import { listPricePence } from "@/lib/pricing/resolve";
import { coversEveryVolume, describeTier } from "@/lib/pricing/tiers";
import { Activate, DeleteDraft, LastDay, StopNow } from "../PriceControls";

export const metadata: Metadata = {
  title: "Price agreement",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

/**
 * One agreement. For a draft this is the check before it goes live: what each
 * service will cost and what it costs now, from the resolver a job uses, then a
 * box to tick. Once it has been active its prices can only be read.
 */
export default async function AgreementPage({ params }: { params: Promise<{ id: string; agreementId: string }> }) {
  const { user } = await requireAdmin();
  const { id, agreementId } = await params;
  const pricing = await readAgencyPricing(id);
  if (pricing === "not_found") notFound();
  const agreement = pricing?.agreements.find((a) => a.id === agreementId);
  if (pricing && !agreement) notFound();
  const base = `/admin/organisations/${id}/prices`;

  return (
    <>
      <AdminNav userName={user.name} current="organisations" />
      <main className="mx-auto max-w-3xl px-4 pb-16 pt-6 sm:px-6 lg:pt-8">
        <Link href={base} className="ops-link inline-flex min-h-11 items-center text-sm">Back to prices</Link>
        {pricing && agreement ? (
          <>
            <OpsHeader title={agreement.name} intro={<>{pricing.organisationName}. {describeDates(agreement, pricing.today)}</>} />
            <div className="mt-6 grid gap-4">
              {agreement.state === "draft" && <Effect organisationId={id} pricing={pricing} agreement={agreement} />}
              <Prices agreement={agreement} />
              {(agreement.state === "current" || agreement.state === "future") && (
                <OpsPanel id="end" title={agreement.state === "current" ? "End this agreement" : "Change when it ends, or cancel it"} note="Its prices cannot be edited, because jobs may refer to them. To change a price, end this one and make a new agreement.">
                  <div className="grid gap-6">
                    <LastDay organisationId={id} agreementId={agreement.id} min={agreement.effectiveFrom > pricing.today ? agreement.effectiveFrom : pricing.today} max={agreement.effectiveTo ?? undefined} />
                    <StopNow organisationId={id} agreementId={agreement.id} started={agreement.state === "current"} />
                  </div>
                </OpsPanel>
              )}
              {agreement.notes && <OpsPanel id="note" title="Note"><p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{agreement.notes}</p></OpsPanel>}
            </div>
          </>
        ) : (
          <div className="mt-6"><CouldNotRead what="This agreement" /></div>
        )}
      </main>
    </>
  );
}

function Effect({ organisationId, pricing, agreement }: { organisationId: string; pricing: AgencyPricing; agreement: AgreementView }) {
  const now = new Map(pricing.current.prices.map((p) => [p.productId, p.resolved.unitPricePence]));
  const late = agreement.effectiveFrom < pricing.today;
  return (
    <OpsPanel id="effect" title="What will change">
      <ul className="ops-rule">
        {pricesFromStart(pricing, agreement).map((p) => (
          <li key={p.productId} className="py-3 text-sm" data-product={p.productId}>
            <p className="font-bold">{p.name}</p>
            <p className="mt-1 text-base">{describeEffect(agreement.effectiveFrom, p, now.get(p.productId)!, pricing.today)}</p>
            {agreement.lines.filter((l) => l.productId === p.productId).map((l) => aboveListWarning(l)).filter((w) => w !== null).map((warning) => (
              <p key={warning} className="mt-2"><Badge tone="warn">Check this</Badge> {warning}</p>
            ))}
          </li>
        ))}
      </ul>
      <p className="ops-muted mt-2 text-sm">
        &quot;New jobs&quot; means jobs this agency books on or after that day, whenever the visit is. Jobs already booked keep their price.
        {agreement.effectiveTo && <> After {longDate(agreement.effectiveTo)}, new jobs go back to the list price unless another agreement starts.</>}
      </p>
      <div className="mt-4 grid gap-4">
        {late ? (
          <p role="status" className="ops-inset px-4 py-3 text-sm font-semibold">The start date has passed. Change it to today or later before making these prices active.</p>
        ) : (
          <Activate organisationId={organisationId} agreementId={agreement.id} version={agreement.version} />
        )}
        <div className="flex flex-wrap items-start gap-2">
          <Link href={`/admin/organisations/${organisationId}/prices/${agreement.id}/edit`} className="ops-button mt-2">Change this draft</Link>
          <DeleteDraft organisationId={organisationId} agreementId={agreement.id} />
        </div>
      </div>
    </OpsPanel>
  );
}

function Prices({ agreement }: { agreement: AgreementView }) {
  return (
    <OpsPanel id="prices" title="Prices in this agreement" note="Any appliance charge is the standard one, added to the agreed price. An agreement never changes it.">
      <ul className="ops-rule">
        {productList.map((product) => {
          const lines = agreement.lines.filter((l) => l.productId === product.id);
          const banded = lines.some((l) => !coversEveryVolume({ minJobs: l.tierMinJobs, maxJobs: l.tierMaxJobs }));
          return (
            <li key={product.id} className="py-3 text-sm">
              <p className="font-bold">{product.name}</p>
              {lines.length === 0 && <p>Not in this agreement. List price, {formatPence(listPricePence(product.id))}.</p>}
              {lines.map((l) => (
                <p key={l.id} className="mt-1">
                  <strong>{formatPence(l.unitPricePence)}</strong>{" "}
                  {banded ? `with ${describeTier({ minJobs: l.tierMinJobs, maxJobs: l.tierMaxJobs })} committed for the month` : "a job, however many are booked"}
                </p>
              ))}
              {banded && <p className="mt-1">List price, {formatPence(listPricePence(product.id))}, with no commitment recorded or one outside these bands.</p>}
              <p className="ops-muted mt-1">{extraApplianceRule(product.id)}</p>
            </li>
          );
        })}
      </ul>
    </OpsPanel>
  );
}
