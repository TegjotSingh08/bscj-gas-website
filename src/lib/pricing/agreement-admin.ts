import "server-only";

import { and, asc, desc, eq, gt, gte, isNull, lte, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { bookingConfig } from "@/lib/booking/config";
import { isoDateInZone } from "@/lib/booking/time";
import { getDb, type Database } from "@/lib/db/client";
import { agentOrganisations, pricingAgreementLines, pricingAgreements, volumeCommitments } from "@/lib/db/schema";
import { readAgreement } from "./agreement";
import {
  agreementState,
  bandProblem,
  commitmentMonths,
  isRealDate,
  longDate,
  pricesUnder,
  sameDraft,
  type AgreementState,
  type DraftInput,
  type ServicePrice,
} from "./agreement-model";
import { periodStartFor, type AgreementLine } from "./resolve";

/**
 * The office's side of agreed prices: the only code that writes them.
 *
 * **Every function takes the organisation as well as the agreement**, and both
 * are in every WHERE, so an agreement id from another agency's page matches
 * nothing. Callers have already passed `requireAdmin()`.
 *
 * Three rules are held in the statements themselves, not in a check before them:
 *
 * - only a draft can be changed or deleted. Once active, jobs may refer to it;
 * - what is activated is the version that was on screen (`updated_at`);
 * - two active agreements of one agency never share a day. Activation locks the
 *   agency row first, so two at once queue and the second sees the first.
 *
 * Nothing here reads or writes a job. A job's price was frozen when it was booked.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const londonToday = () => isoDateInZone(new Date(), bookingConfig.timeZone);

export type AgreementView = {
  id: string;
  name: string;
  status: "draft" | "active" | "expired";
  state: AgreementState;
  effectiveFrom: string;
  effectiveTo: string | null;
  notes: string | null;
  /** The version on screen, sent back with any change to a draft. */
  version: string;
  lines: AgreementLine[];
};

export type AgencyPricing = {
  today: string;
  organisationName: string;
  agreements: AgreementView[];
  /** What a job booked today would cost, through the job's own resolver. */
  current: { agreementId: string | null; prices: ServicePrice[] };
  /** From this month on. */
  commitments: { month: string; jobs: number }[];
};

export type Outcome =
  /** `detail` is for the audit entry: dates and prices, never a name or a note. */
  | { status: "done"; detail?: Record<string, unknown> }
  /** Already so: a repeated click. Nothing was written. */
  | { status: "already" }
  | { status: "refused"; message: string }
  | { status: "not_found" }
  | { status: "unavailable" };

const CHANGED = "This agreement has changed since you opened the page. Reload it and check the prices again.";
const refused = (message: string): Outcome => ({ status: "refused", message });

async function loadAgreements(db: Database, organisationId: string, today: string): Promise<AgreementView[]> {
  const [rows, lines] = await Promise.all([
    db.select().from(pricingAgreements).where(eq(pricingAgreements.agentOrganisationId, organisationId)).orderBy(desc(pricingAgreements.effectiveFrom), desc(pricingAgreements.createdAt)),
    db
      .select({
        agreementId: pricingAgreementLines.pricingAgreementId,
        id: pricingAgreementLines.id,
        productId: pricingAgreementLines.productId,
        tierMinJobs: pricingAgreementLines.tierMinJobs,
        tierMaxJobs: pricingAgreementLines.tierMaxJobs,
        unitPricePence: pricingAgreementLines.unitPricePence,
      })
      .from(pricingAgreementLines)
      .innerJoin(pricingAgreements, eq(pricingAgreements.id, pricingAgreementLines.pricingAgreementId))
      .where(eq(pricingAgreements.agentOrganisationId, organisationId))
      .orderBy(asc(pricingAgreementLines.tierMinJobs)),
  ]);
  return rows.map((a) => ({
    id: a.id,
    name: a.name,
    status: a.status,
    state: agreementState(a, today),
    effectiveFrom: a.effectiveFrom,
    effectiveTo: a.effectiveTo,
    notes: a.notes,
    version: String(a.updatedAt.getTime()),
    lines: lines.filter((l) => l.agreementId === a.id).map((l) => ({ id: l.id, productId: l.productId, tierMinJobs: l.tierMinJobs, tierMaxJobs: l.tierMaxJobs, unitPricePence: l.unitPricePence })),
  }));
}

