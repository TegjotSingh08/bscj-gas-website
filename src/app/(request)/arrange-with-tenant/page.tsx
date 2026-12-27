import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";

import { DEFAULT_PRODUCT_ID, isProductId } from "@/lib/booking/products";
import { tenantRequestsOpen } from "@/lib/config/tenant-requests";
import { RequestForm } from "./RequestForm";

export const dynamic = "force-dynamic";

/** Answers as if it did not exist unless this deployment has the feature on. */
export default async function ArrangeWithTenantPage({ searchParams }: { searchParams: Promise<{ product?: string | string[] }> }) {
  if (!tenantRequestsOpen()) notFound();
  const { product } = await searchParams;
  return (
    <main className="mx-auto max-w-2xl px-4 py-8">
      {/* A key for this one form, so sending it twice makes one request. */}
      <RequestForm submissionKey={randomUUID()} initialProduct={isProductId(product) ? product : DEFAULT_PRODUCT_ID} />
    </main>
  );
}
