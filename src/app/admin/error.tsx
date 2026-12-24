"use client";

import Link from "next/link";

/**
 * When an office page fails outright. It says nothing was shown rather than
 * showing part of a page that might be read as complete, and it never prints
 * the error, which could carry a customer's details.
 */
export default function AdminError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto max-w-xl px-4 py-16">
      <div className="ops-panel p-6" role="alert">
        <h1 className="text-xl font-extrabold">This page could not be loaded</h1>
        <p className="mt-2 text-sm leading-relaxed">Nothing was changed. If you had just pressed a button, check the job before pressing it again.</p>
        <div className="mt-5 flex flex-wrap gap-2">
          <button type="button" onClick={reset} className="ops-button" data-variant="primary">Try again</button>
          <Link href="/admin" className="ops-button">Overview</Link>
        </div>
      </div>
    </main>
  );
}
