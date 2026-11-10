export type PillTone = "attention" | "active" | "waiting" | "neutral";

const TONES: Record<PillTone, { box: string; dot: string }> = {
  /** Something a person should look at. Never used for decoration. */
  attention: { box: "bg-flame-400/20 text-flame-700 ring-1 ring-inset ring-flame-500/40", dot: "bg-flame-600" },
  /** Work is moving. */
  active: { box: "bg-trust-50 text-navy-900 ring-1 ring-inset ring-trust-600/30", dot: "bg-trust-600" },
  /** Waiting on somebody else, or planned. */
  waiting: { box: "bg-navy-100 text-navy-900 ring-1 ring-inset ring-navy-200", dot: "bg-navy-600" },
  neutral: { box: "bg-navy-50 text-navy-800 ring-1 ring-inset ring-navy-200", dot: "bg-navy-200" },
};

/**
 * A status, said in words with a coloured dot. The colour never carries the
 * meaning alone: the label is always there, so it survives colour blindness and
 * a greyscale print.
 */
export function Pill({ tone, children }: { tone: PillTone; children: React.ReactNode }) {
  const t = TONES[tone];
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${t.box}`}>
      <span aria-hidden className={`h-2 w-2 rounded-full ${t.dot}`} />
      {children}
    </span>
  );
}
