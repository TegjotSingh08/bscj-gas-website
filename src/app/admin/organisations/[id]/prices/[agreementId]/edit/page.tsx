import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { AdminNav } from "@/app/admin/AdminNav";
import { CouldNotRead, OpsHeader } from "@/components/ops/ui";
import { requireAdmin } from "@/lib/auth/session";
import { readAgencyPricing } from "@/lib/pricing/agreement-admin";
import { AgreementForm } from "../../AgreementForm";
import { serviceFields } from "../../service-fields";

export const metadata: Metadata = {
  title: "Change draft agreement",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

/** Only a draft opens here. Anything that has been active goes back to its own page. */
export default async function EditAgreementPage({ params }: { params: Promise<{ id: string; agreementId: string }> }) {
  const { user } = await requireAdmin();
  const { id, agreementId } = await params;
  const pricing = await readAgencyPricing(id);
  if (pricing === "not_found") notFound();
  const agreement = pricing?.agreements.find((a) => a.id === agreementId);
  if (pricing && !agreement) notFound();
  if (agreement && agreement.status !== "draft") redirect(`/admin/organisations/${id}/prices/${agreementId}`);

  return (
    <>
      <AdminNav userName={user.name} current="organisations" />
      <main className="mx-auto max-w-3xl px-4 pb-16 pt-6 sm:px-6 lg:pt-8">
        <OpsHeader title="Change draft" intro={pricing && `Prices agreed with ${pricing.organisationName}.`} />
        {pricing && agreement ? (
          <AgreementForm
            organisationId={id}
            agreementId={agreement.id}
            version={agreement.version}
            initial={{ name: agreement.name, effectiveFrom: agreement.effectiveFrom, effectiveTo: agreement.effectiveTo ?? "", notes: agreement.notes ?? "" }}
            services={serviceFields(agreement.lines)}
            today={pricing.today}
          />
        ) : (
          <div className="mt-6"><CouldNotRead what="This draft" /></div>
        )}
      </main>
    </>
  );
}
