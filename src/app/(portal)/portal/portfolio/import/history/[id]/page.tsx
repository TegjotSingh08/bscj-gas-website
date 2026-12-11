import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { requireAgent, requireCapability } from "@/lib/auth/session";
import { getImport } from "@/lib/portfolio/import/lookup";
import type { StoredResult } from "@/lib/portfolio/import/commit";

export const metadata: Metadata = { title: "Import result", robots: { index: false, follow: false, nocache: true } };
export const dynamic = "force-dynamic";

/** One earlier import, row by row, with the old and new values of anything that changed. Another agency's id is a 404. */
export default async function ImportResultPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireAgent();
  requireCapability(session, "portfolio:write");
  const { id } = await params;
  const run = await getImport(session.organisationId, id);
  if (!run) notFound();
  const result = (run.result as StoredResult | null) ?? null;
  const rows = result?.rows ?? [];

  return (
    <main id="portal-main" tabIndex={-1} className="focus:outline-none mx-auto max-w-5xl px-4 pb-16 pt-6 sm:px-8 sm:pt-10">
      <Link href="/portal/portfolio/import/history" className="inline-flex min-h-11 items-center text-sm font-bold text-navy-900 underline">
        All imports
      </Link>
      <h1 className="mt-2 text-2xl font-black tracking-tight text-navy-900">{run.filename ?? "An import"}</h1>
      <p className="mt-1 text-sm text-navy-700">
        {run.createdAt.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/London" })}
        {run.source && run.source !== "default" ? ` · ${run.source}` : ""} · {run.rowCount} rows reviewed
      </p>
      <p className="mt-2 text-sm text-navy-900">
        {run.createdCount} added · {run.updatedCount} updated · {run.skippedCount} left alone · {run.failedCount} failed
      </p>
      {run.status === "running" && (
        <p className="mt-3 rounded-xl border border-flame-500 bg-flame-400/10 px-4 py-3 text-sm text-navy-900">
          This import did not report back, so what it did is not recorded. Upload the file again: the preview compares it with
          your portfolio.
        </p>
      )}

      {rows.length > 0 && (
        <ul className="mt-6 space-y-3" data-testid="import-rows">
          {rows.map((row) => (
            <li key={row.line} className="rounded-2xl border border-navy-200 bg-white p-4 text-sm">
              <p className="font-bold text-navy-900">
                Row {row.line}
                {row.address ? ` — ${row.address}` : ""}
                {row.reference ? ` (${row.reference})` : ""}
              </p>
              <p className="text-navy-700">
                {row.outcome === "created" && "Added."}
                {row.outcome === "updated" && "Updated."}
                {row.outcome === "skipped" && `Left alone — ${row.reason}`}
                {row.outcome === "failed" && `Did not go in — ${row.reason}`}
              </p>
              {row.outcome === "updated" && row.changes && row.changes.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {row.changes.map((change, index) => (
                    <li key={index} className="text-navy-900">
                      <span className="font-bold">{change.field}:</span> <span className="text-navy-700">was</span> {change.from}{" "}
                      <span className="text-navy-700">now</span> {change.to}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
