import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { requireAdmin } from "@/lib/auth/session";
import { AdminNav } from "@/app/admin/AdminNav";
import { getOrganisationForAdmin } from "@/lib/organisations/admin";
import {
  clearImportProfileAction,
  resendInvitationAction,
  revokeInvitationAction,
  setBillingCycleAction,
  setInvoicePayerAction,
  setOrganisationActiveAction,
  setUserActiveAction,
} from "../actions";
import { NewOwnerForm } from "./NewOwnerForm";
import { ImportProfileForm } from "./ImportProfileForm";
import { EditDetailsForm } from "./EditDetailsForm";
import { RecordDownloads } from "./RecordDownloads";
import { readProfile } from "@/lib/portfolio/import/profile-store";

export const metadata: Metadata = {
  title: "Agency",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="border-b border-navy-100 py-2 last:border-0 sm:grid sm:grid-cols-3 sm:gap-4">
      <dt className="text-xs font-bold uppercase tracking-wide text-navy-600">
        {label}
      </dt>
      <dd className="mt-0.5 text-sm text-navy-900 sm:col-span-2 sm:mt-0">
        {value ?? "—"}
      </dd>
    </div>
  );
}

/**
 * One agency: its details, its users, and its active state.
 *
 * Suspending an agency locks out every one of its users on their next request,
 * because `currentIdentity` refuses an agency user whose organisation is
 * inactive. There is no delete — a deactivated agency keeps its jobs,
 * certificates and invoices, and deleting one would take a property's
 * compliance history with it.
 */