async function organisationName(db: Database, organisationId: string): Promise<string | null> {
  if (!UUID.test(organisationId)) return null;
  const [row] = await db.select({ name: agentOrganisations.name }).from(agentOrganisations).where(eq(agentOrganisations.id, organisationId)).limit(1);
  return row?.name ?? null;
}

const find = async (db: Database, organisationId: string, id: string) =>
  (await loadAgreements(db, organisationId, londonToday())).find((a) => a.id === id.toLowerCase()) ?? null;

/** Null when it could not be read, which the page says; it is never shown as "no agreement". */
export async function readAgencyPricing(organisationId: string): Promise<AgencyPricing | "not_found" | null> {
  const db = getDb();
  if (!db) return null;
  try {
    const name = await organisationName(db, organisationId);
    if (name === null) return "not_found";
    const today = londonToday();
    const [agreements, applying, commitments] = await Promise.all([
      loadAgreements(db, organisationId, today),
      readAgreement(db, organisationId, today),
      db
        .select({ month: volumeCommitments.periodStart, jobs: volumeCommitments.committedJobs })
        .from(volumeCommitments)
        .where(and(eq(volumeCommitments.agentOrganisationId, organisationId), gte(volumeCommitments.periodStart, periodStartFor(today))))
        .orderBy(asc(volumeCommitments.periodStart)),
    ]);
    return {
      today,
      organisationName: name,
      agreements,
      current: { agreementId: applying.agreementId, prices: pricesUnder(applying, today) },
      commitments,
    };
  } catch {
    return null;
  }
}

/** What a draft would charge from its first day, with the commitment recorded for that month. */
export function pricesFromStart(pricing: AgencyPricing, agreement: AgreementView): ServicePrice[] {
  const start = agreement.effectiveFrom < pricing.today ? pricing.today : agreement.effectiveFrom;
  const committedJobs = pricing.commitments.find((c) => c.month === periodStartFor(start))?.jobs ?? null;
  return pricesUnder({ agreementId: agreement.id, lines: agreement.lines, committedJobs }, start);
}

/** Runs the work, turning a database failure into an outcome the page can say. */
async function attempt(work: (db: Database) => Promise<Outcome>): Promise<Outcome> {
  const db = getDb();
  if (!db) return { status: "unavailable" };
  try {
    return await work(db);
  } catch {
    return { status: "unavailable" };
  }
}

const batch = async (db: Database, statements: unknown[]): Promise<readonly unknown[]> => db.batch(statements as unknown as Parameters<Database["batch"]>[0]);
const atVersion = (version: string) => sql`date_trunc('milliseconds', ${pricingAgreements.updatedAt}) = ${new Date(Number(version)).toISOString()}::timestamptz`;
const isVersion = (version: string) => /^\d{1,15}$/.test(version);
/** Strictly later than the version it replaces, so a quick second save is still a new version. */
const nextVersion = (version: string) => new Date(Math.max(Date.now(), Number(version) + 1));

/** Prices as the security log keeps them. */
export const auditLines = (lines: readonly Omit<AgreementLine, "id">[]) =>
  lines.map((l) => ({ service: l.productId, fromJobs: l.tierMinJobs, toJobs: l.tierMaxJobs, pence: l.unitPricePence }));

const lineRows = (agreementId: string, draft: DraftInput) => draft.lines.map((l) => ({ ...l, pricingAgreementId: agreementId }));

/**
 * Saves a new draft under an id minted with the form, so pressing the button
 * twice makes one agreement. The id only de-duplicates: one that belongs to
 * anything else is refused.
 */
