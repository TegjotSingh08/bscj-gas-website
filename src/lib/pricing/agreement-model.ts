/**
 * The rules and the wording of an agency's price agreement.
 *
 * Pure, so every refusal and every sentence the office reads before making a
 * price live is testable without a database. What an agency pays is never
 * worked out here: `describeEffect` is handed figures from `resolvePrice`.
 *
 * No price, band or discount appears in this file. They are typed by the owner.
 */

import { APPLIANCES_INCLUDED } from "@/lib/booking/pricing";
import { productFor, productList, type ProductId } from "@/lib/booking/products";
import { formatPence, poundsToPence } from "@/lib/invoices/model";
import { listPricePence, periodStartFor, resolvePrice, type AgreementLine, type ResolvedPrice } from "./resolve";
import { EVERY_VOLUME, coversEveryVolume, describeTier, validateTiers } from "./tiers";

/** Not a commercial limit. A figure above it is a slipped decimal point. */
export const MAX_AGREED_PENCE = 100_000;
export const MAX_BANDS = 12;
/** How far ahead a commitment can be recorded: this month and the next eleven. */
export const COMMITMENT_MONTHS = 12;
const MAX_JOBS = 99_999;

export type DraftLine = Omit<AgreementLine, "id" | "productId"> & { productId: ProductId };
export type DraftInput = {
  name: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  notes: string | null;
  lines: DraftLine[];
};
export type DraftErrors = Record<string, string>;

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

/** A date that exists. 31 February does not. */
export function isRealDate(value: string): boolean {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function longDate(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });
}

