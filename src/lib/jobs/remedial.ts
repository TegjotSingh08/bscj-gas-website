/**
 * Further work found on a visit: what each stored row means, and what may be typed into one.
 *
 * It records what was found and what was agreed, and nothing else. Nothing here
 * says that work will put anything right, and nothing grades a danger: those are
 * the engineer's own gas safety procedures, which this does not replace.
 *
 * Pure, so the screens and the writes in `remedial-actions.ts` share one set of rules.
 */

import { poundsToPence } from "@/lib/invoices/model";

export type RemedialStatus = "recorded" | "awaiting_approval" | "approved" | "declined" | "completed";

/**
 * What a row means, in one word.
 *
 * The stored status has no "withdrawn". Saying no always carries a reason, so a
 * `declined` row without one is an item the office took back, and no typed
 * reason can be mistaken for it. If it had been agreed first, `approved_at`
 * still says when.
 */
export type RemedialState = "to_price" | "to_ask" | "awaiting" | "approved" | "declined" | "withdrawn" | "done" | "done_on_visit";

export type RemedialFacts = {
  status: RemedialStatus;
  estimatedCostPence: number | null;
  completedOnVisit: boolean;
  declinedReason: string | null;
};

export function remedialState(row: RemedialFacts): RemedialState {
  switch (row.status) {
    case "recorded":
      return row.estimatedCostPence === null ? "to_price" : "to_ask";
    case "awaiting_approval":
      return "awaiting";
    case "approved":
      return "approved";
    case "declined":
      return row.declinedReason === null ? "withdrawn" : "declined";
    case "completed":
      return row.completedOnVisit ? "done_on_visit" : "done";
  }
}

/** The statuses that still need somebody, so the job cannot close over them. */
export const OPEN_REMEDIAL_STATUSES = ["recorded", "awaiting_approval", "approved"] as const satisfies readonly RemedialStatus[];

export function isOpenRemedial(status: RemedialStatus): boolean {
  return (OPEN_REMEDIAL_STATUSES as readonly RemedialStatus[]).includes(status);
}

/**
 * What the engineer may put right without asking, in pence.
 *
 * The job's own figure overrides the agency's, including when it is nought. A
 * private customer has no standing authority, so everything is asked about.
 */
export function effectiveAuthority(input: { agentOrganisationId: string | null; jobAuthorityPence: number | null; organisationAuthorityPence: number | null }): number {
  if (input.agentOrganisationId === null) return 0;
  return Math.max(0, input.jobAuthorityPence ?? input.organisationAuthorityPence ?? 0);
}

export const MAX_FOUND = 200;
export const MAX_NOTES = 1000;
export const MAX_REASON = 500;
export const MAX_ANSWERED_BY = 80;

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

/** A required line of text. Too long is refused, never cut. */
export function checkText(raw: unknown, max: number, missing: string): Checked<string> {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (value === "") return { ok: false, error: missing };
  if (value.length > max) return { ok: false, error: `That is ${value.length} characters. Please keep it under ${max}.` };
  return { ok: true, value };
}

export function checkOptionalText(raw: unknown, max: number): Checked<string | null> {
  if (typeof raw !== "string" || raw.trim() === "") return { ok: true, value: null };
  return checkText(raw, max, "");
}

/** An estimate in pounds, as typed by the office. */
export function checkEstimate(raw: unknown): Checked<number> {
  const parsed = poundsToPence(typeof raw === "string" ? raw : "");
  if (!parsed.ok) return parsed;
  if (parsed.pence <= 0) return { ok: false, error: "Enter an estimate above £0." };
  return { ok: true, value: parsed.pence };
}

/** The figure a screen was showing, sent back so a changed one is noticed. Never used as the price. */
export function checkShownPence(raw: unknown): number | null {
  return typeof raw === "string" && /^\d{1,9}$/.test(raw) ? Number(raw) : null;
}

/** What the office reads. */
export const OFFICE_LABELS: Readonly<Record<RemedialState, string>> = {
  to_price: "Estimate needed",
  to_ask: "Not asked yet",
  awaiting: "Waiting for the agency",
  approved: "Approved, not done yet",
  declined: "Declined",
  withdrawn: "Withdrawn",
  done: "Done",
  done_on_visit: "Done on the visit",
};

/** What the engineer reads. No money, because an engineer is shown none. */
export const ENGINEER_LABELS: Readonly<Record<RemedialState, string>> = {
  to_price: "With the office",
  to_ask: "With the office",
  awaiting: "Waiting for an answer",
  approved: "Agreed, not done yet",
  declined: "Not agreed",
  withdrawn: "Withdrawn by the office",
  done: "Done",
  done_on_visit: "Done on the visit",
};

/** What the agency reads. The first two are never shown to it: the office has not asked yet. */
export const AGENCY_LABELS: Readonly<Record<RemedialState, string>> = {
  to_price: "With BSCJ",
  to_ask: "With BSCJ",
  awaiting: "Waiting for your answer",
  approved: "Approved, not done yet",
  declined: "Declined",
  withdrawn: "Withdrawn by BSCJ",
  done: "Done",
  done_on_visit: "Done on the visit",
};