export async function createDraft(input: { organisationId: string; draftId: string; draft: DraftInput; actorUserId: string }): Promise<Outcome> {
  const { organisationId, draftId, draft } = input;
  if (!UUID.test(draftId)) return refused("Reload the page and try again.");
  return attempt(async (db) => {
    if ((await organisationName(db, organisationId)) === null) return { status: "not_found" };
    const repeated = async (): Promise<Outcome | null> => {
      const mine = await find(db, organisationId, draftId);
      if (mine) return mine.status === "draft" && sameDraft(mine as DraftInput, draft) ? { status: "already" } : refused("This draft was already saved with other details. Go back to the prices page and open it from there.");
      const [taken] = await db.select({ id: pricingAgreements.id }).from(pricingAgreements).where(eq(pricingAgreements.id, draftId)).limit(1);
      return taken ? refused("Reload the page and try again.") : null;
    };
    const before = await repeated();
    if (before) return before;
    const now = new Date();
    try {
      await batch(db, [
        db.insert(pricingAgreements).values({
          id: draftId,
          agentOrganisationId: organisationId,
          name: draft.name,
          effectiveFrom: draft.effectiveFrom,
          effectiveTo: draft.effectiveTo,
          notes: draft.notes,
          createdBy: input.actorUserId,
          createdAt: now,
          updatedAt: now,
        }),
        db.insert(pricingAgreementLines).values(lineRows(draftId, draft)),
      ]);
    } catch (error) {
      // Two clicks racing past the check above: the primary key let one through.
      const after = await repeated();
      if (after) return after;
      throw error;
    }
    return { status: "done" };
  });
}

/** Replaces a draft's details. An active or ended agreement matches nothing. */
export async function updateDraft(input: { organisationId: string; agreementId: string; version: string; draft: DraftInput }): Promise<Outcome> {
  const { organisationId, agreementId, version, draft } = input;
  if (!UUID.test(agreementId)) return { status: "not_found" };
  return attempt(async (db) => {
    const found = await find(db, organisationId, agreementId);
    if (!found) return { status: "not_found" };
    if (found.status !== "draft") return refused("This agreement has been active, so it can no longer be changed. End it and make a new one.");
    if (sameDraft(found as DraftInput, draft)) return { status: "already" };
    if (!isVersion(version) || found.version !== version) return refused(CHANGED);
    const mine = and(eq(pricingAgreements.id, agreementId), eq(pricingAgreements.agentOrganisationId, organisationId), eq(pricingAgreements.status, "draft"), atVersion(version));
    try {
      await batch(db, [
        db.select({ id: pricingAgreements.id }).from(pricingAgreements).where(eq(pricingAgreements.id, agreementId)).for("update"),
        // A batch cannot branch, so no matching row is made an error and the whole of it is undone. See `requireInvoiceState`.
        db.select({ unchanged: sql<number>`1 / count(*)::int` }).from(pricingAgreements).where(mine),
        db.delete(pricingAgreementLines).where(eq(pricingAgreementLines.pricingAgreementId, agreementId)),
        db.insert(pricingAgreementLines).values(lineRows(agreementId, draft)),
        db
          .update(pricingAgreements)
          .set({ name: draft.name, effectiveFrom: draft.effectiveFrom, effectiveTo: draft.effectiveTo, notes: draft.notes, updatedAt: nextVersion(version) })
          .where(eq(pricingAgreements.id, agreementId)),
      ]);
    } catch (error) {
      const now = await find(db, organisationId, agreementId);
      if (now?.version !== version || now.status !== "draft") return refused(CHANGED);
      throw error;
    }
    return { status: "done" };
  });
}

/** Only a draft can be deleted. Its lines go with it. */
export async function deleteDraft(input: { organisationId: string; agreementId: string }): Promise<Outcome> {
  const { organisationId, agreementId } = input;
  if (!UUID.test(agreementId)) return { status: "not_found" };
  return attempt(async (db) => {
    const gone = await db
      .delete(pricingAgreements)
      .where(and(eq(pricingAgreements.id, agreementId), eq(pricingAgreements.agentOrganisationId, organisationId), eq(pricingAgreements.status, "draft")))
      .returning({ id: pricingAgreements.id });
    if (gone.length > 0) return { status: "done" };
    return (await find(db, organisationId, agreementId)) ? refused("This agreement has been active, so it is kept. Jobs may refer to it.") : { status: "not_found" };
  });
}

