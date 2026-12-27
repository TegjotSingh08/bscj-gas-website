import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { CredentialsForm } from "@/components/auth/CredentialsForm";
import { destinationFor } from "@/lib/auth/destination";
import { currentSession } from "@/lib/auth/session";
import { business } from "@/lib/business";

export const metadata: Metadata = {
  title: "Login",
  robots: { index: false, follow: false, nocache: true },
};

/** This page's answer depends on who is asking. */
export const dynamic = "force-dynamic";

/**
 * The one way in, for the office, engineers and agencies.
 *
 * The form comes back here once the password is accepted. The server then reads the
 * account and sends that person to their own area, so the browser never decides who
 * goes where. The older `/admin/login` and `/portal/login` still work and end here too.
 */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  const session = await currentSession();
  if (session) redirect(destinationFor(session.user.role, next));

  return (
    <main className="mx-auto max-w-md px-4 py-10">
      <div className="rounded-2xl border-2 border-navy-200 bg-white p-6 sm:p-8">
        <h1 className="text-2xl font-extrabold text-navy-900">Login</h1>
        <p className="mt-2 text-sm leading-relaxed text-navy-700">
          For BSCJ staff, our engineers, and letting agents with an account.
        </p>

        <CredentialsForm next={typeof next === "string" ? next : undefined} />

        <p className="mt-4 text-sm">
          <Link href="/account/forgot" className="inline-flex min-h-11 items-center font-bold text-navy-900 underline">
            Forgotten your password?
          </Link>
        </p>
        <p className="mt-2 border-t-2 border-navy-100 pt-4 text-xs leading-relaxed text-navy-700">
          Booked a visit with us? You do not need an account: the details are in your confirmation email. BSCJ opens every account, so if you
          need one, call {business.phoneDisplay}.
        </p>
      </div>
    </main>
  );
}
