import type { Metadata } from "next";
import Link from "next/link";

import { CouldNotRead, Empty, OpsHeader } from "@/components/ops/ui";
import { requireEngineer } from "@/lib/auth/session";
import { engineerView } from "@/lib/engineers/lead";
import { JOB_LISTS, JOBS_PER_PAGE, listEngineerJobs, type JobListName } from "@/lib/jobs/engineer-queries";
import { websiteVisitsFor } from "@/lib/ops/engineer-website-visits";
import { EngineerNav } from "../EngineerNav";
import { VisitRow, WebsiteRow } from "../Visits";

export const metadata: Metadata = {
  title: "Jobs",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

const LABELS: Record<JobListName, string> = { upcoming: "To do", done: "Done", all: "Everything" };
const EMPTY: Record<JobListName, string> = { upcoming: "Nothing to do.", done: "Nothing finished yet.", all: "No jobs yet." };

/** Every job this person may see, to do or done, with a search. */
export default async function EngineerJobsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireEngineer();
  const { user, scope } = session;
  const { lead, view } = await engineerView(session);
  const asked = await searchParams;
  const text = (key: string) => (typeof asked[key] === "string" ? asked[key].trim() : "");

  const list = JOB_LISTS.find((name) => name === text("list")) ?? "upcoming";
  const search = text("q").slice(0, 80);
  const onlyMine = lead && user.role === "engineer" && text("who") === "me";
  const page = Math.max(0, Math.min(1000, Number.parseInt(text("page") || "1", 10) - 1 || 0));

  const [{ rows, total }, website] = await Promise.all([
    listEngineerJobs(onlyMine ? scope : view, { list, search, page, contact: lead ? "always" : "while_needed" }),
    websiteVisitsFor(lead && !onlyMine && list !== "done" && page === 0),
  ]);
  const wanted = search.toLowerCase().replace(/\s/g, "");
  const visits = website.status === "ok" ? website.visits.filter((v) => !wanted || [v.address, v.customerName, v.reference].join("").toLowerCase().replace(/\s/g, "").includes(wanted)) : [];

  const href = (changes: Record<string, string>) => {
    const query = new URLSearchParams(Object.entries({ list, q: search, who: onlyMine ? "me" : "", ...changes }).filter(([, value]) => value !== ""));
    return `/engineer/jobs?${query}`;
  };
  const pages = Math.max(1, Math.ceil(total / JOBS_PER_PAGE));

  return (
    <>
      <EngineerNav user={user} lead={lead} current="jobs" />
      <main className="mx-auto max-w-4xl px-4 pb-10 pt-6 sm:px-6 lg:pt-8">
        <OpsHeader title="Jobs" intro={lead ? "Every job, whoever it is given to." : "The jobs given to you."} />

        <nav aria-label="Which jobs" className="mt-5 flex flex-wrap gap-2">
          {JOB_LISTS.map((name) => <Link key={name} href={href({ list: name })} aria-current={name === list ? "page" : undefined} className="ops-chip">{LABELS[name]}</Link>)}
          {lead && user.role === "engineer" && <Link href={href({ who: onlyMine ? "" : "me" })} aria-current={onlyMine ? "page" : undefined} className="ops-chip">Only mine</Link>}
        </nav>

        <form action="/engineer/jobs" className="mt-3 flex flex-wrap items-end gap-2">
          <input type="hidden" name="list" value={list} />
          {onlyMine && <input type="hidden" name="who" value="me" />}
          <label className="min-w-0 flex-1 basis-56 text-sm font-semibold">
            Find a job
            <input type="search" name="q" defaultValue={search} placeholder={lead ? "Address, postcode, name or reference" : "Address, postcode or reference"} className="mt-1 block min-h-11 w-full rounded-xl border px-3 text-base" />
          </label>
          <button type="submit" className="ops-button">Search</button>
          {search && <Link href={href({ q: "" })} className="ops-button">Clear</Link>}
        </form>

        {website.status === "unavailable" && <div className="mt-4"><CouldNotRead what="Bookings from the website" /></div>}
        {visits.length > 0 && (
          <section aria-labelledby="from-website" className="mt-6">
            <h2 id="from-website" className="text-base font-extrabold">Booked on the website</h2>
            <p className="ops-muted mt-1 text-sm">The office adds each of these to the jobs before a visit can be recorded here.</p>
            <ul className="mt-3 grid gap-2">{visits.map((visit) => <li key={visit.reference}><WebsiteRow visit={visit} withDay /></li>)}</ul>
          </section>
        )}

        <section aria-labelledby="job-list" className="mt-6">
          <h2 id="job-list" className="text-base font-extrabold">{LABELS[list]} <span className="ops-muted font-semibold">({total})</span></h2>
          {rows.length === 0 ? <div className="mt-3"><Empty>{search ? `No job matches “${search}”.` : EMPTY[list]}</Empty></div> : (
            <ul className="mt-3 grid gap-2">{rows.map((job) => <li key={job.id}><VisitRow job={job} userId={user.id} withDay /></li>)}</ul>
          )}
          {pages > 1 && (
            <nav aria-label="Pages" className="mt-4 flex items-center gap-3 text-sm">
              {page > 0 && <Link href={href({ page: String(page) })} className="ops-button">Earlier page</Link>}
              <span>Page {page + 1} of {pages}</span>
              {page + 1 < pages && <Link href={href({ page: String(page + 2) })} className="ops-button">Next page</Link>}
            </nav>
          )}
        </section>
      </main>
    </>
  );
}