/** Makes the draft that was on screen the agency's price, if nothing else active shares any of its days. */
export async function activateDraft(input: { organisationId: string; agreementId: string; version: string }): Promise<Outcome> {
  const { organisationId, agreementId, version } = input;
  if (!UUID.test(agreementId)) return { status: "not_found" };
  return attempt(async (db) => {
    const today = londonToday();
    let detail: Record<string, unknown> = {};
    const why = async (): Promise<Outcome | null> => {
      const all = await loadAgreements(db, organisationId, today);
      const found = all.find((a) => a.id === agreementId.toLowerCase());
      if (!found) return { status: "not_found" };
      if (found.status === "active") return { status: "already" };
      if (found.status !== "draft") return refused("This agreement has ended. Make a new one.");
      if (!isVersion(version) || found.version !== version) return refused(CHANGED);
      if (found.effectiveFrom < today) return refused("The start date has passed. Change it to today or later first. Jobs already booked keep their price.");
      if (found.lines.length === 0) return refused("There are no prices in this draft.");
      // Checked again although it was checked on saving: this is the step that charges somebody.
      for (const productId of new Set(found.lines.map((l) => l.productId))) {
        const problem = bandProblem(found.lines.filter((l) => l.productId === productId));
        if (problem) return refused(problem);
      }
      const clash = all.find(
        (a) => a.id !== found.id && a.status === "active" && (!found.effectiveTo || a.effectiveFrom <= found.effectiveTo) && (!a.effectiveTo || a.effectiveTo >= found.effectiveFrom),
      );
      if (clash) {
        return refused(
          `"${clash.name}" is already active ${clash.effectiveTo ? `until ${longDate(clash.effectiveTo)}` : "with no end date"}, so the two would overlap. ${
            clash.effectiveFrom < found.effectiveFrom ? `Give it a last day before ${longDate(found.effectiveFrom)} first.` : "End it, or change the dates of this draft."
          }`,
        );
      }
      detail = { effectiveFrom: found.effectiveFrom, effectiveTo: found.effectiveTo, prices: auditLines(found.lines) };
      return null;
    };
    const before = await why();
    if (before) return before;

    const other = alias(pricingAgreements, "other_agreement");
    const results = await batch(db, [
      // First, and on its own: the update below then sees whatever the previous holder of this lock committed.
      db.select({ id: agentOrganisations.id }).from(agentOrganisations).where(eq(agentOrganisations.id, organisationId)).for("no key update"),
      db
        .update(pricingAgreements)
        .set({ status: "active", updatedAt: nextVersion(version) })
        .where(
          and(
            eq(pricingAgreements.id, agreementId),
            eq(pricingAgreements.agentOrganisationId, organisationId),
            eq(pricingAgreements.status, "draft"),
            gte(pricingAgreements.effectiveFrom, today),
            atVersion(version),
            notExists(
              db
                .select({ one: sql`1` })
                .from(other)
                .where(
                  and(
                    eq(other.agentOrganisationId, organisationId),
                    eq(other.status, "active"),
                    sql`${other.effectiveFrom} <= coalesce(${pricingAgreements.effectiveTo}, 'infinity'::date)`,
                    sql`coalesce(${other.effectiveTo}, 'infinity'::date) >= ${pricingAgreements.effectiveFrom}`,
                  ),
                ),
            ),
          ),
        )
        .returning({ id: pricingAgreements.id }),
    ]);
    if ((results[1] as { id: string }[]).length > 0) return { status: "done", detail };
    return (await why()) ?? refused(CHANGED);
  });
}

/**
 * Gives an active agreement its last day. It can only be brought forward: moving
 * it later would be a new promise, which is a new agreement.
 */
