import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { CouldNotRead, Empty, Metric, OpsHeader, OpsPanel } from "@/components/ops/ui";
import { listKeysHeld } from "@/lib/access/service";
import { requireEngineer } from "@/lib/auth/session";
import { bookingConfig } from "@/lib/booking/config";
import { dayBoundsInZone, formatLongDate, isoDateInZone } from "@/lib/booking/time";
import { listOpenCertificates } from "@/lib/documents/engineer-certificates";
import { engineerView } from "@/lib/engineers/lead";
import { listDayJobs, listUpcomingJobs } from "@/lib/jobs/engineer-queries";
import { parseDay } from "@/lib/jobs/month-grid";
import { engineerFollowUps } from "@/lib/jobs/remedial-actions";
import { websiteVisitsFor } from "@/lib/ops/engineer-website-visits";
import { CertificateRow } from "./CertificateRow";
import { EngineerKeys } from "./EngineerKeys";
import { EngineerNav } from "./EngineerNav";
import { VisitCard, VisitRow, WebsiteRow } from "./Visits";

export const metadata: Metadata = {
  title: "Today",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

/** How many later visits are listed under today. The calendar and Jobs have the rest. */
const COMING_UP = 6;
/** And how many records. The tile says how many there are. */
const TO_FINISH = 3;
const urgency = (stage: string) => (stage === "sent_back" ? 0 : stage === "to_sign" ? 1 : 2);

/**
 * Today, and what is waiting.
 *
 * The visits in the order they happen with the access note and a number to ring on
 * the card, because this is read at a front door. Then the paperwork still owed,
 * then what is coming.
 *
 * **It shows what is given to the person signed in**, or every visit for a lead
 * engineer and the office. Which of those applies is read from the account on every
 * request; there is no parameter here that can widen it.
 *
 * No price, anywhere: the queries behind this page never load a money column at all.
 */
export default async function EngineerTodayPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireEngineer();
  const { user, scope } = session;

  // An old link to one day: the calendar shows days now.
  const asked = (await searchParams).date;
  const day = parseDay(asked);
  const now = new Date();
  const timeZone = bookingConfig.timeZone;
  const today = isoDateInZone(now, timeZone);
  if (day && day !== today) redirect(`/engineer/calendar?day=${day}`);

  const { lead, view } = await engineerView(session);
  const contact = lead ? "always" : "while_needed";
  const bounds = dayBoundsInZone(today, timeZone)!;

  const [jobs, upcoming, records, followUps, keys, website] = await Promise.all([
    listDayJobs(view, today, contact),
    listUpcomingJobs(view, bounds.end, COMING_UP, contact),
    // What this person has to write, so always their own.
    listOpenCertificates(scope),
    engineerFollowUps(user.id),
    listKeysHeld(user.id),
    websiteVisitsFor(lead, now),
  ]);

  const visits = website.status === "ok" ? website.visits : [];
  const websiteToday = visits.filter((v) => v.start >= bounds.start && v.start < bounds.end);
  const websiteLater = visits.filter((v) => v.start >= bounds.end).slice(0, COMING_UP);
  const done = jobs.filter((job) => job.completedAt !== null).length;
  const todayCount = jobs.length + websiteToday.length;
  // Whatever the office is waiting on first, then the latest visit: the one just done.
  const toDo = records?.filter((r) => r.stage !== "with_office").sort((a, b) => urgency(a.stage) - urgency(b.stage) || (b.appointmentStart?.getTime() ?? 0) - (a.appointmentStart?.getTime() ?? 0)) ?? null;
  const sentBack = toDo?.filter((r) => r.stage === "sent_back").length ?? 0;
  const later = [
    ...upcoming.map((job) => ({ at: job.appointmentStart!.getTime(), row: <VisitRow job={job} userId={user.id} withDay /> , key: job.id })),
    ...websiteLater.map((visit) => ({ at: visit.start.getTime(), row: <WebsiteRow visit={visit} withDay />, key: visit.reference })),
  ].sort((a, b) => a.at - b.at).slice(0, COMING_UP);

  return (
    <>
      <EngineerNav user={user} lead={lead} current="today" />
      <main className="mx-auto max-w-6xl px-4 pb-10 pt-6 sm:px-6 lg:pt-8">
        <OpsHeader title="Today" intro={formatLongDate(today, timeZone)} actions={<span className="hidden lg:block"><Link href="/engineer/calendar" className="ops-button">Open the calendar</Link></span>} />

        {/* A phone goes straight to the visits: each list below says how many it holds. */}
        <div className="mt-5 hidden sm:block"><div className="ops-tiles">
          <Metric label="Visits today" value={todayCount} note={done > 0 ? `${done} done` : todayCount === 0 ? "Nothing booked" : "Below, in order"} />
          <Metric label="Certificates to write" value={toDo === null ? null : toDo.length} note={sentBack > 0 ? `${sentBack} sent back to correct` : "Yours to finish and send"} href="/engineer/certificates" tone={toDo && toDo.length > 0 ? "warn" : undefined} />
          <Metric label="With the office" value={records === null ? null : records.length - toDo!.length} note="Sent, not issued yet" href="/engineer/certificates" />
        </div></div>

        <div className="ops-fit mt-4">
          <div className="ops-columns">
            <div className="grid content-start gap-4">
              <section aria-labelledby="visits">
                <h2 id="visits" className="text-base font-extrabold">Visits</h2>
                <div className="mt-3 grid gap-3">
                  {todayCount === 0 && <Empty>{lead ? "Nothing is booked today." : "Nothing is allocated to you today."}</Empty>}
                  {jobs.map((job) => <VisitCard key={job.id} job={job} userId={user.id} />)}
                  {websiteToday.map((visit) => <WebsiteRow key={visit.reference} visit={visit} />)}
                  {website.status === "unavailable" && <CouldNotRead what="Bookings from the website" />}
                </div>
              </section>

              <OpsPanel title={toDo && toDo.length > TO_FINISH ? `Certificates to finish (${toDo.length})` : "Certificates to finish"} id="to-finish" action={{ href: "/engineer/certificates", label: "All certificates" }}>
                {toDo === null ? <CouldNotRead what="Your certificates" /> : toDo.length === 0 ? <Empty>Nothing to write. A visit appears here once you start it.</Empty> : (
                  <ul className="grid gap-2">{toDo.slice(0, TO_FINISH).map((record) => <li key={record.jobId}><CertificateRow record={record} userId={user.id} office={user.role === "admin"} lead={lead} /></li>)}</ul>
                )}
              </OpsPanel>
            </div>

            <div className="grid content-start gap-4">
              <OpsPanel title="Coming up" id="coming-up" action={{ href: "/engineer/jobs", label: "All jobs" }}>
                {later.length === 0 ? <Empty>{lead ? "Nothing is booked after today." : "Nothing is allocated to you after today."}</Empty> : (
                  <ul className="grid gap-2">{later.map(({ key, row }) => <li key={key}>{row}</li>)}</ul>
                )}
              </OpsPanel>

              {(followUps === null || followUps.length > 0) && (
                <OpsPanel title="Further work found, not finished" id="follow-ups">
                  {followUps === null ? <CouldNotRead what="Visits with further work" /> : (
                    <ul className="grid gap-2">
                      {followUps.map((job) => (
                        <li key={job.id}>
                          <Link href={`/engineer/jobs/${job.id}`} className="ops-panel ops-row block min-h-12 px-4 py-3 text-sm">
                            <span className="font-bold">{[job.houseOrName, job.street].filter(Boolean).join(" ")}, {job.postcode}</span>
                            <span className="ops-muted mt-0.5 block">{job.hasOpen ? "Waiting on the office" : "Settled. You can record the job as done"}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </OpsPanel>
              )}

              {(keys === null || keys.length > 0) && (
                <OpsPanel title="Keys you have to return" id="keys-held">
                  {keys === null ? <CouldNotRead what="Keys to return" /> : (
                    <ul className="grid gap-3">
                      {keys.map((set) => (
                        <li key={set.jobId} className="ops-inset p-4 text-sm [overflow-wrap:anywhere]">
                          <p className="font-bold">{set.property}</p>
                          <p className="ops-muted">{set.reference}{set.keyReference ? ` · keys marked ${set.keyReference}` : ""}</p>
                          {set.returnInstructions && <p className="mt-2">{set.returnInstructions}</p>}
                          {set.collectionAddress && <p className="mt-2">Collected from {set.collectionAddress}{set.collectionHours ? `, open ${set.collectionHours}` : ""}</p>}
                          {set.contactPhone && <a href={`tel:${set.contactPhone}`} className="ops-button mt-2">Ring {set.contactName ?? "the key holder"} · {set.contactPhone}</a>}
                          <EngineerKeys jobId={set.jobId} collected returned={false} />
                        </li>
                      ))}
                    </ul>
                  )}
                </OpsPanel>
              )}
            </div>
          </div>
        </div>
      </main>
    </>
  );
}
