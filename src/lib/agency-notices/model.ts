import { createHash } from "node:crypto";

import { bookingConfig } from "@/lib/booking/config";
import { button, detailPanel, divider, fallbackLink, heading, note, paragraph, shell, LEGAL_LINE } from "@/lib/email/theme";
import type { RenderedEmail } from "@/lib/email/booking-confirmation";
import { escapeHtml } from "@/lib/email/escape";
import { business } from "@/lib/business";
import type { ArrangeStep } from "@/lib/jobs/arrange";
import { OUTBOX_KINDS } from "@/lib/notifications/kinds";

/**
 * Telling an agency that a job needs it, or that a visit is off.
 *
 * **Only ever because an administrator pressed the button for that message.**
 * What is said comes from the job as it stands, never from anything typed: no
 * tenant, no way in, no engineer, no reason the office gave, and for further
 * work no amount. The link is the ordinary portal page, so it opens nothing for
 * anybody who cannot already sign in.
 *
 * Pure. Who may be told what is decided here, once, for the screen, the send
 * and the worker's last look before the message goes.
 */

export const AGENCY_NOTICE_KINDS = {
  approval: OUTBOX_KINDS.agencyApproval,
  access: OUTBOX_KINDS.agencyAccess,
  cancelled: OUTBOX_KINDS.agencyCancelled,
} as const;
export type NoticeReason = keyof typeof AGENCY_NOTICE_KINDS;

export type NoticeFacts = {
  jobId: string;
  jobCancelledAt: Date | null;
  hasAppointment: boolean;
  /** Further work the agency has been asked about and has not answered. */
  awaiting: readonly { id: string; pence: number | null }[];
  step: ArrangeStep["code"] | null;
  /** The last appointment the office took off this job, if any. */
  lastCancelled: { at: Date; start: Date | null } | null;
};

export type AgencyNeed = {
  reason: NoticeReason;
  /** What exactly it is about. A different question, figure or appointment is a different subject. */
  subject: string;
  title: string;
  sentence: string;
  /** The appointment that is off, for a cancellation. */
  start: Date | null;
};

const digest = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 24);

/** The steps where only the agency can move the job on. */
const ACCESS: Partial<Record<ArrangeStep["code"], string>> = {
  ask_agency_tenant_left: "The tenant we were asked to contact has moved out. Please tell us who lives there now, or how we get in.",
  ask_agency_no_access: "We have no tenant to contact and no way in recorded. Please tell us how we get in.",
  ask_agency_details: "We cannot reach the tenant with the details we have. Please check their phone number and email address.",
};

export function agencyNeeds(f: NoticeFacts): AgencyNeed[] {
  if (f.jobCancelledAt) {
    return [
      {
        reason: "cancelled",
        subject: digest(`job:${f.jobCancelledAt.getTime()}`),
        title: "This job is cancelled",
        sentence: "We have cancelled this job. Nobody will attend.",
        start: f.lastCancelled?.start ?? null,
      },
    ];
  }

  const needs: AgencyNeed[] = [];
  if (f.awaiting.length > 0) {
    const n = f.awaiting.length;
    needs.push({
      reason: "approval",
      subject: digest(f.awaiting.map((item) => `${item.id}:${item.pence}`).sort().join("|")),
      title: "Further work needs your answer",
      sentence: `The visit found ${n === 1 ? "something" : `${n} things`} that ${n === 1 ? "needs" : "need"} further work. Please sign in to see the estimate and approve or decline it. Nothing goes ahead until you answer.`,
      start: null,
    });
  }
  const access = f.step && ACCESS[f.step];
  if (access) {
    needs.push({ reason: "access", subject: f.step!, title: "We need your help to arrange this visit", sentence: access, start: null });
  }
  // Rebooked since: the news is out of date, and the new time is on the job.
  if (f.lastCancelled && !f.hasAppointment) {
    needs.push({
      reason: "cancelled",
      subject: digest(`visit:${f.lastCancelled.at.getTime()}`),
      title: "A visit has been cancelled",
      sentence: "We have cancelled the visit below. The job is still open and a new time has not been booked yet.",
      start: f.lastCancelled.start,
    });
  }
  return needs;
}

