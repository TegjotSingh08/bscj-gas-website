import "server-only";

import { and, desc, eq, inArray } from "drizzle-orm";

import { recordAudit } from "@/lib/audit/record";
import { assertCan } from "@/lib/auth/roles";
import type { Session } from "@/lib/auth/session";
import { resolveAppOrigin } from "@/lib/config/origin";
import { getDb } from "@/lib/db/client";
import { activities, agentOrganisations, jobs, outboundEmails, properties, remedials } from "@/lib/db/schema";
import type { RenderedEmail } from "@/lib/email/booking-confirmation";
import { arrangeStepFor } from "@/lib/jobs/arrange-queries";
import { AGENCY_NOTICE_KINDS, agencyNeeds, nextNotice, noticeFromKey, noticeKey, previewVersion, renderAgencyNotice, type AgencyNeed, type NoticeReason } from "./model";

/**
 * Reading what an agency could be told about a job, and queueing one message.
 *
 * The queue, its retries and its one-worker rule are the outbox's. The worker
 * calls `noticeStillTrue` straight before sending, so an email that was right
 * when somebody pressed the button is not sent once it has stopped being so.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Loaded = {
  organisation: { id: string; name: string; email: string; phone: string | null; isActive: boolean };
  job: { id: string; reference: string; propertyId: string; address: string; postcode: string };
  needs: AgencyNeed[];
};

/** Null for a private job or no job. Raises when anything could not be read: a missing fact must not look like "nothing needed". */
async function load(jobId: string): Promise<Loaded | null> {
  const db = getDb();
  if (!db) throw new Error("The database is not available.");
  if (!UUID.test(jobId)) return null;
  const [row] = await db
    .select({
      id: jobs.id,
      reference: jobs.reference,
      propertyId: jobs.propertyId,
      status: jobs.lifecycleStatus,
      cancelledAt: jobs.cancelledAt,
      appointmentStart: jobs.appointmentStart,
      house: properties.houseOrName,
      street: properties.street,
      postcode: properties.postcode,
      organisation: {
        id: agentOrganisations.id,
        name: agentOrganisations.name,
        email: agentOrganisations.email,
        phone: agentOrganisations.phone,
        isActive: agentOrganisations.isActive,
      },
    })
    .from(jobs)
    .innerJoin(properties, eq(properties.id, jobs.propertyId))
    .innerJoin(agentOrganisations, eq(agentOrganisations.id, jobs.agentOrganisationId))
    .where(eq(jobs.id, jobId))
    .limit(1);
  if (!row) return null;

  const [awaiting, [cancelled]] = await Promise.all([
    db.select({ id: remedials.id, pence: remedials.estimatedCostPence }).from(remedials).where(and(eq(remedials.jobId, jobId), eq(remedials.status, "awaiting_approval"))),
    db
      .select({ at: activities.createdAt, detail: activities.detail })
      .from(activities)
      .where(and(eq(activities.jobId, jobId), inArray(activities.kind, ["appointment.cancelled", "job.cancelled"])))
      .orderBy(desc(activities.createdAt))
      .limit(1),
  ]);
  const step = await arrangeStepFor({ kind: "all" }, jobId);
  const start = new Date(String((cancelled?.detail as { previousStart?: unknown } | null)?.previousStart ?? ""));
  const jobCancelled = row.status === "cancelled";

  return {
    organisation: row.organisation,
    job: { id: row.id, reference: row.reference, propertyId: row.propertyId, address: [row.house, row.street].filter(Boolean).join(" "), postcode: row.postcode },
    needs: agencyNeeds({
      jobId,
      jobCancelledAt: jobCancelled ? (row.cancelledAt ?? cancelled?.at ?? null) : null,
      hasAppointment: row.appointmentStart !== null,
      awaiting: row.status === "completed" ? [] : awaiting,
      step: step?.step.code ?? null,
      lastCancelled: cancelled && row.status !== "completed" ? { at: cancelled.at, start: Number.isNaN(start.getTime()) ? null : start } : null,
    }),
  };
}

export type NoticeOffer = {
  reason: NoticeReason;
  title: string;
  organisationName: string;
  to: string;
  phone: string | null;
  email: { subject: string; text: string } | null;
  /** Sent back with the press, so a page that is out of date is refused. */
  version: string | null;
  reminder: boolean;
  /** Why it cannot be sent, when it cannot. */
  why: string | null;
};

type Prepared = { offer: NoticeOffer; key: string | null; rendered: RenderedEmail | null };

