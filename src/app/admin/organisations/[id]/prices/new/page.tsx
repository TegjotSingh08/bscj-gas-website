import type { Metadata } from "next";
import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";

import { AdminNav } from "@/app/admin/AdminNav";
import { CouldNotRead, OpsHeader } from "@/components/ops/ui";
import { requireAdmin } from "@/lib/auth/session";
import { readAgencyPricing } from "@/lib/pricing/agreement-admin";
import { AgreementForm } from "../AgreementForm";
import { serviceFields } from "../service-fields";

export const metadata: Metadata = {
  title: "New price agreement",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

/** A blank draft. Nothing is filled in: what an agency pays is the owner's to type. */
export default async function NewAgreementPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireAdmin();
  const { id } = await params;
  const pricing = await readAgencyPricing(id);
  if (pricing === "not_found") notFound();

  return (
    <>
      <AdminNav userName={user.name} current="organisations" />
      <main className="mx-auto max-w-3xl px-4 pb-16 pt-6 sm:px-6 lg:pt-8">
        <OpsHeader title="New agreement" intro={pricing && `Prices agreed with ${pricing.organisationName}.`} />
        {pricing ? (
          <AgreementForm
            organisationId={id}
            agreementId={randomUUID()}
            version=""
            initial={{ name: "", effectiveFrom: "", effectiveTo: "", notes: "" }}
            services={serviceFields([])}
            today={pricing.today}
          />
        ) : (
          <div className="mt-6"><CouldNotRead what="This agency" /></div>
        )}
      </main>
    </>
  );
}
