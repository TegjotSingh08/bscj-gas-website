import type { PillTone } from "@/components/ui/Pill";
import type { DueBucket } from "@/lib/compliance/due-work";

/**
 * How the agency dashboard words and groups things it already has.
 *
 * Pure on purpose: it takes rows the existing queries return and decides only
 * presentation — wording, tone, order and how many to show. It reads no data,
 * calculates no due date and invents no status; a due date is what is on file and
 * a job's state is the lifecycle's own.
 */

export function longDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
}

/** "12 November 2026 — in 8 days", "… — 3 days overdue", or "No date on file". */
export function dueWording(dueDate: string | null, today: string): string {
  if (!dueDate) return "No date on file";
  const days = daysBetween(today, dueDate);
  if (days < 0) return `${shortDate(dueDate)} — ${-days} day${days === -1 ? "" : "s"} overdue`;
  if (days === 0) return `${shortDate(dueDate)} — due today`;
  return `${shortDate(dueDate)} — in ${days} day${days === 1 ? "" : "s"}`;
}

export function bucketPill(bucket: DueBucket): { tone: PillTone; label: string } {
  switch (bucket) {
    case "overdue":
      return { tone: "attention", label: "Overdue" };
    case "in_range":
      return { tone: "waiting", label: "Due soon" };
    case "unknown":
      return { tone: "neutral", label: "No date on file" };
    default:
      return { tone: "neutral", label: "Later" };
  }
}

const CLOSED = new Set(["completed", "cancelled"]);

export function isOpenJob(status: string): boolean {
  return !CLOSED.has(status);
}

/** Tone for a job's state. The words come from `customerStatusLabel`; this only colours them. */
export function jobTone(status: string): PillTone {
  switch (status) {
    case "remedial_required":
      return "attention";
    case "in_progress":
    case "engineer_assigned":
    case "scheduled":
      return "active";
    default:
      return "waiting";
  }
}

/** The open jobs, in the order given, capped. */
export function openJobs<T extends { lifecycleStatus: string }>(jobs: readonly T[], limit: number): { shown: T[]; total: number } {
  const open = jobs.filter((job) => isOpenJob(job.lifecycleStatus));
  return { shown: open.slice(0, limit), total: open.length };
}

/**
 * How a renewal row says that work already covers it. Only a state that means an
 * appointment exists is called "booked"; a request that has merely been received,
 * or access that is arranged but not yet fixed to a time, says so.
 */
export function renewalWorkLabel(status: string): string {
  switch (status) {
    case "scheduled":
    case "engineer_assigned":
      return "Work booked";
    case "in_progress":
      return "Visit in progress";
    case "remedial_required":
      return "Further work needed";
    case "awaiting_scheduling":
      return "Access arranged";
    default:
      return "Request received";
  }
}

/** `2026-11-07` or a Date → `7 Nov 2026`, in UK time. One format for every date a person reads in the portal. */
export function shortDate(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const date = typeof value === "string" ? new Date(`${value.slice(0, 10)}T12:00:00Z`) : value;
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" }).format(date);
}