export async function setLastDay(input: { organisationId: string; agreementId: string; lastDay: string }): Promise<Outcome> {
  const { organisationId, agreementId, lastDay } = input;
  if (!UUID.test(agreementId)) return { status: "not_found" };
  if (!isRealDate(lastDay)) return refused("Enter the last day these prices apply.");
  return attempt(async (db) => {
    const found = await find(db, organisationId, agreementId);
    if (!found) return { status: "not_found" };
    if (found.status !== "active" || found.state === "ended") return refused("This agreement is not active.");
    if (found.effectiveTo === lastDay) return { status: "already" };
    if (lastDay < londonToday()) return refused("Choose today or later. To stop it straight away, use the button below.");
    if (lastDay < found.effectiveFrom) return refused(`It does not start until ${longDate(found.effectiveFrom)}. To cancel it, use the button below.`);
    if (found.effectiveTo && lastDay > found.effectiveTo) return refused(`It already ends on ${longDate(found.effectiveTo)}. To go on for longer, make a new agreement.`);
    const done = await db
      .update(pricingAgreements)
      .set({ effectiveTo: lastDay, updatedAt: new Date() })
      .where(
        and(
          eq(pricingAgreements.id, agreementId),
          eq(pricingAgreements.agentOrganisationId, organisationId),
          eq(pricingAgreements.status, "active"),
          lte(pricingAgreements.effectiveFrom, lastDay),
          or(isNull(pricingAgreements.effectiveTo), gt(pricingAgreements.effectiveTo, lastDay)),
        ),
      )
      .returning({ id: pricingAgreements.id });
    return done.length > 0 ? { status: "done", detail: { previousLastDay: found.effectiveTo } } : refused(CHANGED);
  });
}

/**
 * Stops an active agreement at once, or cancels one that has not started.
 *
 * Today becomes its end date, which for one that never started is before its
 * first day and is how it is told apart. `expired` takes it out of the resolver
 * immediately, so a mistyped price can be replaced the same day.
 */
export async function stopNow(input: { organisationId: string; agreementId: string }): Promise<Outcome> {
  const { organisationId, agreementId } = input;
  if (!UUID.test(agreementId)) return { status: "not_found" };
  return attempt(async (db) => {
    const today = londonToday();
    const found = await find(db, organisationId, agreementId);
    if (!found) return { status: "not_found" };
    if (found.status === "draft") return refused("This is still a draft. Delete it instead.");
    if (found.status === "expired" || found.state === "ended") return { status: "already" };
    const done = await db
      .update(pricingAgreements)
      .set({ status: "expired", effectiveTo: today, updatedAt: new Date() })
      .where(
        and(
          eq(pricingAgreements.id, agreementId),
          eq(pricingAgreements.agentOrganisationId, organisationId),
          eq(pricingAgreements.status, "active"),
          or(isNull(pricingAgreements.effectiveTo), gte(pricingAgreements.effectiveTo, today)),
        ),
      )
      .returning({ id: pricingAgreements.id });
    return done.length > 0 ? { status: "done", detail: { started: found.effectiveFrom <= today, previousLastDay: found.effectiveTo } } : { status: "already" };
  });
}

/** Records how many jobs an agency has committed to for one month, this month or later. */
export async function setCommitment(input: { organisationId: string; month: string; jobs: number; actorUserId: string }): Promise<Outcome> {
  const { organisationId, month, jobs } = input;
  if (!commitmentMonths(londonToday()).includes(month)) return refused("Choose this month or one of the next eleven.");
  return attempt(async (db) => {
    if ((await organisationName(db, organisationId)) === null) return { status: "not_found" };
    const [was] = await db
      .select({ jobs: volumeCommitments.committedJobs })
      .from(volumeCommitments)
      .where(and(eq(volumeCommitments.agentOrganisationId, organisationId), eq(volumeCommitments.periodStart, month)))
      .limit(1);
    if (was?.jobs === jobs) return { status: "already" };
    const values = { committedJobs: jobs, agreedBy: input.actorUserId, agreedAt: new Date() };
    await db
      .insert(volumeCommitments)
      .values({ agentOrganisationId: organisationId, periodStart: month, ...values })
      .onConflictDoUpdate({ target: [volumeCommitments.agentOrganisationId, volumeCommitments.periodStart], set: values });
    return { status: "done", detail: { previousJobs: was?.jobs ?? null } };
  });
}
