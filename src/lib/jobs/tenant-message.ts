import "server-only";

import { and, eq, isNull, sql } from "drizzle-orm";

import { recordAudit } from "@/lib/audit/record";
import { assertCan } from "@/lib/auth/roles";
import type { Session } from "@/lib/auth/session";
import { bookingConfig } from "@/lib/booking/config";
import { productFor } from "@/lib/booking/products";
import { formatLongDate, isoDateInZone } from "@/lib/booking/time";
import { business } from "@/lib/business";
import { resolveAppOrigin } from "@/lib/config/origin";
import { tenantsMayChooseTimes } from "@/lib/config/tenant-requests";
import { getDb } from "@/lib/db/client";
import { activities, agentOrganisations, jobAccess, jobs, properties, schedulingTokens, tenancies } from "@/lib/db/schema";
import { requesterName } from "@/lib/scheduling/requester";
import { createSchedulingToken } from "@/lib/scheduling/token";

export type PreparedMessage = { ok: true; text: string; phone: string | null } | { ok: false; error: string };

/**
 * Words for somebody in the office to send a tenant themselves, by WhatsApp or text.
 *
 * It sends nothing and says so in the job's history: "prepared", never "sent".
 * Whoever sends it records that separately. The link is a new one, because an
 * issued link is never kept in a form that could be shown again; earlier ones
 * keep working. The text exists in this answer and nowhere else.
 */
export async function prepareTenantMessage(input: { session: Session; jobId: string }): Promise<PreparedMessage> {
  assertCan(input.session.user.role, "job:schedule");
  if (input.session.scope.kind !== "all") return { ok: false, error: "That job could not be found." };
  if (!tenantsMayChooseTimes()) return { ok: false, error: "Tenants cannot choose a time online yet, so no link was made. Phone them and book the time they agree." };
  const db = getDb();
  if (!db) return { ok: false, error: "The database is not available." };

  const [row] = await db
    .select({ job: jobs, house: properties.houseOrName, street: properties.street, organisationName: agentOrganisations.name, tenantName: tenancies.name, phone: tenancies.phone })
    .from(jobs)
    .innerJoin(properties, eq(properties.id, jobs.propertyId))
    .innerJoin(tenancies, eq(tenancies.id, jobs.tenancyId))
    .leftJoin(agentOrganisations, eq(agentOrganisations.id, jobs.agentOrganisationId))
    .leftJoin(jobAccess, eq(jobAccess.jobId, jobs.id))
    .where(and(sql`${jobs.id}::text = ${input.jobId}`, sql`${jobs.lifecycleStatus} in ('tenant_outreach', 'awaiting_tenant')`, isNull(tenancies.endedOn), isNull(jobAccess.id)))
    .limit(1);
  if (!row) return { ok: false, error: "This job is not waiting on a tenant. Reload the page to see where it is." };
  const origin = resolveAppOrigin();
  if (!origin.ok) return { ok: false, error: "This office’s web address is not set up, so no link can be made." };

  const minted = createSchedulingToken();
  await db.batch([
    db.insert(schedulingTokens).values({ jobId: row.job.id, tokenHash: minted.tokenHash, expiresAt: minted.expiresAt }),
    db.insert(activities).values({ jobId: row.job.id, propertyId: row.job.propertyId, agentOrganisationId: row.job.agentOrganisationId, kind: "tenant.message_prepared", actor: `user:${input.session.user.id}`, detail: {} }),
  ]);
  await recordAudit({ actorUserId: input.session.user.id, actorDescription: input.session.user.email, kind: "tenant.message_prepared", subjectType: "job", subjectId: row.job.id, detail: { reference: row.job.reference } });

  const who = requesterName({ organisationName: row.organisationName, source: row.job.source, customerSnapshot: row.job.customerSnapshot });
  const text = [
    `Hello${row.tenantName ? ` ${row.tenantName}` : ""}, this is ${business.name}.`,
    `${who ? `${who} has asked us` : "We have been asked"} to visit ${row.house} ${row.street}. Service: ${productFor(row.job.productId).name}.`,
    `No appointment is booked yet. Please choose a time that suits you: ${origin.origin}/schedule/${minted.token}`,
    `You will need the property postcode. Your reference is ${row.job.reference}. The link is only for you, so please do not forward it. It works until ${formatLongDate(isoDateInZone(minted.expiresAt, bookingConfig.timeZone), bookingConfig.timeZone)}.`,
    `Questions? Call or WhatsApp ${business.phoneDisplay}.`,
  ].join("\n");
  return { ok: true, text, phone: row.phone };
}
