import "server-only";

import { randomUUID } from "node:crypto";
import { and, eq, isNull, ne, notInArray, or, sql } from "drizzle-orm";

import { recordAudit } from "@/lib/audit/record";
import { assertCan } from "@/lib/auth/roles";
import type { Session } from "@/lib/auth/session";
import { calculatePrice } from "@/lib/booking/pricing";
import { productFor } from "@/lib/booking/products";
import { TERMS_VERSION } from "@/lib/booking/terms";
import { getDb } from "@/lib/db/client";
import { activities, customers, jobs, outboundEmails, properties, tenancies } from "@/lib/db/schema";
import { invitationRow, landlordRequestAcceptedRow, tenantRequestReceivedRow } from "@/lib/notifications/kinds";
import { resolvePrice } from "@/lib/pricing/resolve";
import { buildPriceSnapshot } from "@/lib/pricing/snapshot";
import { initialStatus, TERMINAL_STATUSES } from "./lifecycle";
import { generateJobReference } from "./reference";
import { fieldErrors, requestTenantSchema, type TenantRequestInput } from "./tenant-request-form";

/**
 * A private landlord asking BSCJ to arrange a time with their tenant.
 *
 * It is an ordinary job, waiting on its tenant, with two differences from an
 * agency's. **Nobody who made it has been identified**: the form is public, so
 * anyone could type anybody's address into it. So it is written as a `draft`,
 * which contacts nobody and lets no tenant in, and a person in the office reads
 * it before the tenant hears from us (`acceptTenantRequest`).
 *
 * And the customer is the landlord throughout. They commissioned it, they are
 * who is invoiced, and nothing the tenant does later touches either column.
 *
 * No time is held, no calendar entry is written, and no price is taken from the
 * browser.
 */

export const TENANT_REQUEST_SOURCE = "website_landlord";

export type CreateTenantRequestResult =
  | { status: "created" | "exists"; reference: string }
  /** The same person has already asked for this, at this property. No reference: it is not theirs until they prove it. */
  | { status: "covered" }
  | { status: "unavailable" };

const errorCode = (error: unknown) => {
  const failure = error as { code?: string; cause?: { code?: string } } | null;
  return failure?.code ?? failure?.cause?.code;
};

/** Services that would make each other a duplicate: the bundle already includes the other two. */
const overlapping = (productId: string): string[] => (productId === "cp12-boiler-service" ? ["cp12", "boiler-service", productId] : [productId, "cp12-boiler-service"]);

const plain = (column: unknown) => sql`lower(regexp_replace(${column}, '\\s+', ' ', 'g'))`;
const flat = (value: string) => value.replace(/\s+/g, " ").trim().toLowerCase();

export type RequestProperty = { houseOrName: string; street: string; town: string | null; postcode: string };

/**
 * Saves the request. The address has already been checked and is the server's own.
 */
