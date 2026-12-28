import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { requireAdmin } from "@/lib/auth/session";
import { getEngineerWithProfile } from "@/lib/engineers/profile-store";
import {
  describeProfileGaps,
  isProfileEmpty,
} from "@/lib/engineers/certificate-profile";
import { openJobsFor } from "@/lib/engineers/access";
import { isLeadEngineer } from "@/lib/engineers/lead";
import { AdminNav } from "../../AdminNav";
import { EngineerAccess } from "./EngineerAccess";
import { EngineerProfileForm } from "./EngineerProfileForm";
import { LeadEngineer } from "./LeadEngineer";

export const metadata: Metadata = {
  title: "Engineer certificate profile",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

/**
 * One engineer's certificate details.
 *
 * The page says what the profile is *for* before it says what is missing from
 * it, because an administrator filling this in for the first time has no
 * reason to know that these seven strings end up in one block of a gas safety
 * record.
 */
export default async function EngineerProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireAdmin();
  const { id } = await params;

  const engineer = await getEngineerWithProfile(session, id);
  if (!engineer) notFound();

  const openJobs = await openJobsFor(session, engineer.user.id);
  const gaps = describeProfileGaps(engineer.profile);
  const empty = isProfileEmpty(engineer.profile);

  return (
    <>
      <AdminNav userName={session.user.name} current="staff" />

      <main className="mx-auto max-w-3xl px-4 py-8">
        <Link
          href="/admin/staff"
          className="text-sm font-bold text-navy-600 hover:text-navy-900"
        >
          ← All engineers
        </Link>

        <h1 className="mt-2 text-2xl font-extrabold text-navy-900">
          {engineer.user.name}
        </h1>
        <p className="text-sm text-navy-600">{engineer.user.email}</p>
        {!engineer.user.isActive && (
          <p
            data-testid="engineer-suspended"
            className="mt-3 rounded-2xl border-2 border-navy-200 bg-navy-50 px-4 py-3 text-sm font-semibold text-navy-900"
          >
            This account is suspended. The profile can still be edited; it
            reaches a certificate only when they are assigned to a job and
            signed in, which a suspended account cannot do.
          </p>
        )}

        <p className="mt-4 max-w-2xl text-sm text-navy-700">
          These fill the <strong>Company / Installer</strong> block when this
          engineer opens a job they are assigned to. The addresses, dates and
          certificate number come from the job. Readings, checks and both
          signatures stay theirs.
        </p>

        {empty ? (
          <p
            role="status"
            data-testid="profile-empty"
            className="mt-4 rounded-2xl border-2 border-navy-200 bg-navy-50 px-4 py-3 text-sm font-semibold text-navy-900"
          >
            No profile yet. Until there is one, this engineer&rsquo;s
            certificates fall back to BSCJ&rsquo;s own business details.
          </p>
        ) : gaps.length > 0 ? (
          <div
            role="status"
            data-testid="profile-gaps"
            className="mt-4 rounded-2xl border-2 border-flame-500 bg-flame-400/10 px-4 py-3 text-sm text-navy-900"
          >
            <p className="font-semibold">
              These boxes will be blank on this engineer&rsquo;s certificates:
            </p>
            <ul className="mt-2 list-disc pl-5">
              {gaps.map((gap) => (
                <li key={gap.id}>{gap.label}</li>
              ))}
            </ul>
            <p className="mt-2 text-xs">
              A gap is left blank and reported to the engineer. It is never
              filled from BSCJ&rsquo;s details or from another engineer&rsquo;s
              — a certificate naming one business at another&rsquo;s address
              would have to be reissued.
            </p>
          </div>
        ) : (
          <p
            data-testid="profile-complete"
            className="mt-4 rounded-2xl border-2 border-navy-200 bg-navy-50 px-4 py-3 text-sm font-semibold text-navy-900"
          >
            Complete. Every box in the installer block will be filled.
          </p>
        )}

        <EngineerProfileForm
          userId={engineer.user.id}
          accountName={engineer.user.name}
          profile={engineer.profile}
        />

        {engineer.updatedAt && (
          <p className="mt-4 text-xs text-navy-600">
            Last changed{" "}
            {engineer.updatedAt.toLocaleDateString("en-GB", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
            {engineer.updatedByName ? ` by ${engineer.updatedByName}` : ""}.
          </p>
        )}

        <LeadEngineer userId={engineer.user.id} lead={await isLeadEngineer(engineer.user.id)} />

        <EngineerAccess userId={engineer.user.id} isActive={engineer.user.isActive} openJobs={openJobs} />

        <p className="mt-6 text-xs text-navy-600">
          Changing the certificate details never rewrites a certificate that has been submitted
          or issued — those carry a copy of what was true when they were drawn
          — and never overwrites a record an engineer is part-way through.
        </p>
      </main>
    </>
  );
}
