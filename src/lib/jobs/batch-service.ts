import "server-only";

import { and, desc, eq, inArray, isNull, notInArray } from "drizzle-orm";

import { bookingConfig } from "@/lib/booking/config";
import { productFor, productList, type ProductId } from "@/lib/booking/products";
import { isoDateInZone } from "@/lib/booking/time";
import { getDb } from "@/lib/db/client";
import { complianceCycles, customers, jobAccess, jobs, properties, tenancies } from "@/lib/db/schema";
import { renewalWorkLabel } from "@/lib/portal/dashboard";
import { readSmsConfig } from "@/lib/sms/config";
import { normaliseUkMobile } from "@/lib/sms/mobile";
import {
  accessGap,
  type BatchOutcome,
  type BatchQuote,
  type BatchRow,
  dueSignature,
  reviewSignature,
  needsOwnForm,
  OFFICE_GAP,
  type OpenWork,
  rowSubmissionKey,
  servicesOverlap,
  type SubmittedRow,
  tenantRoute,
} from "./batch-request";
import { createAgentJob, quoteAgentJob, quoteAllAgentJobs, submissionIdempotencyKey } from "./create-agent-job";
import { isTerminal, TERMINAL_STATUSES, type JobLifecycleStatus } from "./lifecycle";

/**
 * Requesting work for several of an agency's properties in one go.
 *
 * **There is no second way to create a job here.** Each property goes through
 * `createAgentJob`, one after another, exactly as if its own form had been
 * submitted: the price, the payer, the snapshots, the access rules and the
 * invitation are that function's. This file only decides which properties the
 * ordinary route fits, and reports what happened to each.
 *
 * Every read takes the organisation from the session and filters on it, so an id
 * belonging to another agency is indistinguishable from one that does not exist.
 */

type Db = NonNullable<ReturnType<typeof getDb>>;

/** Ways in that involve keys rather than a person answering the door. */
const KEY_METHODS: readonly string[] = ["collect_keys", "key_safe", "keys_held_by_bscj"];

/**
 * The chosen properties as the review page needs them, in the order chosen.
 *
 * Two queries whatever the size of the batch. Null means it could not be read,
 * which is never the same as an empty portfolio.
 */
export async function loadBatchRows(organisationId: string, propertyIds: readonly string[]): Promise<BatchRow[] | null> {
  const db = getDb();
  if (!db) return null;
  if (propertyIds.length === 0) return [];

  try {
    const found = await db
      .select({
        id: properties.id,
        houseOrName: properties.houseOrName,
        street: properties.street,
        town: properties.town,
        postcode: properties.postcode,
        occupancy: properties.occupancyStatus,
        landlordName: customers.name,
        tenancyId: tenancies.id,
        tenantName: tenancies.name,
        tenantEmail: tenancies.email,
        tenantPhone: tenancies.phone,
        tenantChannel: tenancies.messageChannel,
        smsPermissionAt: tenancies.smsPermissionAt,
        dueProductId: complianceCycles.productId,
        dueDate: complianceCycles.dueDate,
      })
      .from(properties)
      .innerJoin(customers, eq(customers.id, properties.customerId))
      .leftJoin(tenancies, and(eq(tenancies.propertyId, properties.id), isNull(tenancies.endedOn)))
      .leftJoin(complianceCycles, and(eq(complianceCycles.propertyId, properties.id), eq(complianceCycles.status, "active")))
      .where(
        and(
          inArray(properties.id, [...propertyIds]),
          eq(properties.agentOrganisationId, organisationId),
          eq(properties.isActive, true),
        ),
      );
    if (found.length === 0) return [];

    /*
      Open work and the last way in, from one read. Only the *method* of an
      arrangement is taken: a location, a code or a holder's details have no
      business on a list.
    */
    const work = await db
      .select({
        id: jobs.id,
        propertyId: jobs.propertyId,
        organisationId: jobs.agentOrganisationId,
        reference: jobs.reference,
        status: jobs.lifecycleStatus,
        productId: jobs.productId,
        method: jobAccess.method,
      })
      .from(jobs)
      .leftJoin(jobAccess, eq(jobAccess.jobId, jobs.id))
      .where(inArray(jobs.propertyId, [...new Set(found.map((row) => row.id))]))
      .orderBy(desc(jobs.createdAt));

    const textsOn = readSmsConfig().enabled;
    const rows = new Map<string, BatchRow>();

    for (const row of found) {
      // A property with two services due comes back twice; it is still one row.
      const seen = rows.get(row.id);
      if (seen) {
        if (row.dueProductId && row.dueDate) seen.due[row.dueProductId as ProductId] = row.dueDate;
        continue;
      }

      const here = work.filter((job) => job.propertyId === row.id);
      const last = here.find((job) => job.status !== "cancelled");
      const open = here.filter((job) => !isTerminal(job.status as JobLifecycleStatus));
      const openWork: BatchRow["openWork"] = {};
      for (const product of productList) {
        const covering = open.find((job) => servicesOverlap(product.id, job.productId));
        if (covering) openWork[product.id] = describeOpenWork(covering, organisationId);
      }

      const tenant = row.tenancyId
        ? { phone: row.tenantPhone, email: row.tenantEmail, channel: row.tenantChannel ?? "email" }
        : null;
      const lastVisitUsedKeys = Boolean(last?.method && KEY_METHODS.includes(last.method));

      const route = tenantRoute({
        email: row.tenantEmail,
        channel: tenant?.channel ?? "email",
        canText: textsOn && Boolean(row.smsPermissionAt && row.tenantPhone && normaliseUkMobile(row.tenantPhone)),
      });

      rows.set(row.id, {
        propertyId: row.id,
        address: [`${row.houseOrName} ${row.street}`, row.town].filter(Boolean).join(", "),
        postcode: row.postcode,
        landlordName: row.landlordName,
        tenantName: row.tenantName,
        route,
        contact: route === "email" ? row.tenantEmail : route === "text" ? row.tenantPhone : null,
        ownForm: needsOwnForm({ occupancy: row.occupancy, tenant, lastVisitUsedKeys }),
        gap: accessGap({ occupancy: row.occupancy, tenant, lastVisitUsedKeys }),
        due: row.dueProductId && row.dueDate ? { [row.dueProductId]: row.dueDate } : {},
        openWork,
      });
    }

    return propertyIds.map((id) => rows.get(id)).filter((row): row is BatchRow => Boolean(row));
  } catch {
    return null;
  }
}

