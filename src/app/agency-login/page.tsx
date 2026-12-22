import type { Metadata } from "next";
import Link from "next/link";

import { Band, Hero, requireB2B } from "@/components/b2b/parts";
import { business } from "@/lib/business";
import { pageOpenGraph } from "@/lib/metadata";
import { portalLoginHref } from "@/lib/config/publication";

export const metadata: Metadata = {
  title: "Agency login",
  description: "How to get access to the BSCJ agency portal.",
  alternates: { canonical: "/agency-login" },
  openGraph: pageOpenGraph("/agency-login"),
  robots: { index: false, follow: true },
};

export default function AgencyLoginPage() {
  requireB2B();
  const portal = portalLoginHref();
  return (
    <>
      <Hero
        eyebrow="Agency login"
        title={portal ? "Sign in to the BSCJ agency portal" : "Agency portal access"}
        lede={
          portal
            ? "For agencies whose account BSCJ has opened."
            : "Portal accounts are opened by BSCJ, by arrangement. Talk to us and we will show you the portal and agree what you need."
        }
      >
        {portal ? (
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <a href={portal.signIn} data-analytics-id="agency-login-signin" className="rounded-xl bg-flame-500 px-8 py-4 text-center text-base font-bold text-navy-900 hover:bg-flame-400">
              Sign in to the portal
            </a>
            <a href={portal.forgot} className="rounded-xl border-2 border-white/40 px-8 py-4 text-center text-base font-bold text-white hover:border-white">
              Forgotten your password?
            </a>
          </div>
        ) : (
          <p className="mt-8 max-w-xl text-base leading-relaxed text-navy-100">
            To ask about access, call{" "}
            <a href={business.phoneHref} className="font-bold text-white underline underline-offset-4">{business.phoneDisplay}</a>{" "}
            or email{" "}
            <a href={`mailto:${business.emailGeneral}`} className="font-bold text-white underline underline-offset-4">{business.emailGeneral}</a>.
          </p>
        )}
      </Hero>
      <Band narrow>
        <h2 className="text-2xl font-extrabold text-navy-900">How accounts are opened</h2>
        <p className="mt-3 text-base leading-relaxed text-navy-800">
          We agree the arrangement with you first, then open the account. Each person sets their own password from a link we send, and there is no open registration. You do not need an account to ask us for gas safety work.
        </p>
        <p className="mt-4 flex flex-wrap gap-4 text-sm font-bold">
          <Link href="/request-a-demo" className="py-1 text-flame-700 underline underline-offset-4">Request a demonstration</Link>
          <a href={business.phoneHref} className="py-1 text-flame-700 underline underline-offset-4">Call {business.phoneDisplay}</a>
        </p>
      </Band>
    </>
  );
}
