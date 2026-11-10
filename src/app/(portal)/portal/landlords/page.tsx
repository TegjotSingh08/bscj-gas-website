import type { Metadata } from "next";
import Link from "next/link";

import { requireAgent } from "@/lib/auth/session";
import { listLandlords } from "@/lib/portfolio/queries";
import { PageHeader, Panel } from "@/components/ui/Panel";
import { EmptyState, Unavailable } from "@/components/ui/States";
import { PortalNav } from "../PortalNav";
import { NewLandlordForm } from "./LandlordForms";

export const metadata: Metadata = {
  title: "Landlords",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

/**
 * The agency's landlords.
 *
 * One landlord, many properties. They are listed with a property count so it
 * is obvious at a glance which are portfolios and which are single lets — and
 * so a duplicate, if one ever appeared, would be visible rather than hidden.
 */
export default async function LandlordsPage() {
  const { user, organisationId, organisationName } = await requireAgent();
  const landlords = await listLandlords(organisationId);

  return (
    <>
      <PortalNav
        organisationName={organisationName}
        userName={user.name}
        current="landlords"
      />

      <main id="portal-main" tabIndex={-1} className="focus:outline-none mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-8 sm:pt-10">
        <PageHeader title="Landlords" intro="The owners behind your properties, and how to reach them." />

        <div className="mt-6">
          {landlords === null ? (
            <Unavailable>Landlords are temporarily unavailable. Please try again, or call us.</Unavailable>
          ) : landlords.length === 0 ? (
            <EmptyState title="No landlords yet">Add one below, or add a property and create the landlord as you go.</EmptyState>
          ) : (
            <ul className="divide-y divide-navy-100 rounded-3xl bg-white shadow-card ring-1 ring-navy-900/5">
              {landlords.map((landlord) => (
                <li key={landlord.id} className="px-4 py-4 hover:bg-navy-50 sm:px-5">
                  <Link href={`/portal/landlords/${landlord.id}`} className="block min-h-11 break-words text-base font-extrabold text-navy-900 underline">
                    {landlord.name}
                    {landlord.company && <span className="font-semibold text-navy-800"> — {landlord.company}</span>}
                  </Link>
                  <p className="break-words text-sm text-navy-700">
                    {landlord.email} · {landlord.phone} · {landlord.propertyCount} {landlord.propertyCount === 1 ? "property" : "properties"}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>

        <Panel title="New landlord" className="mt-8" headingId="new-landlord">
          <NewLandlordForm />
        </Panel>
      </main>
    </>
  );
}
