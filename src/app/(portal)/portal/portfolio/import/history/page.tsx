import type { Metadata } from "next";
import Link from "next/link";

import { requireAgent, requireCapability } from "@/lib/auth/session";
import { listImports } from "@/lib/portfolio/import/lookup";

export const metadata: Metadata = { title: "Earlier imports", robots: { index: false, follow: false, nocache: true } };
export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = {
  running: "Not finished",
  complete: "Finished",
  partial: "Partly finished",
  failed: "Nothing written",
};

/** What each earlier upload did, newest first. Only this agency's, from the session. */
export default async function ImportHistoryPage() {
  const session = await requireAgent();
  requireCapability(session, "portfolio:write");
  const imports = await listImports(session.organisationId);

  return (
    <main id="portal-main" tabIndex={-1} className="focus:outline-none mx-auto max-w-5xl px-4 pb-16 pt-6 sm:px-8 sm:pt-10">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="text-3xl font-black tracking-tight text-navy-900">Earlier imports</h1>
        <Link href="/portal/portfolio/import" className="inline-flex min-h-11 items-center text-sm font-bold text-navy-900 underline">
          Back to import
        </Link>
      </div>
      <p className="mt-1 text-sm text-navy-700">
        What each upload added or changed. This is a record, not an undo: a change is reversed by editing the property, so
        later work is never overwritten.
      </p>

      {imports.length === 0 ? (
        <p className="mt-6 rounded-2xl border border-navy-200 bg-white p-5 text-sm text-navy-700">No imports yet.</p>
      ) : (
        <ul className="mt-6 space-y-3">
          {imports.map((run) => (
            <li key={run.id} className="rounded-2xl border border-navy-200 bg-white p-4">
              <Link href={`/portal/portfolio/import/history/${run.id}`} className="font-bold text-navy-900 underline">
                {run.filename ?? "A file"}
              </Link>
              <p className="mt-1 text-sm text-navy-700">
                {run.createdAt.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/London" })} ·{" "}
                {run.source && run.source !== "default" ? `${run.source} · ` : ""}
                {STATUS[run.status] ?? run.status}
              </p>
              <p className="mt-1 text-sm text-navy-900">
                {run.createdCount} added · {run.updatedCount} updated · {run.skippedCount} left alone · {run.failedCount} failed
                <span className="text-navy-700"> (of {run.rowCount} rows reviewed)</span>
              </p>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
