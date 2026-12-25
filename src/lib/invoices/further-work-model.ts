import type { RemedialState } from "@/lib/jobs/remedial";
import { formatPence } from "./model";

/**
 * Which further work may be charged, and in what words. Pure: the loading and the writes are in `further-work.ts`.
 *
 * One state is billable: approved at a figure, then marked as done by the office. The figure charged is the one that
 * was approved, to the penny; nothing here works one out, rounds one or takes one from a screen.
 */

export type FurtherWorkFacts = {
  state: RemedialState;
  description: string;
  /** `remedial.estimated_cost_pence`. Fixed once it has been answered. */
  approvedPence: number | null;
  approvedAt: Date | null;
  approvedByName: string | null;
  completedAt: Date | null;
  completedByName: string | null;
  /** The agency answered for itself; a private customer's answer was written down by the office. */
  isAgency: boolean;
  askedAgain: boolean;
};

export type FurtherWorkVerdict =
  | { billable: true; description: string; pence: number; evidence: string }
  /** `needsPerson`: work that was done and may be owed for, but that nothing here may put a price on. */
  | { billable: false; needsPerson: boolean; reason: string };

const day = (value: Date) => value.toLocaleDateString("en-GB", { timeZone: "Europe/London", dateStyle: "medium" });

/** The words on the invoice. The same item always reads the same, so a line can be checked against its item. */
export const furtherWorkDescription = (description: string) => `Approved further work: ${description}`;

export function furtherWorkVerdict(item: FurtherWorkFacts): FurtherWorkVerdict {
  const no = (reason: string, needsPerson = false): FurtherWorkVerdict => ({ billable: false, needsPerson, reason });
  if (item.askedAgain) return no("Asked again as a later item, so this one is not charged.");

  switch (item.state) {
    case "to_price":
      return no("No estimate has been entered and nobody has approved it.");
    case "to_ask":
    case "awaiting":
      return no("Nobody has approved it yet.");
    case "approved":
      return no("Approved, but not marked as done.");
    case "declined":
      return no("Declined.");
    case "withdrawn":
      return no("Withdrawn.");
    case "done_on_visit":
      return no("Done on the visit without an approved amount. Decide by hand whether to charge for it.", true);
    case "done": {
      const pence = item.approvedPence;
      if (item.approvedAt === null) return no("Marked as done, but no approval is on record. Check it by hand.", true);
      if (pence === null || !Number.isInteger(pence) || pence <= 0) return no("Marked as done, but no approved amount is on record. Check it by hand.", true);
      const by = item.approvedByName ?? "a user since removed";
      const approved = item.isAgency
        ? `Approved at ${formatPence(pence)} on ${day(item.approvedAt)} by ${by}.`
        : `Customer’s approval at ${formatPence(pence)} recorded on ${day(item.approvedAt)} by ${by}.`;
      const done = item.completedAt
        ? `Marked as done on ${day(item.completedAt)}${item.completedByName ? ` by ${item.completedByName}` : ""}.`
        : "Marked as done; the date was not kept.";
      return { billable: true, description: furtherWorkDescription(item.description), pence, evidence: `${approved} ${done}` };
    }
  }
}

/** Anything on the job that means a person, not the automatic invoicing, decides what is charged. */
export const needsOfficeInvoice = (verdict: FurtherWorkVerdict) => verdict.billable || verdict.needsPerson;

export const SEPARATE_INVOICE = "Needs a separate invoice: not supported yet, deal with it by hand.";

/** Where one item stands with billing, in a sentence for the office. */
export function furtherWorkBilling(input: {
  verdict: FurtherWorkVerdict;
  /** The live invoice this item is charged on. */
  claim: { status: string; number: string | null } | null;
  /** The live invoice its job is on, whether or not the item is. */
  jobInvoice: { status: string } | null;
}): string {
  const { verdict, claim, jobInvoice } = input;
  if (claim) return claim.status === "draft" ? "On the draft invoice for this job." : `Charged on invoice ${claim.number ?? "(no number)"}.`;
  if (!verdict.billable) return `Not on an invoice. ${verdict.reason}`;
  if (!jobInvoice) return "It goes on this job’s draft invoice, for the office to check.";
  if (jobInvoice.status === "draft") return "Left off the draft invoice for this job.";
  return SEPARATE_INVOICE;
}