/** `kind:job:subject:n`. `n` counts deliberate reminders, so pressing twice is one message and asking again is another. */
export const noticeKey = (reason: NoticeReason, jobId: string, subject: string, n: number) => `${AGENCY_NOTICE_KINDS[reason]}:${jobId}:${subject}:${n}`;

export function noticeFromKey(key: string): { reason: NoticeReason; jobId: string; subject: string; n: number } | null {
  const [kind, jobId, subject, n, ...rest] = key.split(":");
  const reason = (Object.keys(AGENCY_NOTICE_KINDS) as NoticeReason[]).find((candidate) => AGENCY_NOTICE_KINDS[candidate] === kind);
  if (!reason || !jobId || !subject || !/^\d{1,3}$/.test(n ?? "") || rest.length > 0) return null;
  return { reason, jobId, subject, n: Number(n) };
}

export type EarlierNotice = { n: number; state: string; sentAt: Date | null; lastError: string | null };

/** How long to leave an agency alone before the same thing can be said to it again. */
export const REMINDER_AFTER_HOURS = 24;

/** Whether this can be sent now, and as which one. */
export function nextNotice(earlier: readonly EarlierNotice[], now: Date): { ok: true; n: number; reminder: boolean } | { ok: false; why: string } {
  const last = [...earlier].sort((a, b) => b.n - a.n)[0];
  if (!last) return { ok: true, n: 1, reminder: false };
  switch (last.state) {
    case "pending":
      return { ok: false, why: "This email is already waiting to go." };
    case "failed":
      return { ok: false, why: "The last try failed. Read why on the Emails page and send it again from there, so it cannot go twice." };
    case "sent": {
      const from = (last.sentAt?.getTime() ?? now.getTime()) + REMINDER_AFTER_HOURS * 3_600_000;
      return now.getTime() >= from
        ? { ok: true, n: last.n + 1, reminder: true }
        : { ok: false, why: `The email provider accepted this less than ${REMINDER_AFTER_HOURS} hours ago. Ring them if it is urgent.` };
    }
    default:
      // Stood down before it left, so nothing has been said yet.
      return { ok: true, n: last.n + 1, reminder: false };
  }
}

export type NoticeEmailFacts = {
  need: AgencyNeed;
  reference: string;
  /** House and street, never the occupier. */
  address: string;
  postcode: string;
  link: string;
};

export function renderAgencyNotice({ need, reference, address, postcode, link }: NoticeEmailFacts): RenderedEmail {
  const when = need.start
    ? need.start.toLocaleString("en-GB", { timeZone: bookingConfig.timeZone, weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : null;
  const rows = [
    { label: "Reference", value: reference },
    { label: "Property", value: `${address}, ${postcode}` },
    ...(when ? [{ label: "Cancelled time", value: when }] : []),
  ];
  const closing = `Questions? Call or WhatsApp ${business.phoneDisplay} and quote the reference.`;
  const body = [
    heading(escapeHtml(need.title)),
    paragraph(escapeHtml(need.sentence)),
    detailPanel(rows.map((row) => ({ label: row.label, value: escapeHtml(row.value) }))),
    button("Open the job", escapeHtml(link)),
    fallbackLink(escapeHtml(link)),
    divider(),
  ].join("");
  const text = [need.title, "", need.sentence, "", ...rows.map((row) => `${row.label}: ${row.value}`), "", `Open the job (you will be asked to sign in): ${link}`, "", closing, "", LEGAL_LINE].join("\n");
  return {
    subject: `${need.title}: ${reference}`,
    preheader: need.sentence,
    html: shell({ preheader: need.sentence, body, footer: note(escapeHtml(closing)) }),
    text,
  };
}

/** What the person pressing Send was looking at. Any change to who, what or which one makes a new page necessary. */
export const previewVersion = (input: { key: string; to: string; email: RenderedEmail }) =>
  createHash("sha256").update([input.key, input.to, input.email.subject, input.email.text].join("\u0000")).digest("hex");
