import type { Metadata } from "next";

import { Badge, CouldNotRead, OpsHeader, OpsPanel } from "@/components/ops/ui";
import { LOST_PHONE_HELP, secondStepState, type SecondStepState } from "@/lib/auth/second-step";
import { secondStepAvailable } from "@/lib/auth/second-step-secret";
import { requireAdmin } from "@/lib/auth/session";
import { AdminNav } from "../AdminNav";
import { TurnOff, TurnOn } from "./SecondStepForms";

export const metadata: Metadata = {
  title: "Sign-in security",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

/** The second step for the account that is signed in, and nobody else's. */
export default async function SecurityPage() {
  const { user } = await requireAdmin();
  const state: SecondStepState | null = await secondStepState(user.id).catch(() => null);

  return (
    <>
      <AdminNav userName={user.name} current="security" />
      <main className="mx-auto max-w-3xl px-4 pb-16 pt-6 sm:px-6 lg:pt-8">
        <OpsHeader title="Sign-in security" intro={<>For your own account, {user.email}.</>} />
        <OpsPanel title="Second step at sign-in" id="second-step" className="mt-6">
          {state === null ? (
            <CouldNotRead what="Whether the second step is on" />
          ) : state === "on" ? (
            <>
              <Badge tone="good" testId="second-step-state">On</Badge>
              <p className="mt-3 text-sm leading-relaxed">Signing in needs your password and a code from your authenticator app.</p>
              <p className="ops-muted mt-2 text-sm leading-relaxed">Lost the phone? {LOST_PHONE_HELP}</p>
              <h3 className="mb-3 mt-6 text-sm font-extrabold">Turn it off</h3>
              <TurnOff />
            </>
          ) : state === "unreadable" ? (
            <>
              <Badge tone="bad" testId="second-step-state">On, but cannot be checked</Badge>
              <p className="mt-3 text-sm leading-relaxed">
                The server key it was saved with has changed, so nobody can sign in to this account again until it is removed. {LOST_PHONE_HELP}
              </p>
            </>
          ) : (
            <>
              <Badge testId="second-step-state">Off</Badge>
              <p className="mb-4 mt-3 text-sm leading-relaxed">
                This account can see tenants&rsquo; details, key-safe codes and invoices. With a second step, a stolen password is not enough to get in. You need an authenticator app on your phone.
              </p>
              {secondStepAvailable() ? (
                <TurnOn />
              ) : (
                <p role="status" className="ops-inset px-4 py-3 text-sm leading-relaxed">
                  This cannot be set up yet. The server has no secret to lock it with: ACCESS_SECRET_KEY or AUTH_SECRET must be set to at least 16 characters first.
                </p>
              )}
            </>
          )}
        </OpsPanel>
      </main>
    </>
  );
}
