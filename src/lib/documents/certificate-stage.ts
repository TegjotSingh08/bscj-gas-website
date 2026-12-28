/** Where one visit's gas safety record has got to, from what is stored. Pure. */

export type CertificateStage = "sent_back" | "to_write" | "draft" | "to_sign" | "with_office" | "issued";

export type StageFacts = {
  /** The office's reason, while a record it sent back is unanswered. */
  returnReason: string | null;
  /** A filed record the office has neither released nor sent back. */
  waitingDocumentId: string | null;
  released: boolean;
  draftStarted: boolean;
  /** Everything is filled in and only the engineer's signature is missing. */
  readyToSign: boolean;
};

export function certificateStage(facts: StageFacts): CertificateStage {
  if (facts.returnReason !== null) return "sent_back";
  if (facts.waitingDocumentId !== null) return "with_office";
  if (facts.released) return "issued";
  if (facts.readyToSign) return "to_sign";
  return facts.draftStarted ? "draft" : "to_write";
}

export const STAGE_LABELS: Readonly<Record<CertificateStage, string>> = {
  sent_back: "Sent back to correct",
  to_write: "To write",
  draft: "Draft",
  to_sign: "Ready to sign",
  with_office: "With the office",
  issued: "Issued",
};