function describeOpenWork(
  job: { id: string; reference: string; status: string; organisationId: string | null },
  organisationId: string,
): OpenWork {
  return {
    job: job.organisationId === organisationId ? { id: job.id, reference: job.reference } : null,
    state: renewalWorkLabel(job.status),
  };
}

/** The price of every service and appliance count, from one reading of the agency's agreement. */
export async function batchQuotes(organisationId: string): Promise<BatchQuote[]> {
  const grid = await quoteAllAgentJobs(organisationId);
  return grid.map(({ productId, byAppliances }) => {
    const product = productFor(productId);
    return {
      productId,
      name: product.name,
      durationMinutes: product.durationMinutes,
      appliancePricing: product.appliancePricing,
      byAppliances,
    };
  });
}

/** Properties of this agency with any open job, so "select all" can pass over them. Null when it cannot be read. */
export async function propertiesWithOpenWork(organisationId: string): Promise<Set<string> | null> {
  const db = getDb();
  if (!db) return null;
  try {
    const rows = await db
      .selectDistinct({ propertyId: jobs.propertyId })
      .from(jobs)
      .innerJoin(properties, eq(properties.id, jobs.propertyId))
      .where(and(eq(properties.agentOrganisationId, organisationId), notInArray(jobs.lifecycleStatus, [...TERMINAL_STATUSES])));
    return new Set(rows.map((row) => row.propertyId));
  } catch {
    return null;
  }
}

export type SubmitBatchInput = {
  batchKey: string;
  productId: ProductId;
  requestedAsap: boolean;
  completeByDate: string | null;
  rows: readonly SubmittedRow[];
  /**
   * Given when BSCJ is asking on the agency's behalf. Who at the agency asked is kept on each job, and a property whose
   * dates, tenant or contact details have changed since the page was drawn is left for a person to look at again.
   */
  office?: { askedBy: string; askedOn: string; seen: ReadonlyMap<string, string> };
};

export type SubmitBatchResult =
  | { status: "done"; outcomes: BatchOutcome[] }
  /**
   * A price is no longer the one reviewed. `outcomes` holds only what this same
   * submission had already booked; nothing further was.
   */
  | { status: "price_changed"; quotes: BatchQuote[]; outcomes: BatchOutcome[] }
  /** The checks could not be made, so nothing was booked. */
  | { status: "unavailable" };

/**
 * Books the reviewed properties, re-checking each one.
 *
 * One at a time on purpose. They share an agency payer record that the first job
 * may create, and a failure part way leaves whole jobs behind it and untouched
 * properties ahead of it. Submitting again with the same key finishes the rest:
 * a job this batch already made is found by its key and reported, not repeated.
 */
