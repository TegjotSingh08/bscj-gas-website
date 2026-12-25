"use client";

import { useActionState } from "react";

import { setEngineerAccessAction, type EngineerAccessState } from "./actions";

/** Stops or restores one engineer's sign-in. Stopping needs a tick, because it can happen mid-visit. */
export function EngineerAccess({ userId, isActive, openJobs }: { userId: string; isActive: boolean; openJobs: number | null }) {
  const [state, action, pending] = useActionState<EngineerAccessState, FormData>(setEngineerAccessAction, {});

  return (
    <section aria-labelledby="engineer-access" data-testid="engineer-access" className="mt-8 rounded-2xl border-2 border-navy-200 bg-white p-4">
      <h2 id="engineer-access" className="text-lg font-extrabold text-navy-900">Sign-in</h2>
      <p className="mt-1 text-sm text-navy-700">
        {isActive
          ? "They can sign in. If their phone is lost or they leave, stop their access here straight away."
          : "Their access is stopped. They cannot sign in, and a password reset will not let them back."}
      </p>
      <p className="mt-2 text-sm text-navy-700">
        {openJobs === null
          ? "The jobs allocated to them could not be counted."
          : openJobs === 0
            ? "No open jobs are allocated to them."
            : `${openJobs} open ${openJobs === 1 ? "job is" : "jobs are"} allocated to them. Stopping access does not move ${openJobs === 1 ? "it" : "them"}: give ${openJobs === 1 ? "it" : "them"} to somebody else from Jobs.`}
      </p>
      <form action={action} className="mt-4 grid gap-3">
        <input type="hidden" name="userId" value={userId} />
        <input type="hidden" name="isActive" value={isActive ? "false" : "true"} />
        {isActive && (
          <label className="flex min-h-11 items-center gap-3 text-sm font-semibold text-navy-900">
            <input type="checkbox" name="sure" required className="h-5 w-5" />
            Sign them out everywhere and stop them signing in
          </label>
        )}
        <button type="submit" disabled={pending} className="min-h-11 justify-self-start rounded-xl border-2 border-navy-900 px-4 py-2 text-sm font-bold text-navy-900 hover:bg-navy-50 disabled:opacity-60">
          {pending ? "Saving…" : isActive ? "Stop access" : "Let them sign in again"}
        </button>
      </form>
      <p role="status" aria-live="polite" className="mt-3 text-sm font-semibold text-navy-900">{state.message ?? ""}</p>
      {state.error && <p role="alert" className="mt-1 text-sm font-semibold text-red-800">{state.error}</p>}
    </section>
  );
}