async function prepare(loaded: Loaded, need: AgencyNeed, now: Date): Promise<Prepared> {
  const db = getDb()!;
  const { organisation, job } = loaded;
  const base = { reason: need.reason, title: need.title, organisationName: organisation.name, to: organisation.email, phone: organisation.phone, reminder: false };
  const cannot = (why: string): Prepared => ({ offer: { ...base, email: null, version: null, why }, key: null, rendered: null });

  if (!organisation.isActive) return cannot("This agency’s account is switched off.");
  if (!organisation.email.trim()) return cannot("There is no email address on the agency’s account.");
  const origin = resolveAppOrigin();
  if (!origin.ok) return cannot("The address of the portal is not set up here, so the link could not be made.");

  const rows = await db
    .select({ key: outboundEmails.idempotencyKey, state: outboundEmails.state, sentAt: outboundEmails.sentAt, lastError: outboundEmails.lastError })
    .from(outboundEmails)
    .where(and(eq(outboundEmails.jobId, job.id), eq(outboundEmails.kind, AGENCY_NOTICE_KINDS[need.reason])));
  const earlier = rows.flatMap((row) => {
    const parsed = noticeFromKey(row.key);
    return parsed && parsed.subject === need.subject ? [{ n: parsed.n, state: row.state, sentAt: row.sentAt, lastError: row.lastError }] : [];
  });
  const next = nextNotice(earlier, now);
  if (!next.ok) return cannot(next.why);

  const key = noticeKey(need.reason, job.id, need.subject, next.n);
  const rendered = renderAgencyNotice({ need, reference: job.reference, address: job.address, postcode: job.postcode, link: `${origin.origin}/portal/jobs/${job.id}` });
  return {
    key,
    rendered,
    offer: { ...base, reminder: next.reminder, email: { subject: rendered.subject, text: rendered.text }, version: previewVersion({ key, to: organisation.email, email: rendered }), why: null },
  };
}

/** What the agency could be told about this job, ready to look at. Null when it could not be read. */
export async function agencyNoticeOffers(jobId: string, now = new Date()): Promise<NoticeOffer[] | null> {
  try {
    const loaded = await load(jobId);
    if (!loaded) return [];
    return await Promise.all(loaded.needs.map(async (need) => (await prepare(loaded, need, now)).offer));
  } catch {
    return null;
  }
}

export type SendNoticeResult = { ok: true; message: string } | { ok: false; error: string };

export async function sendAgencyNotice(input: { session: Session; jobId: string; reason: unknown; version: unknown; now?: Date }): Promise<SendNoticeResult> {
  assertCan(input.session.user.role, "job:schedule");
  if (input.session.scope.kind !== "all") return { ok: false, error: "That job could not be found." };
  const now = input.now ?? new Date();
  const db = getDb();
  if (!db) return { ok: false, error: "The database is not available, so nothing was queued." };

  let prepared: Prepared | null = null;
  let loaded: Loaded | null = null;
  try {
    loaded = await load(input.jobId);
    const need = loaded?.needs.find((candidate) => candidate.reason === input.reason);
    if (loaded && need) prepared = await prepare(loaded, need, now);
  } catch {
    return { ok: false, error: "The job could not be read just now, so nothing was queued. Try again." };
  }
  if (!loaded || !prepared) return { ok: false, error: "This is no longer needed, so nothing was queued. Reload the page." };
  if (!prepared.key) return { ok: false, error: prepared.offer.why! };
  if (prepared.offer.version !== input.version) return { ok: false, error: "Something changed since this page was opened, so nothing was queued. Reload the page and check the email again." };

  try {
    const written = await db
      .insert(outboundEmails)
      .values({ jobId: loaded.job.id, kind: AGENCY_NOTICE_KINDS[prepared.offer.reason], recipient: "agent", recipientAddress: prepared.offer.to, idempotencyKey: prepared.key })
      .onConflictDoNothing({ target: outboundEmails.idempotencyKey })
      .returning({ id: outboundEmails.id });
    if (written.length === 0) return { ok: true, message: "This email is already waiting to go. It was not queued twice." };
  } catch {
    return { ok: false, error: "That could not be queued. Nothing was sent. Try again." };
  }

  await recordAudit({
    actorUserId: input.session.user.id,
    actorDescription: input.session.user.email,
    kind: "agency.notice_queued",
    subjectType: "job",
    subjectId: loaded.job.id,
    detail: { reference: loaded.job.reference, reason: prepared.offer.reason, reminder: prepared.offer.reminder },
  });
  return { ok: true, message: "Queued. Look under Messages to see when the email provider has accepted it." };
}

/** The worker's last look. A string is why it must not go. */
export async function noticeStillTrue(row: { idempotencyKey: string; recipientAddress: string | null }): Promise<{ ok: true; to: string; reference: string; email: RenderedEmail } | { ok: false; reason: string }> {
  const parsed = noticeFromKey(row.idempotencyKey);
  if (!parsed) return { ok: false, reason: "agency_notice_unreadable" };
  const loaded = await load(parsed.jobId);
  if (!loaded) return { ok: false, reason: "agency_missing" };
  if (!loaded.organisation.isActive) return { ok: false, reason: "agency_deactivated" };
  if (!row.recipientAddress || row.recipientAddress !== loaded.organisation.email) return { ok: false, reason: "approved_address_changed" };
  const need = loaded.needs.find((candidate) => candidate.reason === parsed.reason && candidate.subject === parsed.subject);
  if (!need) return { ok: false, reason: "agency_notice_settled" };
  const origin = resolveAppOrigin();
  if (!origin.ok) return { ok: false, reason: "app_origin_not_configured" };
  return {
    ok: true,
    to: row.recipientAddress,
    reference: loaded.job.reference,
    email: renderAgencyNotice({ need, reference: loaded.job.reference, address: loaded.job.address, postcode: loaded.job.postcode, link: `${origin.origin}/portal/jobs/${loaded.job.id}` }),
  };
}