export async function submitBatch(
  organisationId: string,
  actorUserId: string,
  input: SubmitBatchInput,
): Promise<SubmitBatchResult> {
  const db = getDb();
  if (!db) return { status: "unavailable" };

  const ids = input.rows.map((row) => row.propertyId);
  const [earlier, reviewed] = await Promise.all([
    alreadyMade(db, organisationId, input),
    loadBatchRows(organisationId, ids),
  ]);
  if (!earlier || !reviewed) return { status: "unavailable" };
  const byId = new Map(reviewed.map((row) => [row.propertyId, row]));

  const outcomes = new Map<string, BatchOutcome>();
  const waiting: { row: SubmittedRow; property: BatchRow }[] = [];

  for (const row of input.rows) {
    const property = byId.get(row.propertyId);
    const made = earlier.get(row.propertyId);
    if (made) {
      outcomes.set(row.propertyId, {
        ...outcome(row.propertyId, property, "already"),
        job: { id: made.id, reference: made.reference },
        note: isTerminal(made.status)
          ? "This page was already used to request this, and that job is now closed. Start a new selection to ask again."
          : "Already booked by this request, so it was not booked twice.",
      });
      continue;
    }
    const refused = property ? (refusal(property, input) ?? changedSinceReview(property, input)) : notFound(row.propertyId);
    if (refused) outcomes.set(row.propertyId, refused);
    else waiting.push({ row, property: property! });
  }

  /*
    The price is settled for the whole batch before the first job is written, so
    a renegotiated agreement stops it whole rather than half way.
  */
  if (waiting.length > 0) {
    const quotes = await batchQuotes(organisationId);
    const prices = quotes.find((quote) => quote.productId === input.productId)!.byAppliances;
    if (waiting.some(({ row }) => prices[row.applianceCount] !== row.seenPence)) {
      return { status: "price_changed", quotes, outcomes: bookedOnly(input, outcomes, earlier) };
    }
  }

  for (const { row, property } of waiting) {
    // Asked again just before writing: a colleague may have booked it since this batch began.
    const covering = await openWorkNow(db, organisationId, row.propertyId, input.productId);
    if (covering === "unknown") {
      outcomes.set(row.propertyId, tryAgain(property));
      continue;
    }
    if (covering) {
      outcomes.set(row.propertyId, coveredOutcome(property, covering));
      continue;
    }

    /*
      Quoted again for each job, because a full batch takes long enough for the
      office to change an agreement during it. `createAgentJob` takes no price from
      anybody, so the comparison belongs here, straight before it.
    */
    if ((await quoteAgentJob(organisationId, input.productId, row.applianceCount)).totalPence !== row.seenPence) {
      return {
        status: "price_changed",
        quotes: await batchQuotes(organisationId),
        outcomes: bookedOnly(input, outcomes, earlier),
      };
    }

    const result = await createAgentJob(
      organisationId,
      {
        propertyId: row.propertyId,
        productId: input.productId,
        applianceCount: row.applianceCount,
        requestedAsap: input.requestedAsap,
        completeByDate: input.completeByDate,
        notes: null,
        submissionKey: rowSubmissionKey(input.batchKey, row.propertyId, input.productId),
        unlessOpenFor: productList.filter((product) => servicesOverlap(input.productId, product.id)).map((product) => product.id),
        instruction: input.office && { askedBy: input.office.askedBy, askedOn: input.office.askedOn },
      },
      actorUserId,
    );

    if (result.status === "created") {
      const job = { id: result.jobId, reference: result.reference };
      outcomes.set(row.propertyId, { ...outcome(row.propertyId, property, "booked"), job });
    } else if (result.status === "exists") {
      // Two presses arriving together: the other one made it.
      outcomes.set(row.propertyId, {
        ...outcome(row.propertyId, property, "already"),
        job: { id: result.jobId, reference: result.reference },
        note: "Already booked by this request, so it was not booked twice.",
      });
    } else if (result.status === "covered") {
      const now = await openWorkNow(db, organisationId, row.propertyId, input.productId);
      outcomes.set(row.propertyId, now && now !== "unknown" ? coveredOutcome(property, now) : tryAgain(property));
    } else if (result.status === "not_found") {
      outcomes.set(row.propertyId, notFound(row.propertyId));
    } else if (result.status === "access_required") {
      outcomes.set(row.propertyId, {
        ...outcome(row.propertyId, property, "not_booked"),
        note: input.office ? OFFICE_GAP.no_contact : "There is no longer a tenant we can contact, so tell us how we get in.",
        ownForm: true,
      });
    } else {
      outcomes.set(row.propertyId, tryAgain(property));
    }
  }

  return { status: "done", outcomes: input.rows.map((row) => outcomes.get(row.propertyId)!) };
}

