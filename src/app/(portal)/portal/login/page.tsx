import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { currentSession } from "@/lib/auth/session";
import { isAgentRole } from "@/lib/auth/roles";
import { business } from "@/lib/business";
import { Wordmark } from "@/components/ui/Wordmark";
import { PortalLoginForm } from "./PortalLoginForm";

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false, follow: false, nocache: true },
};

/** Force-dynamic: this page's answer depends on the caller's session. */
export const dynamic = "force-dynamic";

/**
 * Agency sign-in.
 *
 * Branded as BSCJ but addressed to an agency rather than to staff. The
 * credential check behind it is the same one `/admin/login` uses — one
 * `app_user` table, one password path — and a suspended user or a suspended
 * agency is refused here with exactly the same words as a wrong password.
 */
export default async function PortalLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const session = await currentSession();
  // Already signed in as an agency? There is nothing to do here. A signed-in
  // administrator is left on this page: they have no organisation to show.
  if (session && isAgentRole(session.user.role)) redirect("/portal");

  const { next } = await searchParams;

  return (
    <main className="flex min-h-screen items-center justify-center bg-navy-900 px-4 py-12">
      <div className="w-full max-w-md">
        <div className="rounded-3xl bg-white p-6 shadow-card sm:p-9">
          <Wordmark tone="dark" />
          <h1 className="mt-8 text-2xl font-black tracking-tight text-navy-900">
            Agency portal
          </h1>
          <p className="mt-1 text-sm text-navy-700">
            Sign in to manage your properties and compliance.
          </p>

          <PortalLoginForm next={next} />

          <p className="mt-4 text-sm">
            <Link
              href="/account/forgot"
              className="font-bold text-navy-900 underline"
            >
              Forgotten your password?
            </Link>
          </p>

          <p className="mt-6 border-t border-navy-100 pt-4 text-xs text-navy-700">
            Accounts are opened by BSCJ, who send you a link to set your own
            password — we never choose one for you and never email you one. If
            you need access, call {business.phoneDisplay}.
          </p>
        </div>
        {process.env.BSCJ_DISPOSABLE_DB === "1" && (
          <p className="mt-4 text-center text-xs font-bold uppercase tracking-wider text-flame-400">
            Demonstration — fictional data
          </p>
        )}
      </div>
    </main>
  );
}
