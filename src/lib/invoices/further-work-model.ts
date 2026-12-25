import type { RemedialState } from "@/lib/jobs/remedial";
import { formatPence } from "./model";

/**
 * Which further work may be charged, and in what words. Pure: the loading and the writes are in `further-work.ts`.
 *
 * One state is billable: approved at a figure, then marked as done by the office. The figure charged is the one that
 * was approved, to the penny; nothing here works one out, rounds one or takes one from a screen.
 */

/**
 * Whether the person or business being invoiced has agreed to pay.
 *
 * Permission to do the work and agreeing to pay for it are two things. An agency's answer binds the agency; it says
 * nothing about a landlord's money. So the approval is enough only when the payer is whoever gave it. For anybody
 * else there has to be a record, for that payer and that amount.
 */
export type PayerStanding =
  | { kind: "approver" }
  | { kind: "agreed"; payerName: string; basis: PayerBasis; givenBy: string; givenOn: string }
  | { kind: "unconfirmed"; payerName: string };

/** What the office was shown. Kept apart, because "the agency may spend for them" is a claim about somebody else. */
export const PAYER_BASES = {
  payer: "The payer agreed themselves",
  authority: "The agency showed that it may agree this for the payer",
} as const;
export type PayerBasis = keyof typeof PAYER_BASES;
export const isPayerBasis = (value: unknown): value is PayerBasis => typeof value === "string" && Object.hasOwn(PAYER_BASES, value);

export type FurtherWorkFacts = {
  payer: PayerStanding;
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

/** Why it waits, and what would settle it. */
export const payerMissing = (payerName: string) =>
  `The invoice goes to ${payerName}, and there is no record that they agreed to pay for this. Record it on the job page before charging it.`;

const payerEvidence = (payer: PayerStanding) =>
  payer.kind === "agreed"
    ? `${payer.basis === "payer" ? `${payer.payerName} agreed to pay` : `Agreed for ${payer.payerName} on authority the agency showed`}: ${payer.givenBy}, ${day(new Date(`${payer.givenOn}T12:00:00Z`))}.`
    : "";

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
      return no(item.payer.kind === "unconfirmed" ? `Approved, but not marked as done. ${payerMissing(item.payer.payerName)}` : "Approved, but not marked as done.");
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
      if (item.payer.kind === "unconfirmed") return no(payerMissing(item.payer.payerName), true);
      const by = item.approvedByName ?? "a user since removed";
      const approved = item.isAgency
        ? `Approved at ${formatPence(pence)} on ${day(item.approvedAt)} by ${by}.`
        : `Customer’s approval at ${formatPence(pence)} recorded on ${day(item.approvedAt)} by ${by}.`;
      const done = item.completedAt
        ? `Marked as done on ${day(item.completedAt)}${item.completedByName ? ` by ${item.completedByName}` : ""}.`
        : "Marked as done; the date was not kept.";
      return { billable: true, description: furtherWorkDescription(item.description), pence, evidence: [approved, payerEvidence(item.payer), done].filter(Boolean).join(" ") };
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