export default async function AdminOrganisationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { user } = await requireAdmin();
  const { id } = await params;

  const found = await getOrganisationForAdmin(id);
  if (!found) notFound();

  const { organisation, users, jobCount } = found;
  const { profile, configured } = await readProfile(organisation.id);

  return (
    <>
      <AdminNav userName={user.name} current="organisations" />
    <main className="mx-auto max-w-3xl px-4 py-10">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-navy-900">
            {organisation.name}
          </h1>
          <p className="mt-1 text-sm font-bold">
            {organisation.isActive ? (
              <span className="text-navy-700">Active</span>
            ) : (
              <span className="text-flame-700">
                Suspended — nobody at this agency can sign in
              </span>
            )}
          </p>
        </div>
        <Link
          href="/admin/organisations"
          className="text-sm font-bold text-flame-700 underline"
        >
          Back to agencies
        </Link>
      </div>

      <section className="mt-6 rounded-2xl border-2 border-navy-200 bg-white p-5">
        <h2 className="text-sm font-extrabold text-navy-900">Account</h2>
        <dl className="mt-2">
          <Row label="Contact email" value={organisation.email} />
          <Row label="Phone" value={organisation.phone} />
          <Row label="Legal entity" value={organisation.legalName} />
          <Row label="Company number" value={organisation.companyNumber} />
          <Row
            label="Billing address"
            value={
              [
                organisation.billingLine1,
                organisation.billingLine2,
                organisation.billingTown,
                organisation.billingPostcode,
              ]
                .filter(Boolean)
                .join(", ") || null
            }
          />
          <Row label="Plan" value={organisation.plan.replace(/_/g, " ")} />
          <Row
            label="Remedial authority"
            value={`£${(organisation.remedialAuthorityPence / 100).toFixed(2)}`}
          />
          <Row label="Jobs recorded" value={String(jobCount)} />
          <Row label="Internal notes" value={organisation.notes} />
        </dl>

        <details className="mt-6 border-t border-navy-100 pt-5">
          <summary className="min-h-11 cursor-pointer text-sm font-extrabold text-navy-900">Edit contact and billing details</summary>
          <p className="mt-2 text-sm text-navy-700">
            Saved once here, so nobody retypes the billing address on each invoice. When this agency is invoiced itself, its payer record is made from
            these details the first time a job is booked on its account, and an invoice draft opens with them. Saving later carries each changed
            detail to that record only where it still holds the old value; anything typed on an invoice on purpose is kept and reported.
            Issued invoices, existing jobs and who is invoiced are never changed by this.
          </p>
          <EditDetailsForm organisation={organisation} />
        </details>

        <div className="mt-6 border-t border-navy-100 pt-5">
          <h3 className="text-sm font-extrabold text-navy-900">Who is invoiced</h3>
          <p className="mt-1 text-sm text-navy-700">
            Currently: <strong>{organisation.invoicePayer === "agency" ? "this agency" : "the landlord on each property"}</strong>.
            This decides the payer of <strong>new</strong> jobs only. Existing jobs and issued invoices keep the payer they have, and no other agency changes.
            An invoice to this agency cannot be issued until it has a billing address, saved above or typed on the invoice, and what is issued is frozen on it.
          </p>
          <form action={setInvoicePayerAction} className="mt-3 flex flex-wrap items-center gap-3">
            <input type="hidden" name="organisationId" value={organisation.id} />
            <input type="hidden" name="invoicePayer" value={organisation.invoicePayer === "agency" ? "landlord" : "agency"} />
            <button
              type="submit"
              className="min-h-11 rounded-xl border border-edge px-5 text-sm font-bold text-navy-900 hover:border-navy-600 hover:bg-navy-50"
            >
              {organisation.invoicePayer === "agency" ? "Invoice the landlord instead (new jobs)" : "Invoice this agency itself (new jobs)"}
            </button>
          </form>
        </div>

        <div className="mt-6 border-t border-navy-100 pt-5">
          <h3 className="text-sm font-extrabold text-navy-900">How often this agency is invoiced</h3>
          <p className="mt-1 text-sm text-navy-700">
            Currently: <strong data-testid="billing-cycle">{organisation.billingCycle === "monthly" ? "monthly" : "one invoice per job"}</strong>.
            Monthly billing puts the completed work <strong>this agency pays for</strong> on one invoice per calendar month, prepared and
            issued by the office after the month ends, due 14 days after issue. Jobs a landlord pays for are invoiced per job either way.
            Issued invoices and drafts already made are not changed.
          </p>
          {organisation.billingCycle === "monthly" ? (
            <form action={setBillingCycleAction} className="mt-3">
              <input type="hidden" name="organisationId" value={organisation.id} />
              <input type="hidden" name="billingCycle" value="per_job" />
              <button type="submit" className="min-h-11 rounded-xl border border-edge px-5 text-sm font-bold text-navy-900 hover:border-navy-600 hover:bg-navy-50">
                Go back to one invoice per job
              </button>
              <p className="mt-2 text-xs text-navy-700">
                Work not yet on an invoice would then be invoiced job by job.{" "}
                <Link href="/admin/invoices/monthly" className="font-bold underline">Monthly billing</Link>
              </p>
            </form>
          ) : organisation.invoicePayer === "agency" ? (
            <form action={setBillingCycleAction} className="mt-3">
              <input type="hidden" name="organisationId" value={organisation.id} />
              <input type="hidden" name="billingCycle" value="monthly" />
              <label className="flex min-h-11 items-start gap-3 text-sm text-navy-900">
                <input type="checkbox" name="agreed" value="yes" required className="mt-0.5 size-5 shrink-0" />
                <span>This agency has agreed to monthly invoicing, with payment due 14 days after the invoice date.</span>
              </label>
              <p className="mt-1 text-xs text-navy-700">
                Completed work of theirs that is not yet on any invoice will be offered by the month it was completed.
              </p>
              <button type="submit" className="mt-3 min-h-11 rounded-xl border border-edge px-5 text-sm font-bold text-navy-900 hover:border-navy-600 hover:bg-navy-50">
                Invoice this agency monthly
              </button>
            </form>
          ) : (
            <p className="mt-2 text-sm text-navy-700">
              Monthly billing is available once this agency is the one invoiced (above).
            </p>
          )}
        </div>

        <form action={setOrganisationActiveAction} className="mt-6">
          <input type="hidden" name="organisationId" value={organisation.id} />
          <input
            type="hidden"
            name="isActive"
            value={organisation.isActive ? "false" : "true"}
          />
          <button
            type="submit"
            className="rounded-xl border-2 border-navy-200 px-5 py-2.5 text-sm font-bold text-navy-900 hover:border-navy-600"
          >
            {organisation.isActive ? "Suspend agency" : "Reactivate agency"}
          </button>
        </form>
      </section>

      <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
        <h2 className="text-sm font-extrabold text-navy-900">Prices</h2>
        <p className="mt-1 text-sm text-navy-700">What this agency pays for each service, and the agreements behind it. With no agreement it pays the list price.</p>
        <Link href={`/admin/organisations/${organisation.id}/prices`} className="ops-button mt-3">Agreed prices</Link>
      </section>

      <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
        <h2 className="text-sm font-extrabold text-navy-900">Users</h2>

        {users.length === 0 ? (
          <p className="mt-2 text-sm text-navy-700">
            No users yet. The agency cannot sign in until one exists.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-navy-100">
            {users.map((user) => (
              <li
                key={user.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <p className="text-sm font-bold text-navy-900">
                    {user.name}{" "}
                    <span className="font-normal text-navy-600">
                      ({user.role.replace(/_/g, " ")})
                    </span>
                  </p>
                  <p className="text-xs text-navy-600">
                    {user.email} ·{" "}
                    {user.isActive ? "active" : "suspended"} ·{" "}
                    {user.lastLoginAt ? "has signed in" : "never signed in"}
                  </p>
                  {/*
                    The onboarding state, said plainly. A null `passwordSetAt`
                    is the only thing that distinguishes "invited" from "set
                    up", and an administrator looking at a stalled agency needs
                    to see it without opening a database.
                  */}
                  {!user.passwordSetAt && (
                    <p className="mt-1 text-xs font-bold text-flame-700">
                      Invitation outstanding — no password set yet
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!user.passwordSetAt && user.isActive && (
                    <>
                      <form action={resendInvitationAction}>
                        <input
                          type="hidden"
                          name="organisationId"
                          value={organisation.id}
                        />
                        <input type="hidden" name="userId" value={user.id} />
                        <button
                          type="submit"
                          className="rounded-lg border-2 border-navy-200 px-3 py-1.5 text-xs font-bold text-navy-900 hover:border-navy-600"
                        >
                          Resend invitation
                        </button>
                      </form>
                      <form action={revokeInvitationAction}>
                        <input
                          type="hidden"
                          name="organisationId"
                          value={organisation.id}
                        />
                        <input type="hidden" name="userId" value={user.id} />
                        <button
                          type="submit"
                          className="rounded-lg border-2 border-navy-200 px-3 py-1.5 text-xs font-bold text-navy-900 hover:border-navy-600"
                        >
                          Withdraw
                        </button>
                      </form>
                    </>
                  )}

                  <form action={setUserActiveAction}>
                    <input
                      type="hidden"
                      name="organisationId"
                      value={organisation.id}
                    />
                    <input type="hidden" name="userId" value={user.id} />
                    <input
                      type="hidden"
                      name="isActive"
                      value={user.isActive ? "false" : "true"}
                    />
                    <button
                      type="submit"
                      className="rounded-lg border-2 border-navy-200 px-3 py-1.5 text-xs font-bold text-navy-900 hover:border-navy-600"
                    >
                      {user.isActive ? "Suspend" : "Reactivate"}
                    </button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-5 border-t-2 border-navy-100 pt-4">
          <h3 className="text-sm font-extrabold text-navy-900">
            {users.length === 0 ? "Create the first owner" : "Add a user"}
          </h3>
          <NewOwnerForm organisationId={organisation.id} />
        </div>
      </section>

      <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-sm font-extrabold text-navy-900">
            How their spreadsheet is read
          </h2>
          {configured && (
            <form action={clearImportProfileAction}>
              <input
                type="hidden"
                name="organisationId"
                value={organisation.id}
              />
              <button
                type="submit"
                className="rounded-lg border-2 border-navy-200 px-3 py-1.5 text-xs font-bold text-navy-900 hover:border-navy-600"
              >
                Reset to the standard template
              </button>
            </form>
          )}
        </div>

        <ImportProfileForm
          organisationId={organisation.id}
          profile={profile}
          configured={configured}
        />
      </section>

      <RecordDownloads organisationId={organisation.id} />
    </main>
    </>
  );
}