export async function createTenantRequest(input: TenantRequestInput, address: RequestProperty, now = new Date()): Promise<CreateTenantRequestResult> {
  const db = getDb();
  if (!db) return { status: "unavailable" };
  const idempotencyKey = `tenant-request:${input.submissionKey}`;

  const already = async () => (await db.select({ reference: jobs.reference }).from(jobs).where(eq(jobs.idempotencyKey, idempotencyKey)).limit(1))[0];

  try {
    const existing = await already();
    if (existing) return { status: "exists", reference: existing.reference };

    const [customer] = await db
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.email, input.landlordEmail), isNull(customers.agentOrganisationId)))
      .limit(1);
    const customerId = customer?.id ?? randomUUID();

    const sameAddress = and(eq(properties.postcode, address.postcode), eq(plain(properties.houseOrName), flat(address.houseOrName)), eq(plain(properties.street), flat(address.street)));
    const [property] = customer
      ? await db.select({ id: properties.id }).from(properties).where(and(eq(properties.customerId, customerId), sameAddress)).limit(1)
      : [];
    const propertyId = property?.id ?? randomUUID();

    /* The same tenant as before is the same tenancy. Anyone else is a new row: a stranger's form never edits or ends one. */
    const [tenancy] = property
      ? await db
          .select({ id: tenancies.id })
          .from(tenancies)
          .where(and(eq(tenancies.propertyId, propertyId), isNull(tenancies.endedOn), eq(tenancies.name, input.tenantName), sql`${tenancies.email} is not distinct from ${input.tenantEmail}`, sql`${tenancies.phone} is not distinct from ${input.tenantPhone}`))
          .limit(1)
      : [];
    const tenancyId = tenancy?.id ?? randomUUID();

    const product = productFor(input.productId);
    const price = calculatePrice(input.applianceCount, product.id);
    const priceSnapshot = buildPriceSnapshot({
      resolved: resolvePrice({ productId: product.id }),
      applianceCount: product.appliancePricing ? price.applianceCount : null,
      extraAppliances: price.extraAppliances,
      extraAppliancePence: Math.round(product.extraAppliancePrice * 100),
    });

    const jobId = randomUUID();
    const reference = generateJobReference();

    await db.batch([
      /* Two copies of one request queue here, so the second sees what the first saved. */
      db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`tenant-request:${input.landlordEmail}|${address.postcode}`}, 0))`),
      /* Already asked: divides by zero, and nothing below is written. */
      db.execute(sql`select 1 / (case when count(*) = 0 then 1 else 0 end) as clear from ${jobs}
        inner join ${properties} on ${properties.id} = ${jobs.propertyId}
        inner join ${customers} on ${customers.id} = ${jobs.customerId}
        where ${and(eq(customers.email, input.landlordEmail), sameAddress, sql`${jobs.productId} in ${overlapping(product.id)}`, notInArray(jobs.lifecycleStatus, [...TERMINAL_STATUSES]))}`),
      ...(customer ? [] : [db.insert(customers).values({ id: customerId, type: "landlord", name: input.landlordName, email: input.landlordEmail, phone: input.landlordPhone })]),
      ...(property ? [] : [db.insert(properties).values({ id: propertyId, customerId, ...address })]),
      ...(tenancy
        ? []
        : [db.insert(tenancies).values({ id: tenancyId, propertyId, name: input.tenantName, email: input.tenantEmail, phone: input.tenantPhone, messageChannel: input.tenantEmail ? "email" : "office" })]),
      db.insert(jobs).values({
        id: jobId,
        reference,
        customerId,
        billingCustomerId: customerId,
        propertyId,
        tenancyId,
        productId: product.id,
        applianceCount: product.appliancePricing ? price.applianceCount : null,
        priceTotalPence: priceSnapshot.totalPence,
        customerSnapshot: { type: "landlord", name: input.landlordName, company: null, email: input.landlordEmail, phone: input.landlordPhone },
        propertySnapshot: { ...address, accessNotes: null, tenant: { name: input.tenantName, email: input.tenantEmail, phone: input.tenantPhone } },
        priceSnapshot,
        requestedAsap: false,
        durationMinutes: product.durationMinutes,
        schedulingMethod: "tenant_selected",
        lifecycleStatus: initialStatus({ tenantWillSchedule: true, isDraft: true }),
        calendarSyncState: "not_required",
        source: TENANT_REQUEST_SOURCE,
        idempotencyKey,
      }),
      db.insert(activities).values({
        jobId,
        propertyId,
        kind: "job.created",
        actor: "customer",
        detail: { source: TENANT_REQUEST_SOURCE, reference, productId: product.id, termsVersion: TERMS_VERSION, termsAcceptedAt: now.toISOString(), earlyPerformanceRequested: true, tenantTold: true },
      }),
      db.insert(outboundEmails).values(tenantRequestReceivedRow(jobId)),
    ] as unknown as Parameters<typeof db.batch>[0]);

    return { status: "created", reference };
  } catch (error) {
    if (errorCode(error) === "22012") {
      /* The second of two copies of one submission stops here too. That one is theirs. */
      const winner = await already().catch(() => undefined);
      return winner ? { status: "exists", reference: winner.reference } : { status: "covered" };
    }
    if (errorCode(error) === "23505") {
      const winner = await already().catch(() => undefined);
      if (winner) return { status: "exists", reference: winner.reference };
    }
    return { status: "unavailable" };
  }
}

// ---------------------------------------------------------------------------
// The office
// ---------------------------------------------------------------------------

export type AcceptResult = { status: "accepted"; emailed: boolean } | { status: "refused"; reason: string };

/** Other open work at the same address, whoever asked for it. Shown to the office before the tenant is contacted. */
export async function otherOpenWork(jobId: string): Promise<{ id: string; reference: string }[]> {
  const db = getDb();
  if (!db) return [];
  const [mine] = await db
    .select({ houseOrName: properties.houseOrName, street: properties.street, postcode: properties.postcode })
    .from(jobs)
    .innerJoin(properties, eq(properties.id, jobs.propertyId))
    .where(sql`${jobs.id}::text = ${jobId}`)
    .limit(1);
  if (!mine) return [];
  return db
    .select({ id: jobs.id, reference: jobs.reference })
    .from(jobs)
    .innerJoin(properties, eq(properties.id, jobs.propertyId))
    .where(and(ne(jobs.id, jobId), notInArray(jobs.lifecycleStatus, [...TERMINAL_STATUSES]), eq(properties.postcode, mine.postcode), eq(plain(properties.houseOrName), flat(mine.houseOrName)), eq(plain(properties.street), flat(mine.street))))
    .limit(5);
}

/**
 * "This is genuine: contact the tenant."
 *
 * Moves the request to waiting on its tenant and queues their link, or says that
 * a person must contact them, in one transaction. The landlord is told at the
 * same time. The invitation's key is fixed by the request itself, so two people
 * pressing at once, or one person twice, can only ever queue it once.
 */
export async function acceptTenantRequest(input: { session: Session; jobId: string }): Promise<AcceptResult> {
  assertCan(input.session.user.role, "job:schedule");
  const gone = { status: "refused", reason: "This request is not waiting to be checked. Reload the page to see where it is." } as const;
  if (input.session.scope.kind !== "all") return gone;
  const db = getDb();
  if (!db) return { status: "refused", reason: "The database is not available." };

  const [job] = await db
    .select({ id: jobs.id, reference: jobs.reference, propertyId: jobs.propertyId, createdAt: jobs.createdAt, tenantEmail: tenancies.email, tenantPhone: tenancies.phone, channel: tenancies.messageChannel })
    .from(jobs)
    .innerJoin(tenancies, eq(tenancies.id, jobs.tenancyId))
    .where(and(sql`${jobs.id}::text = ${input.jobId}`, eq(jobs.source, TENANT_REQUEST_SOURCE), eq(jobs.lifecycleStatus, "draft"), isNull(jobs.cancelledAt), isNull(tenancies.endedOn)))
    .limit(1);
  if (!job) return gone;
  if (!job.tenantEmail && !job.tenantPhone) return { status: "refused", reason: "There is no way to contact this tenant. Ask the landlord for an email address or mobile number first." };

  const actor = `user:${input.session.user.id}`;
  const emailed = Boolean(job.tenantEmail) && job.channel !== "office";
  try {
    await db.batch([
      db.update(jobs).set({ lifecycleStatus: "tenant_outreach", updatedAt: new Date() }).where(and(eq(jobs.id, job.id), eq(jobs.lifecycleStatus, "draft"), isNull(jobs.cancelledAt))),
      /* Cancelled in the meantime: divides by zero, and nobody is told anything. */
      db.execute(sql`select 1 / count(*)::int as open from ${jobs} where ${and(eq(jobs.id, job.id), eq(jobs.lifecycleStatus, "tenant_outreach"))}`),
      db.insert(outboundEmails).values(landlordRequestAcceptedRow(job.id)),
      ...(emailed ? [db.insert(outboundEmails).values(invitationRow({ jobId: job.id, issuedAt: job.createdAt }))] : []),
      db.insert(activities).values({ jobId: job.id, propertyId: job.propertyId, kind: "tenant_request.accepted", actor, detail: { invitationQueued: emailed } }),
    ] as unknown as Parameters<typeof db.batch>[0]);
  } catch (error) {
    if (["22012", "23505"].includes(errorCode(error) ?? "")) return gone;
    return { status: "refused", reason: "That could not be saved. Nobody has been contacted. Try again." };
  }

  await recordAudit({ actorUserId: input.session.user.id, actorDescription: input.session.user.email, kind: "tenant_request.accepted", subjectType: "job", subjectId: job.id, detail: { reference: job.reference, invitationQueued: emailed } });
  return { status: "accepted", emailed };
}

export type CorrectTenantResult = { ok: true; changed: boolean } | { ok: false; error: string };

/**
 * Puts right a private landlord's tenant details, when the landlord says they were wrong.
 *
 * An agency corrects its own tenants in its portal. A private landlord has no
 * account, so the office does it here. Only this job's tenancy, only while it is
 * waiting, and only if nobody changed it since the page was opened.
 */
export async function correctRequestTenant(input: { session: Session; jobId: string; name: unknown; email: unknown; phone: unknown; seenAt: string }): Promise<CorrectTenantResult> {
  assertCan(input.session.user.role, "job:schedule");
  if (input.session.scope.kind !== "all") return { ok: false, error: "That job could not be found." };
  const parsed = requestTenantSchema.safeParse({ name: input.name, email: input.email, phone: input.phone });
  if (!parsed.success) return { ok: false, error: Object.values(fieldErrors(parsed.error))[0] };
  const seen = new Date(input.seenAt);
  const db = getDb();
  if (!db || Number.isNaN(seen.getTime())) return { ok: false, error: "That could not be saved. Reload the page and try again." };

  const [row] = await db
    .select({ jobId: jobs.id, reference: jobs.reference, propertyId: jobs.propertyId, tenancyId: tenancies.id, name: tenancies.name, email: tenancies.email, phone: tenancies.phone })
    .from(jobs)
    .innerJoin(tenancies, eq(tenancies.id, jobs.tenancyId))
    .where(and(sql`${jobs.id}::text = ${input.jobId}`, eq(jobs.source, TENANT_REQUEST_SOURCE), or(eq(jobs.lifecycleStatus, "draft"), eq(jobs.lifecycleStatus, "tenant_outreach"), eq(jobs.lifecycleStatus, "awaiting_tenant")), isNull(tenancies.endedOn)))
    .limit(1);
  if (!row) return { ok: false, error: "This request is no longer waiting on its tenant. Reload the page to see where it is." };

  const next = parsed.data;
  const changed = (["name", "email", "phone"] as const).filter((field) => (row[field] ?? null) !== next[field]);
  if (changed.length === 0) return { ok: true, changed: false };

  const written = await db
    .update(tenancies)
    .set({ ...next, messageChannel: next.email ? "email" : "office", ...(changed.includes("phone") ? { smsPermissionAt: null } : {}), updatedAt: new Date() })
    .where(and(eq(tenancies.id, row.tenancyId), isNull(tenancies.endedOn), sql`date_trunc('milliseconds', ${tenancies.updatedAt}) = ${seen.toISOString()}::timestamptz`))
    .returning({ id: tenancies.id });
  if (written.length === 0) return { ok: false, error: "Somebody else changed these details. Reload the page and check them." };

  /* Which boxes changed, never what was in them. */
  await db.insert(activities).values({ jobId: row.jobId, propertyId: row.propertyId, kind: "tenancy.contact_updated", actor: `user:${input.session.user.id}`, detail: { tenancyId: row.tenancyId, changed } });
  await recordAudit({ actorUserId: input.session.user.id, actorDescription: input.session.user.email, kind: "tenancy.contact_updated", subjectType: "job", subjectId: row.jobId, detail: { reference: row.reference, changed } });
  return { ok: true, changed: true };
}
