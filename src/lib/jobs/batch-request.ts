import { products, type ProductId } from "@/lib/booking/products";
import { MAX_APPLIANCES } from "@/lib/booking/pricing";

/**
 * Requesting work for several properties at once: the rules that need no database.
 *
 * A batch is only a list of ordinary single bookings. Nothing here creates a job,
 * decides a price or knows an organisation; it says which submitted rows can be
 * read, which rows the ordinary route fits, and how the outcome is worded.
 */

/** The most properties one submission may carry. A working limit, stated on screen. */
export const BATCH_LIMIT = 25;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isBatchKey = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

/** The distinct property ids in a selection. Anything that is not an id is dropped. */
export function parseSelection(value: string | string[] | undefined): string[] {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return [...new Set(list.filter((id) => UUID.test(id)).map((id) => id.toLowerCase()))];
}

/** What a submitted row may say: which property, how many appliances, and the price the person was looking at. */
export type SubmittedRow = {
  propertyId: string;
  applianceCount: number;
  /** Only ever compared with the server's price, to stop a booking at a figure nobody saw. Never stored. */
  seenPence: number;
};

export const encodeRow = (row: SubmittedRow): string => `${row.propertyId}|${row.applianceCount}|${row.seenPence}`;

/** Every row, or null when any of them cannot be read: a damaged form books nothing. */
export function parseRows(values: readonly unknown[]): SubmittedRow[] | null {
  const rows = new Map<string, SubmittedRow>();
  for (const value of values) {
    const [id, count, pence, ...rest] = String(value).split("|");
    const applianceCount = Number(count);
    const seenPence = Number(pence);
    if (rest.length > 0 || !UUID.test(id ?? "")) return null;
    if (!count || !Number.isInteger(applianceCount) || applianceCount < 1 || applianceCount > MAX_APPLIANCES) return null;
    if (!pence || !Number.isInteger(seenPence) || seenPence < 0) return null;
    const propertyId = id.toLowerCase();
    if (!rows.has(propertyId)) rows.set(propertyId, { propertyId, applianceCount, seenPence });
  }
  return [...rows.values()];
}

/**
 * The key one property's booking is de-duplicated on.
 *
 * The service is part of it: going back and asking for a different service on the
 * same page is new work, not a retry of the first.
 */
export function rowSubmissionKey(batchKey: string, propertyId: string, productId: ProductId): string {
  return `batch:${batchKey.toLowerCase()}:${propertyId}:${productId}`;
}

/** The single services a product is made of. */
export function componentsOf(productId: ProductId): readonly ProductId[] {
  const parts = products[productId].componentIds;
  return parts?.length ? parts : [productId];
}

/**
 * Whether a job for one product does any of the work another product would do.
 *
 * Overlap rather than equality, both ways round: a bundle in hand covers a CP12,
 * and an open CP12 means asking for the bundle would buy a second CP12.
 */
export function servicesOverlap(wanted: ProductId, jobProductId: string): boolean {
  if (!(jobProductId in products)) return false;
  const inHand = componentsOf(jobProductId as ProductId);
  return componentsOf(wanted).some((part) => inHand.includes(part));
}

/** How the tenant will hear, decided from what the outbox would really do with the invitation. */
export type TenantRoute = "email" | "text" | "no_email" | "no_text";

export function tenantRoute(input: {
  email: string | null;
  channel: string;
  /** Texts are switched on, permitted by this tenant, and their number is a UK mobile. */
  canText: boolean;
}): TenantRoute {
  if (input.channel === "sms") return input.canText ? "text" : "no_text";
  return input.email ? "email" : "no_email";
}

export const ROUTE_WORDING: Readonly<Record<TenantRoute, string>> = {
  email: "We email them a link to choose a time",
  text: "We text them a link to choose a time",
  no_email: "No email on file, so BSCJ contacts them directly",
  no_text: "We cannot text them at present, so BSCJ contacts them directly",
};

/** "3 tenants will be emailed a link; 2 have no email, so BSCJ will contact them directly." */
export function contactSummary(routes: readonly TenantRoute[]): string {
  const n = (route: TenantRoute) => routes.filter((r) => r === route).length;
  const parts: string[] = [];
  const say = (count: number, one: string, many: string) => {
    if (count === 0) return;
    const noun = parts.length === 0 ? (count === 1 ? " tenant" : " tenants") : "";
    parts.push(`${count}${noun} ${count === 1 ? one : many}`);
  };
  say(n("email"), "will be emailed a link", "will be emailed a link");
  say(n("text"), "will be texted a link", "will be texted a link");
  say(n("no_email"), "has no email, so BSCJ will contact them directly", "have no email, so BSCJ will contact them directly");
  say(n("no_text"), "cannot be texted at present, so BSCJ will contact them directly", "cannot be texted at present, so BSCJ will contact them directly");
  return parts.length ? `${parts.join("; ")}.` : "";
}

/**
 * Why a property does not fit the ordinary route, or null when it does.
 *
 * The ordinary route is a tenant on file whom BSCJ contacts. Everything else needs
 * somebody to say how we get in, so it is sent to its own form rather than guessed.
 */
export function needsOwnForm(input: {
  occupancy: string;
  tenant: { phone: string | null; email: string | null; channel: string } | null;
  lastVisitUsedKeys: boolean;
}): string | null {
  if (input.occupancy === "vacant") return "Marked as vacant, so tell us how we get in.";
  if (!input.tenant) return "No tenant on file, so tell us how we get in.";
  if (!input.tenant.phone && !input.tenant.email) return "No phone or email for the tenant, so tell us how we get in.";
  if (input.tenant.channel === "office") return "You chose to contact this tenant yourself, so book it on its own form.";
  if (input.lastVisitUsedKeys) return "Keys were used for the last job here, so tell us how we get in this time.";
  return null;
}

// ---------------------------------------------------------------------------
// What the review and results pages are given
// ---------------------------------------------------------------------------

export type OpenWork = {
  /** Null when the open job is not one of this agency's, which is said without naming it. */
  job: { id: string; reference: string } | null;
  state: string;
};

export type BatchRow = {
  propertyId: string;
  address: string;
  postcode: string;
  landlordName: string;
  tenantName: string | null;
  route: TenantRoute;
  /** Set when this property has to be booked on its own form. */
  ownForm: string | null;
  /** The date on file, per single service. Absent means none is on file. */
  due: Partial<Record<ProductId, string>>;
  /** Open work that already does some of this service, per product that could be asked for. */
  openWork: Partial<Record<ProductId, OpenWork>>;
};

export type BatchQuote = {
  productId: ProductId;
  name: string;
  durationMinutes: number;
  appliancePricing: boolean;
  /** Pence, by appliance count, resolved on the server. */
  byAppliances: Record<number, number>;
};

export type BatchOutcome = {
  propertyId: string;
  /** Null when it is not a property of this agency, about which nothing is said. */
  address: string | null;
  result: "booked" | "already" | "not_booked";
  job: { id: string; reference: string } | null;
  /** Why, for anything other than a fresh booking. */
  note: string | null;
  /** Trying the same submission again could succeed. */
  retry: boolean;
  /** Link to the property's own booking form. */
  ownForm: boolean;
};
