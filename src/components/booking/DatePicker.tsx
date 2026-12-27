"use client";

import { useMemo, useState } from "react";

import { initialCalendarMonth } from "@/lib/booking/calendar-month";
import { bookingConfig } from "@/lib/booking/config";
import { business } from "@/lib/business";
import type { DayAvailability } from "./BookingFlow";

const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Days in a month, without constructing timezone-sensitive Date objects. */
function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Monday-first index (0 = Monday) of the 1st of the month. */
function firstWeekdayOffset(year: number, month: number): number {
  const sundayFirst = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  return (sundayFirst + 6) % 7;
}

function isoFor(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function monthLabel(year: number, month: number): string {
  return new Intl.DateTimeFormat("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, 1)));
}

export function DatePicker({
  loading,
  days,
  availableDates,
  selectedDate,
  changingTime = false,
  onSelect,
}: {
  loading: boolean;
  days: DayAvailability[];
  availableDates: string[];
  selectedDate: string | null;
  /** True when the customer already holds a slot and is browsing alternatives. */
  changingTime?: boolean;
  onSelect: (date: string) => void;
}) {
  const bookableRange = useMemo(() => days.map((day) => day.date), [days]);
  const firstBookable = bookableRange[0];
  const lastBookable = bookableRange[bookableRange.length - 1];

  /*
    Which month to open on.

    This used to read the browser's UTC fields when nothing had loaded yet,
    which is the state every customer is in: availability is fetched after
    mount, so the fallback decides what they see first. Britain is an hour
    ahead of UTC from late March to late October, so between 00:00 and 01:00
    the UTC date is still yesterday — and on 1 September the picker opened on
    August, on every refresh, because it was arithmetic rather than stale
    state. In winter UTC and London agree, which is why it took a summer month
    boundary to surface it.

    The month a customer sees is now the month it is in Wolverhampton. See
    lib/booking/calendar-month.ts.
  */
  const initialMonth = useMemo(
    () =>
      initialCalendarMonth({
        selectedDate,
        firstBookable,
        now: new Date(),
        timeZone: bookingConfig.timeZone,
      }),
    [selectedDate, firstBookable],
  );

  /*
    Seeded once, deliberately. `initialMonth` is recomputed when availability
    arrives, but re-syncing `view` to it would drag a customer who had paged
    forward to October back to September every time availability refreshed.
    It does not need to: the fallback and the server's first offered date are
    both derived in Europe/London, so they agree by construction — which is
    asserted directly in calendar-month.test.ts.
  */
  const [view, setView] = useState(initialMonth);

  const availableSet = useMemo(() => new Set(availableDates), [availableDates]);
  const slotCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const day of days) map.set(day.date, day.slots.length);
    return map;
  }, [days]);

  const cells = useMemo(() => {
    const offset = firstWeekdayOffset(view.year, view.month);
    const total = daysInMonth(view.year, view.month);
    const list: (string | null)[] = Array.from({ length: offset }, () => null);
    for (let day = 1; day <= total; day += 1) {
      list.push(isoFor(view.year, view.month, day));
    }
    return list;
  }, [view]);

  const canGoPrevious =
    !!firstBookable &&
    isoFor(view.year, view.month, 1) > firstBookable.slice(0, 8) + "01";
  const canGoNext =
    !!lastBookable &&
    isoFor(view.year, view.month, daysInMonth(view.year, view.month)) <
      lastBookable;

  function shiftMonth(direction: -1 | 1) {
    setView((current) => {
      const month = current.month + direction;
      if (month < 1) return { year: current.year - 1, month: 12 };
      if (month > 12) return { year: current.year + 1, month: 1 };
      return { year: current.year, month };
    });
  }

  if (loading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="rounded-2xl border border-navy-100 bg-white p-4 sm:p-5"
      >
        <p className="flex items-center gap-2 text-sm font-semibold text-navy-700">
          <span
            aria-hidden="true"
            className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-navy-200 border-t-flame-500"
          />
          Checking live availability…
        </p>
        {/*
          Two rows, not four. A full 28-cell skeleton stood 300px tall — 53% of
          a 320x568 viewport — for a wait measured locally at around half a
          second. It suggested far more was loading than actually was.
        */}
        <div className="mt-3 grid grid-cols-7 gap-1" aria-hidden="true">
          {Array.from({ length: 14 }).map((_, index) => (
            <div
              key={index}
              className="h-10 animate-pulse rounded-lg bg-navy-50"
            />
          ))}
        </div>
      </div>
    );
  }

  /*
    Nothing free anywhere in the bookable range. Without this the customer sees
    a calendar of grey dates and a line about orange ones that are not there.
    Someone browsing for a different time keeps the calendar: their own
    appointment is still held.
  */
  if (availableDates.length === 0 && !changingTime) {
    return (
      <section
        aria-labelledby="no-dates"
        className="rounded-2xl border border-navy-200 bg-navy-50 p-[min(1.25rem,6vw)] sm:p-7"
      >
        <h2 id="no-dates" className="text-xl font-extrabold text-navy-900">
          No online appointments are free at the moment
        </h2>
        <p role="status" className="mt-2 text-base leading-relaxed text-navy-800">
          Call or WhatsApp us and we will find you a time.
        </p>
        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <a
            href={business.phoneHref}
            data-analytics-id="no-dates-call"
            className="inline-flex min-h-12 items-center justify-center rounded-xl bg-navy-900 px-6 py-3 text-center text-base font-bold text-white hover:bg-navy-800"
          >
            Call {business.phoneDisplay}
          </a>
          <a
            href={business.whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            data-analytics-id="no-dates-whatsapp"
            className="inline-flex min-h-12 items-center justify-center rounded-xl border-2 border-trust-600 px-6 py-3 text-center text-base font-bold text-trust-600"
          >
            WhatsApp us
          </a>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="choose-date">
      <h2 id="choose-date" className="text-xl font-extrabold text-navy-900">
        {changingTime ? "Choose a different date" : "Choose a date"}
      </h2>
      <p className="mt-1 text-sm text-navy-600">
        Dates shown in orange have appointments free.
      </p>

      {changingTime && (
        <p className="mt-3 rounded-xl bg-navy-50 px-4 py-3 text-sm leading-relaxed text-navy-800">
          Your current appointment stays reserved while you look. It is only
          given up once a new time is successfully reserved — and if you change
          your mind, use <strong>Keep this time</strong> above.
        </p>
      )}

      <div className="mt-3 rounded-2xl border border-navy-100 bg-white p-[min(0.75rem,3.75vw)] shadow-sm sm:mt-4 sm:p-5">
        <div className="flex items-center justify-between gap-[min(0.5rem,2.5vw)]">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            disabled={!canGoPrevious}
            className="flex h-11 w-11 min-w-[min(2.75rem,10vw)] items-center justify-center rounded-lg border border-navy-200 text-lg font-bold text-navy-800 disabled:opacity-30"
            aria-label="Previous month"
          >
            ‹
          </button>
          <p
            aria-live="polite"
            className="text-base font-extrabold text-navy-900"
          >
            {monthLabel(view.year, view.month)}
          </p>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            disabled={!canGoNext}
            className="flex h-11 w-11 min-w-[min(2.75rem,10vw)] items-center justify-center rounded-lg border border-navy-200 text-lg font-bold text-navy-800 disabled:opacity-30"
            aria-label="Next month"
          >
            ›
          </button>
        </div>

        <div className="mt-4 grid grid-cols-7 gap-[min(0.25rem,1.25vw)] text-center sm:gap-1.5">
          {WEEKDAY_LABELS.map((label) => (
            <span
              key={label}
              className="pb-1 text-[11px] font-bold uppercase tracking-wide text-navy-500"
            >
              {label.slice(0, 1)}
              <span className="sr-only">{label}</span>
            </span>
          ))}

          {cells.map((iso, index) => {
            if (!iso) return <span key={`pad-${index}`} />;

            const dayNumber = Number(iso.slice(-2));
            const isAvailable = availableSet.has(iso);
            const isSelected = iso === selectedDate;
            const count = slotCounts.get(iso) ?? 0;

            return (
              <button
                key={iso}
                type="button"
                disabled={!isAvailable}
                onClick={() => onSelect(iso)}
                aria-label={
                  isAvailable
                    ? `${dayNumber} ${monthLabel(view.year, view.month)}, ${count} appointment${count === 1 ? "" : "s"} available`
                    : `${dayNumber} ${monthLabel(view.year, view.month)}, no availability`
                }
                aria-pressed={isSelected}
                className={[
                  "flex h-12 flex-col items-center justify-center rounded-lg text-sm font-bold transition",
                  isSelected
                    ? "bg-navy-900 text-white"
                    : isAvailable
                      ? "bg-flame-500/10 text-navy-900 ring-1 ring-flame-500 hover:bg-flame-500 hover:text-navy-900"
                      : "text-navy-300",
                ].join(" ")}
              >
                {dayNumber}
                {isAvailable && (
                  <span
                    aria-hidden="true"
                    className={[
                      "mt-0.5 h-1 w-1 rounded-full",
                      isSelected ? "bg-flame-400" : "bg-flame-500",
                    ].join(" ")}
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {availableDates.length === 0 && (
        <p className="mt-4 rounded-xl bg-navy-50 px-4 py-3 text-sm leading-relaxed text-navy-800">
          There are no free appointments in the next few weeks. Please call or
          WhatsApp us and we will find you a time.
        </p>
      )}
    </section>
  );
}