export function monthName(iso: string): string {
  return new Date(`${periodStartFor(iso)}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", month: "long", year: "numeric" });
}

/** First days of this month and the ones after it. */
export function commitmentMonths(today: string): string[] {
  const [year, month] = today.split("-").map(Number);
  return Array.from({ length: COMMITMENT_MONTHS }, (_, i) => new Date(Date.UTC(year, month - 1 + i, 1)).toISOString().slice(0, 10));
}

// ---------------------------------------------------------------------------
// What was typed
// ---------------------------------------------------------------------------

export function parseAgreedPrice(value: string): { ok: true; pence: number } | { ok: false; error: string } {
  const typed = value.trim();
  /*
    Commas are refused here although the invoice form allows them. No price this
    form accepts needs one, and stripping it would read a decimal comma as a
    price a hundred times too big.
  */
  if (!/^£?\d+(\.\d{1,2})?$/.test(typed)) {
    return { ok: false, error: "Enter a price in pounds and pence, using a full stop and no more than two decimal places." };
  }
  const read = poundsToPence(typed);
  if (!read.ok || read.pence > MAX_AGREED_PENCE) {
    return { ok: false, error: `That is more than ${formatPence(MAX_AGREED_PENCE)} for one job. Check the decimal point.` };
  }
  if (read.pence === 0) return { ok: false, error: "The price must be more than zero. Leave it blank to charge the list price." };
  return read;
}

export function parseJobs(value: string): number | null {
  const typed = value.trim();
  if (!/^\d{1,5}$/.test(typed)) return null;
  return Number(typed) <= MAX_JOBS ? Number(typed) : null;
}

export const priceField = (productId: string) => `price:${productId}`;
export const bandField = (productId: string, row: number, part: "from" | "to" | "price") => `band:${productId}:${row}:${part}`;

const text = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
};

/** One service's lines: a single price, or volume bands, never both. */
function parseLines(form: FormData, productId: ProductId, errors: DraftErrors): DraftLine[] {
  const field = priceField(productId);
  const single = text(form, field);
  const rows = Array.from({ length: MAX_BANDS }, (_, row) => ({
    row,
    from: text(form, bandField(productId, row, "from")),
    to: text(form, bandField(productId, row, "to")),
    price: text(form, bandField(productId, row, "price")),
  })).filter((r) => r.from || r.to || r.price);

  if (single && rows.length > 0) {
    errors[field] = "Enter one price, or prices by monthly volume, but not both.";
    return [];
  }
  if (single) {
    const price = parseAgreedPrice(single);
    if (!price.ok) {
      errors[field] = price.error;
      return [];
    }
    return [{ productId, tierMinJobs: EVERY_VOLUME.minJobs, tierMaxJobs: EVERY_VOLUME.maxJobs, unitPricePence: price.pence }];
  }

  const lines: DraftLine[] = [];
  for (const { row, from, to, price } of rows) {
    const problem = (message: string) => { errors[`band:${productId}:${row}`] = message; };
    const min = parseJobs(from);
    const max = to === "" ? null : parseJobs(to);
    const pence = parseAgreedPrice(price);
    if (min === null) problem("Enter the lowest number of jobs a month as a whole number.");
    else if (to !== "" && max === null) problem("Enter the highest number of jobs as a whole number, or leave it blank for no upper limit.");
    else if (!pence.ok) problem(pence.error);
    else lines.push({ productId, tierMinJobs: min, tierMaxJobs: max, unitPricePence: pence.pence });
  }
  if (lines.length === rows.length && lines.length > 0) {
    const problem = bandProblem(lines);
    if (problem) errors[field] = problem;
  }
  return lines;
}

/** Why a service's lines cannot be saved, or null. The rules are `validateTiers`; this is the wording. */
export function bandProblem(lines: readonly Pick<AgreementLine, "tierMinJobs" | "tierMaxJobs">[]): string | null {
  const tiers = lines.map((l) => ({ minJobs: l.tierMinJobs, maxJobs: l.tierMaxJobs }));
  const [first] = validateTiers(tiers);
  if (first?.kind === "invalid") return `In "${describeTier(first.tier)}" the highest number is below the lowest.`;
  if (first?.kind === "overlap") return `"${describeTier(first.first)}" and "${describeTier(first.second)}" overlap, so the price would be unclear. Change one of them.`;
  if (first?.kind === "gap") return `There is a gap between "${describeTier(first.after)}" and "${describeTier(first.before)}". Make the bands follow on.`;
  if (tiers.length === 1 && tiers[0].minJobs <= 1 && tiers[0].maxJobs === null && !coversEveryVolume(tiers[0])) {
    return "That is one price at every volume. Use the single price box instead, so it applies without a monthly commitment.";
  }
  return null;
}

export function parseDraft(form: FormData, today: string): { ok: true; value: DraftInput } | { ok: false; errors: DraftErrors } {
  const errors: DraftErrors = {};
  const name = text(form, "name");
  const effectiveFrom = text(form, "effectiveFrom");
  const effectiveTo = text(form, "effectiveTo");
  const notes = text(form, "notes");

  if (!name) errors.name = "Give the agreement a name you will recognise.";
  else if (name.length > 120) errors.name = "Keep the name under 120 characters.";
  if (!isRealDate(effectiveFrom)) errors.effectiveFrom = "Enter the first day these prices apply.";
  else if (effectiveFrom < today) errors.effectiveFrom = "Choose today or later. Jobs already booked keep their price.";
  if (effectiveTo && !isRealDate(effectiveTo)) errors.effectiveTo = "Enter the last day as a date, or leave it blank.";
  else if (effectiveTo && !errors.effectiveFrom && effectiveTo < effectiveFrom) errors.effectiveTo = "The last day is before the first day.";
  if (notes.length > 2000) errors.notes = "Keep the note under 2,000 characters.";

  const lines = productList.flatMap((p) => parseLines(form, p.id, errors));
  if (lines.length === 0 && Object.keys(errors).length === 0) errors.form = "Enter a price for at least one service.";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { name, effectiveFrom, effectiveTo: effectiveTo || null, notes: notes || null, lines } };
}

/** Whether two drafts say the same thing. A repeated submission is not a change. */
export function sameDraft(a: DraftInput, b: DraftInput): boolean {
  const key = (d: DraftInput) =>
    JSON.stringify([d.name, d.effectiveFrom, d.effectiveTo, d.notes, d.lines.map((l) => [l.productId, l.tierMinJobs, l.tierMaxJobs, l.unitPricePence].join("|")).sort()]);
  return key(a) === key(b);
}

// ---------------------------------------------------------------------------
// What the office reads
// ---------------------------------------------------------------------------

export type AgreementRecord = { status: string; effectiveFrom: string; effectiveTo: string | null };
export type AgreementState = "draft" | "current" | "future" | "ended" | "cancelled";

/** `expired` is what stopping an agreement by hand writes. One stopped before its first day never applied. */
export function agreementState(a: AgreementRecord, today: string): AgreementState {
  if (a.status === "draft") return "draft";
  if (a.effectiveTo && a.effectiveTo < a.effectiveFrom) return "cancelled";
  if (a.status !== "active" || (a.effectiveTo && a.effectiveTo < today)) return "ended";
  return a.effectiveFrom > today ? "future" : "current";
}

export function describeDates(a: AgreementRecord, today: string): string {
  const from = longDate(a.effectiveFrom);
  const to = a.effectiveTo ? longDate(a.effectiveTo) : null;
  switch (agreementState(a, today)) {
    case "draft":
      return to ? `Not in use. Written to run from ${from} to ${to}.` : `Not in use. Written to start on ${from}, with no end date.`;
    case "current":
      return to ? `Applies now. Started ${from}, last day ${to}.` : `Applies now. Started ${from}, with no end date.`;
    case "future":
      return to ? `Starts ${from}, last day ${to}.` : `Starts ${from}, with no end date.`;
    case "cancelled":
      return `Cancelled before it started. It was due to start on ${from} and never applied.`;
    case "ended":
      return `Ended. Ran from ${from} to ${to}.`;
  }
}

/** The extra-appliance rule, read from the same registry the job's price is built from. */
export function extraApplianceRule(productId: ProductId): string {
  const product = productFor(productId);
  if (!product.appliancePricing) return "Same price however many appliances the property has.";
  return `Covers up to ${APPLIANCES_INCLUDED} appliances. Each one after that adds the standard ${formatPence(Math.round(product.extraAppliancePrice * 100))} on top.`;
}

export function aboveListWarning(line: Pick<AgreementLine, "productId" | "unitPricePence">): string | null {
  const product = productFor(line.productId);
  const list = listPricePence(product.id);
  return line.unitPricePence > list ? `${formatPence(line.unitPricePence)} is above the list price of ${formatPence(list)}.` : null;
}

export type ServicePrice = {
  productId: ProductId;
  name: string;
  resolved: ResolvedPrice;
  /** Why the list price is charged although an agreement applies. */
  reason: string | null;
};

/** What each service costs under one agreement on one day, through the resolver a job uses. */
export function pricesUnder(
  agreement: { agreementId: string | null; lines: readonly AgreementLine[]; committedJobs: number | null },
  onDate: string,
): ServicePrice[] {
  return productList.map((product) => {
    const resolved = resolvePrice({ productId: product.id, ...agreement });
    const lines = agreement.lines.filter((l) => l.productId === product.id);
    let reason: string | null = null;
    if (resolved.source === "list" && agreement.agreementId) {
      if (lines.length === 0) reason = "No price for this service in the agreement.";
      else if (agreement.committedJobs === null) reason = `Priced by volume, and no commitment is recorded for ${monthName(onDate)}.`;
      else reason = `The ${agreement.committedJobs} jobs committed for ${monthName(onDate)} are outside every band.`;
    }
    return { productId: product.id, name: product.name, resolved, reason };
  });
}

/** One sentence per service: what making this draft active does to a new job. */
export function describeEffect(from: string, then: ServicePrice, todayPence: number, today: string): string {
  const price = formatPence(then.resolved.unitPricePence);
  const start = from <= today ? "New jobs from today" : `New jobs from ${longDate(from)}`;
  const change = then.resolved.unitPricePence === todayPence ? `will stay at ${price}` : `will be ${price} instead of ${formatPence(todayPence)}`;
  if (then.resolved.source === "list") return `${start} ${change}, the list price. ${then.reason ?? ""}`.trim();
  if (then.resolved.tier && !coversEveryVolume(then.resolved.tier)) {
    return `${start} ${change}, for the ${then.resolved.committedJobs} jobs committed for ${monthName(from)}.`;
  }
  return `${start} ${change}.`;
}
