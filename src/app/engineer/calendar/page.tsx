import type { Metadata } from "next";
import Link from "next/link";

import { CouldNotRead, Empty, OpsHeader } from "@/components/ops/ui";
import { Icon } from "@/components/ui/Icon";
import { requireEngineer } from "@/lib/auth/session";
import { bookingConfig } from "@/lib/booking/config";
import { dayBoundsInZone, formatLongDate, isoDateInZone, timeLabelInZone } from "@/lib/booking/time";
import { engineerView } from "@/lib/engineers/lead";
import { listJobsBetween, type EngineerJobRow } from "@/lib/jobs/engineer-queries";
import { monthLabel, monthWeeks, parseDay, parseMonth, stepMonth } from "@/lib/jobs/month-grid";
import { websiteVisitsFor, type WebsiteVisit } from "@/lib/ops/engineer-website-visits";
import { EngineerNav } from "../EngineerNav";
import { VisitCard, WebsiteRow } from "../Visits";

export const metadata: Metadata = {
  title: "Calendar",
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** Lines that fit in a day on a wide screen. The day itself lists them all. */
const SHOWN = 3;

type Entry = { at: number; time: string; where: string; kind: "job" | "done" | "website" };

/** A month of visits. Tap a day and it opens underneath. */
export default async function EngineerCalendarPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireEngineer();
  const { user } = session;
  const { lead, view } = await engineerView(session);
  const asked = await searchParams;

  const timeZone = bookingConfig.timeZone;
  const now = new Date();
  const today = isoDateInZone(now, timeZone);
  const askedDay = parseDay(asked.day);
  const month = parseMonth(asked.month) ?? (askedDay ?? today).slice(0, 7);
  const day = askedDay?.startsWith(month) ? askedDay : today.startsWith(month) ? today : null;

  const weeks = monthWeeks(month);
  const from = dayBoundsInZone(weeks[0]![0]!.iso, timeZone)!.start;
  const to = dayBoundsInZone(weeks.at(-1)![6]!.iso, timeZone)!.end;
  const [jobs, website] = await Promise.all([listJobsBetween(view, from, to, lead ? "always" : "while_needed"), websiteVisitsFor(lead, now)]);
  // A cancelled visit does not take up the day. It stays in Jobs, under Everything.
  const live = jobs.filter((job) => job.lifecycleStatus !== "cancelled");
  const visits = website.status === "ok" ? website.visits.filter((v) => v.start >= from && v.start < to) : [];

  const days = new Map<string, Entry[]>();
  const put = (start: Date, where: string, kind: Entry["kind"]) => {
    const key = isoDateInZone(start, timeZone);
    days.set(key, [...(days.get(key) ?? []), { at: start.getTime(), time: timeLabelInZone(start, timeZone), where, kind }]);
  };
  for (const job of live) put(job.appointmentStart!, `${[job.houseOrName, job.street].filter(Boolean).join(" ")} ${job.postcode}`, job.lifecycleStatus === "completed" ? "done" : "job");
  for (const visit of visits) put(visit.start, visit.address ?? visit.reference, "website");
  for (const list of days.values()) list.sort((a, b) => a.at - b.at);

  const inMonth = [...days].filter(([iso]) => iso.startsWith(month)).reduce((n, [, list]) => n + list.length, 0);
  const on = (start: Date | null) => start !== null && isoDateInZone(start, timeZone) === day;

  return (
    <>
      <EngineerNav user={user} lead={lead} current="calendar" />
      <main className="mx-auto max-w-6xl px-4 pb-10 pt-6 sm:px-6 lg:pt-8">
        <OpsHeader
          title={monthLabel(month)}
          intro={<span role="status">{inMonth === 0 ? "No visits this month." : `${inMonth} ${inMonth === 1 ? "visit" : "visits"} this month.`}{lead ? " Everybody’s visits, and bookings from the website." : " The visits given to you."}</span>}
          actions={
            <nav aria-label="Month" className="flex flex-wrap gap-2">
              <Link href={`/engineer/calendar?month=${stepMonth(month, -1)}`} className="ops-button" rel="prev"><Icon name="back" className="h-4 w-4" />{monthLabel(stepMonth(month, -1)).split(" ")[0]}</Link>
              {!today.startsWith(month) && <Link href="/engineer/calendar" className="ops-button">This month</Link>}
              <Link href={`/engineer/calendar?month=${stepMonth(month, 1)}`} className="ops-button" rel="next">{monthLabel(stepMonth(month, 1)).split(" ")[0]}<Icon name="arrow" className="h-4 w-4" /></Link>
            </nav>
          }
        />
        {website.status === "unavailable" && <div className="mt-4"><CouldNotRead what="Bookings from the website" /></div>}

        <div className="mt-5 grid gap-6">
            <section aria-label={monthLabel(month)}>
              <div className="ops-month">
                {WEEKDAYS.map((name) => <span key={name} className="ops-weekday" aria-hidden="true">{name}</span>)}
                {weeks.flat().map(({ iso, day: number, inMonth: inside }) => {
                  const list = days.get(iso) ?? [];
                  return (
                    <Link
                      key={iso}
                      href={`/engineer/calendar?month=${iso.slice(0, 7)}&day=${iso}#day`}
                      className="ops-day"
                      data-outside={inside ? undefined : true}
                      data-chosen={iso === day || undefined}
                      aria-current={iso === today ? "date" : undefined}
                      aria-label={`${formatLongDate(iso, timeZone)}, ${list.length === 0 ? "no visits" : `${list.length} ${list.length === 1 ? "visit" : "visits"}`}`}
                    >
                      <span className="ops-daynum">{number}</span>
                      {list.length > 0 && <span className="ops-daycount">{list.length}</span>}
                      <span className="ops-dayvisits">
                        {list.slice(0, SHOWN).map((entry, index) => <span key={index} data-kind={entry.kind}><strong>{entry.time}</strong> {entry.where}</span>)}
                        {list.length > SHOWN && <span>+{list.length - SHOWN} more</span>}
                      </span>
                    </Link>
                  );
                })}
              </div>
              <p className="ops-muted mt-3 hidden text-xs md:block">Blue: to do. Green: done.{lead ? " Amber: booked on the website and not added by the office yet." : ""}</p>
            </section>

            <Day day={day} jobs={live.filter((job) => on(job.appointmentStart))} website={visits.filter((v) => on(v.start))} userId={user.id} timeZone={timeZone} />
        </div>
      </main>
    </>
  );
}

function Day({ day, jobs, website, userId, timeZone }: { day: string | null; jobs: EngineerJobRow[]; website: WebsiteVisit[]; userId: string; timeZone: string }) {
  return (
    <section id="day" aria-labelledby="day-title" className="scroll-mt-20">
      <h2 id="day-title" className="text-base font-extrabold">{day ? formatLongDate(day, timeZone) : "Choose a day"}</h2>
      <div className="mt-3 grid items-start gap-3 lg:grid-cols-2">
        {day === null ? <Empty>Tap a day to see its visits.</Empty> : jobs.length + website.length === 0 && <Empty>No visits on this day.</Empty>}
        {jobs.map((job) => <VisitCard key={job.id} job={job} userId={userId} />)}
        {website.map((visit) => <WebsiteRow key={visit.reference} visit={visit} />)}
      </div>
    </section>
  );
}