// ---------------------------------------------------------------------------
// The pieces of an outcome
// ---------------------------------------------------------------------------

function outcome(propertyId: string, property: BatchRow | undefined, result: BatchOutcome["result"]): BatchOutcome {
  return {
    propertyId,
    address: property ? `${property.address}, ${property.postcode}` : null,
    result,
    job: null,
    note: null,
    retry: false,
    ownForm: false,
  };
}

/** Another agency's property and one that does not exist are the same answer. */
function notFound(propertyId: string): BatchOutcome {
  return { ...outcome(propertyId, undefined, "not_booked"), note: "Not found in your portfolio." };
}

function tryAgain(property: BatchRow): BatchOutcome {
  return {
    ...outcome(property.propertyId, property, "not_booked"),
    note: "This did not go through. Nothing was booked for it.",
    retry: true,
  };
}

function coveredOutcome(property: BatchRow, open: OpenWork): BatchOutcome {
  return {
    ...outcome(property.propertyId, property, "already"),
    job: open.job,
    note: "There is already an open job for this service, so another was not booked.",
  };
}

function refusal(property: BatchRow, { productId, office }: SubmitBatchInput): BatchOutcome | null {
  const open = property.openWork[productId];
  if (open) return coveredOutcome(property, open);
  if (!property.ownForm || !property.gap) return null;
  return { ...outcome(property.propertyId, property, "not_booked"), note: office ? OFFICE_GAP[property.gap] : property.ownForm, ownForm: true };
}

/** A certificate released, a date corrected, or a tenant or their address changed since the office looked. */
function changedSinceReview(property: BatchRow, { office }: SubmitBatchInput): BatchOutcome | null {
  const seen = office?.seen.get(property.propertyId);
  if (!office || seen === reviewSignature(property)) return null;
  const datesOnly = seen === undefined || !seen.startsWith(JSON.stringify([dueSignature(property.due)]).slice(0, -1));
  return {
    ...outcome(property.propertyId, property, "not_booked"),
    note: datesOnly
      ? "Its renewal dates changed after this page was opened. Check it in the list again."
      : "Its tenant or their contact details changed after this page was opened, so nobody was contacted. Check it in the list again.",
  };
}

/** What this batch itself has booked so far, for a run that stopped to show new prices. */
function bookedOnly(
  input: SubmitBatchInput,
  outcomes: ReadonlyMap<string, BatchOutcome>,
  earlier: ReadonlyMap<string, unknown>,
): BatchOutcome[] {
  return input.rows
    .map((row) => outcomes.get(row.propertyId))
    .filter((o): o is BatchOutcome => Boolean(o && (o.result === "booked" || earlier.has(o.propertyId))));
}

type Made = { id: string; reference: string; status: JobLifecycleStatus };

/** Jobs an earlier press of this same form made, by property. */
async function alreadyMade(db: Db, organisationId: string, input: SubmitBatchInput): Promise<Map<string, Made> | null> {
  if (input.rows.length === 0) return new Map();
  const keys = new Map(
    input.rows.map((row) => [
      submissionIdempotencyKey(organisationId, rowSubmissionKey(input.batchKey, row.propertyId, input.productId)),
      row.propertyId,
    ]),
  );
  try {
    const rows = await db
      .select({ key: jobs.idempotencyKey, id: jobs.id, reference: jobs.reference, status: jobs.lifecycleStatus })
      .from(jobs)
      .where(and(inArray(jobs.idempotencyKey, [...keys.keys()]), eq(jobs.agentOrganisationId, organisationId)));
    return new Map(rows.map((row) => [keys.get(row.key)!, { id: row.id, reference: row.reference, status: row.status as JobLifecycleStatus }]));
  } catch {
    return null;
  }
}

async function openWorkNow(
  db: Db,
  organisationId: string,
  propertyId: string,
  productId: ProductId,
): Promise<OpenWork | null | "unknown"> {
  try {
    const rows = await db
      .select({ id: jobs.id, reference: jobs.reference, status: jobs.lifecycleStatus, productId: jobs.productId, organisationId: jobs.agentOrganisationId })
      .from(jobs)
      .where(and(eq(jobs.propertyId, propertyId), notInArray(jobs.lifecycleStatus, [...TERMINAL_STATUSES])));
    const covering = rows.find((job) => servicesOverlap(productId, job.productId));
    return covering ? describeOpenWork(covering, organisationId) : null;
  } catch {
    return "unknown";
  }
}

export const batchToday = (): string => isoDateInZone(new Date(), bookingConfig.timeZone);
