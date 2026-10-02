import type { Metadata } from "next";
import Link from "next/link";

import { requireAdmin } from "@/lib/auth/session";
import { listEngineers } from "@/lib/engineers/profile-store";
import { AdminNav } from "../AdminNav";

export const metadata: Metadata = {
  title: "Engineers",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

/**
 * The engineers BSCJ holds certificate details for.
 *
 * **Deliberately not an account-management screen.** It does not create
 * accounts, send invitations, reset passwords, change roles or suspend
 * anybody — those exist elsewhere and are not what this release is about.
 * What it does is answer one question for each engineer: are their
 * certificate details on file, and under which company?
 *
 * Engineers only. An administrator does not carry out inspections and an
 * agency user is not BSCJ's staff, so listing either here would invite
 * somebody to fill in a profile that can never reach a certificate.
 */
export default async function AdminStaffPage() {
  const session = await requireAdmin();
  const engineers = await listEngineers(session);

  return (
    <>
      <AdminNav userName={session.user.name} current="staff" />

      <main className="mx-auto max-w-4xl px-4 py-8">
        <h1 className="text-2xl font-extrabold text-navy-900">Engineers</h1>
        <p className="mt-2 max-w-2xl text-sm text-navy-700">
          The <strong>Company / Installer</strong> block on a gas safety record
          — who carried out the inspection, the business they work under, and
          the two Gas Safe numbers. Held once per engineer and filled in
          automatically when they open a job.
        </p>
        <p className="mt-2 max-w-2xl text-xs text-navy-600">
          This is certificate detail, not account detail. It changes nothing
          about who can sign in, and it is not BSCJ&rsquo;s business identity —
          invoices and branding come from{" "}
          <Link href="/admin/settings" className="underline">
            Business details
          </Link>
          .
        </p>

        {engineers === null ? (
          <p
            role="alert"
            data-testid="engineers-unavailable"
            className="mt-6 rounded-2xl border-2 border-flame-500 bg-flame-400/10 px-4 py-3 text-sm font-semibold text-navy-900"
          >
            The engineer list could not be read.
          </p>
        ) : engineers.length === 0 ? (
          <p
            data-testid="engineers-empty"
            className="mt-6 rounded-2xl border-2 border-navy-200 bg-navy-50 px-4 py-3 text-sm font-semibold text-navy-900"
          >
            No engineer accounts yet. Certificate profiles are held against an
            engineer&rsquo;s account, so the account comes first.
          </p>
        ) : (
          <ul data-testid="engineer-list" className="mt-6 grid gap-3">
            {engineers.map((engineer) => (
              <li
                key={engineer.id}
                className="rounded-2xl border-2 border-navy-200 bg-white p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-extrabold text-navy-900">
                      {engineer.name}
                      {!engineer.isActive && (
                        <span className="ml-2 rounded-full bg-navy-100 px-2 py-0.5 text-[10px] font-bold text-navy-700">
                          Suspended
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-navy-600">{engineer.email}</p>
                    <p className="mt-1 text-xs text-navy-700">
                      {engineer.hasProfile ? (
                        engineer.companyName ? (
                          <>
                            Certificates say{" "}
                            <strong>{engineer.companyName}</strong>
                          </>
                        ) : (
                          "Profile started — no company yet"
                        )
                      ) : (
                        "No certificate profile — certificates fall back to BSCJ’s business details"
                      )}
                    </p>
                  </div>
                  <Link
                    href={`/admin/staff/${engineer.id}`}
                    className="rounded-xl border-2 border-navy-900 px-4 py-2 text-sm font-bold text-navy-900 hover:bg-navy-50"
                  >
                    {engineer.hasProfile ? "Edit profile" : "Add profile"}
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  );
}
