import type { Metadata } from "next";

import { Badge, OpsHeader, OpsPanel } from "@/components/ops/ui";
import { requireEngineer } from "@/lib/auth/session";
import { describeProfileGaps } from "@/lib/engineers/certificate-profile";
import { engineerView } from "@/lib/engineers/lead";
import { getProfileFor } from "@/lib/engineers/profile-store";
import { EngineerNav } from "../EngineerNav";

export const metadata: Metadata = {
  title: "My details",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

/** What goes on this engineer's certificates. Read only: the office keeps it, because it is printed on a legal record. */
export default async function EngineerDetailsPage() {
  const session = await requireEngineer();
  const { user } = session;
  const { lead } = await engineerView(session);
  const profile = await getProfileFor(user.id);
  const gaps = describeProfileGaps(profile);
  const facts: [string, string | null][] = [
    ["Name printed", profile.printName ?? user.name],
    ["Company", profile.companyName],
    ["Address", [...profile.addressLines, profile.postcode].filter(Boolean).join(", ") || null],
    ["Phone", profile.phone],
    ["Gas Safe registration", profile.gasSafeNumber],
    ["Gas Safe ID card", profile.idCardNumber],
  ];

  return (
    <>
      <EngineerNav user={user} lead={lead} current="details" />
      <main className="mx-auto max-w-3xl px-4 pb-10 pt-6 sm:px-6 lg:pt-8">
        <OpsHeader title="My details" intro="These fill in the installer part of every certificate, so you never type them." />
        <OpsPanel title="On your certificates" id="profile" className="mt-5" note="Ask the office if anything here needs changing.">
          <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
            {facts.map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="ops-muted text-xs font-semibold">{label}</dt>
                <dd className="text-base font-semibold [overflow-wrap:anywhere]">{value ?? "Not set"}</dd>
              </div>
            ))}
          </dl>
          {gaps.length > 0 && <p className="mt-4 text-sm"><Badge tone="warn">Missing</Badge> <span className="ml-1">{gaps.map((gap) => gap.label).join(", ")}</span></p>}
        </OpsPanel>
        <OpsPanel title="Your account" id="account" className="mt-4">
          <p className="text-sm [overflow-wrap:anywhere]">Signed in as {user.email}.</p>
          <p className="mt-2 text-sm">
            {lead
              ? "You are a lead engineer: you can see every visit, certificate and renewal. You can start, finish and certificate the ones given to you."
              : "You can see the jobs given to you."}
          </p>
        </OpsPanel>
      </main>
    </>
  );
}
