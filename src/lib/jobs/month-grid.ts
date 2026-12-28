/**
 * A month as weeks of days, Monday first. Pure calendar arithmetic, in UTC, on
 * plain dates: no time zone can move a day here.
 */

export type MonthDay = { iso: string; day: number; inMonth: boolean };

const iso = (date: Date) => date.toISOString().slice(0, 10);

/** `2026-12` when it is a real month, else null. */
export function parseMonth(value: unknown): string | null {
  return typeof value === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(value) ? value : null;
}

/** A real date, else null: 31 February is not one. */
export function parseDay(value: unknown): string | null {
  if (typeof value !== "string" || !/^20\d{2}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && iso(date) === value ? value : null;
}

export function stepMonth(month: string, by: number): string {
  const [year, number] = month.split("-").map(Number);
  return iso(new Date(Date.UTC(year!, number! - 1 + by, 1))).slice(0, 7);
}

export function monthLabel(month: string): string {
  return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
}

/** Whole weeks covering the month: four to six of them. */
export function monthWeeks(month: string): MonthDay[][] {
  const first = new Date(`${month}-01T00:00:00Z`);
  const cursor = new Date(first);
  cursor.setUTCDate(1 - ((first.getUTCDay() + 6) % 7));
  const weeks: MonthDay[][] = [];
  do {
    const week: MonthDay[] = [];
    for (let i = 0; i < 7; i += 1) {
      const day = iso(cursor);
      week.push({ iso: day, day: cursor.getUTCDate(), inMonth: day.startsWith(month) });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    weeks.push(week);
  } while (iso(cursor).startsWith(month));
  return weeks;
}
