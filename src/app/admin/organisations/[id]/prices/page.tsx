import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AdminNav } from "@/app/admin/AdminNav";
import { Badge, CouldNotRead, Empty, OpsHeader, OpsPanel, type Tone } from "@/components/ops/ui";
import { requireAdmin } from "@/lib/auth/session";
import { formatPence } from "@/lib/invoices/model";
import { readAgencyPricing, type AgreementView } from "@/lib/pricing/agreement-admin";
import { commitmentMonths, describeDates, extraApplianceRule, monthName, type AgreementState } from "@/lib/pricing/agreement-model";
import { coversEveryVolume } from "@/lib/pricing/tiers";
import { Commitment } from "./PriceControls";

export const metadata: Metadata = {
  title: "Agreed prices",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

const STATE: Record<AgreementState, { label: string; tone: Tone }> = {
  current: { label: "Applies now", tone: "good" },
  future: { label: "Starts later", tone: "info" },
  draft: { label: "Draft, not in use", tone: "warn" },
  ended: { label: "Ended", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};
const ORDER: AgreementState[] = ["current", "future", "draft", "ended", "cancelled"];

/**
 * What one agency pays, and the agreements behind it.
 *
 * "Today" comes from the resolver a new job uses, not from reading the
 * agreements here, so this page cannot say one price while a job is booked at
 * another.
 */
export default async function AgencyPricesPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireAdmin();
  const { id } = await params;
  const pricing = await readAgencyPricing(id);
  if (pricing === "not_found") notFound();
  const base = `/admin/organisations/${id}/prices`;

  return (
    <>
      <AdminNav userName={user.name} current="organisations" />
      <main className="mx-auto max-w-4xl px-4 pb-16 pt-6 sm:px-6 lg:pt-8">
        <Link href={`/admin/organisations/${id}`} className="ops-link inline-flex min-h-11 items-center text-sm">Back to agency</Link>
        <OpsHeader
          title={pricing ? `Prices for ${pricing.organisationName}` : "Agreed prices"}
          intro="A job's price is fixed on the day the agency books it. Nothing on this page changes a job already booked."
          actions={pricing && <Link href={`${base}/new`} className="ops-button" data-variant="primary">New agreement</Link>}
        />
        {!pricing ? (
          <div className="mt-6"><CouldNotRead what="This agency's prices" /></div>
        ) : (
          <div className="mt-6 grid gap-4">
            <OpsPanel id="today" title="What a new job costs today">
              <ul className="ops-rule">
                {pricing.current.prices.map((p) => (
                  <li key={p.productId} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-3" data-product={p.productId}>
                    <div className="min-w-0 flex-1 basis-64">
                      <p className="font-bold">{p.name}</p>
                      <p className="ops-muted text-sm">{extraApplianceRule(p.productId)}</p>
                      {p.reason && <p className="mt-1 text-sm">{p.reason}</p>}
                    </div>
                    <div className="sm:text-right">
                      <p className="text-lg font-extrabold" data-testid="price-today">{formatPence(p.resolved.unitPricePence)}</p>
                      <p className="ops-muted text-sm">
                        {p.resolved.source === "agreement" ? "Agreed price" : "List price"}
                        {p.resolved.source === "agreement" && <>, list price {formatPence(p.resolved.listPricePence)}</>}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="ops-muted mt-2 text-xs">The appliance charge is never changed by an agreement. It is added to the agreed price.</p>
            </OpsPanel>

            <OpsPanel id="agreements" title="Agreements">
              {pricing.agreements.length === 0 ? (
                <Empty>No agreement has been written for this agency, so it pays the list price.</Empty>
              ) : (
                <ul className="ops-rule">
                  {[...pricing.agreements].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state)).map((a) => (
                    <li key={a.id} className="py-3" data-agreement={a.id} data-state={a.state}>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <Link href={`${base}/${a.id}`} className="ops-link inline-flex min-h-11 items-center [overflow-wrap:anywhere]">{a.name}</Link>
                        <Badge tone={STATE[a.state].tone}>{STATE[a.state].label}</Badge>
                      </div>
                      <p className="text-sm">{describeDates(a, pricing.today)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </OpsPanel>

            <Commitments id={id} today={pricing.today} commitments={pricing.commitments} needed={pricing.agreements.some(usesBands)} />
          </div>
        )}
      </main>
    </>
  );
}

const usesBands = (a: AgreementView) =>
  a.state !== "ended" && a.state !== "cancelled" && a.lines.some((l) => !coversEveryVolume({ minJobs: l.tierMinJobs, maxJobs: l.tierMaxJobs }));

function Commitments({ id, today, commitments, needed }: { id: string; today: string; commitments: { month: string; jobs: number }[]; needed: boolean }) {
  return (
    <OpsPanel
      id="commitments"
      title="Monthly commitment"
      note={needed ? "Chooses the volume band for jobs booked in that month. With none recorded, services priced by volume are charged at the list price." : "Only needed for prices by monthly volume. No agreement in use or in draft has them, so nothing here affects a price."}
    >
      {commitments.length === 0 ? (
        <Empty>No commitment is recorded for this month or later.</Empty>
      ) : (
        <ul className="ops-rule text-sm">
          {commitments.map((c) => <li key={c.month} className="flex justify-between gap-4 py-2"><span>{monthName(c.month)}</span><strong>{c.jobs} {c.jobs === 1 ? "job" : "jobs"}</strong></li>)}
        </ul>
      )}
      <details className="mt-3" open={needed}>
        <summary className="min-h-11 cursor-pointer py-2 text-sm font-bold">Record or change a commitment</summary>
        <Commitment organisationId={id} months={commitmentMonths(today).map((value) => ({ value, label: monthName(value) }))} />
      </details>
    </OpsPanel>
  );
}
