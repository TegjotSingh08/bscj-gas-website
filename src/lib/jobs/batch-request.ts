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

/** The same, for the office about to confirm it: where the link goes, or what happens instead. */
export function officeRouteWording(route: TenantRoute, contact: string | null): string {
  switch (route) {
    case "email":
      return `Will be emailed a link to choose a time, at ${contact}`;
    case "text":
      return `Will be texted a link to choose a time, on ${contact}`;
    case "no_email":
      return "No email on file, so nothing goes now. Ring them. The link stays queued and may go by itself if an address is added";
    case "no_text":
      return "Cannot be texted at present, so nothing goes now. Ring them. The link stays queued and may go by itself once they can be";
  }
}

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
export function needsOwnForm(input: AccessFacts): string | null {
  const gap = accessGap(input);
  return gap && AGENCY_GAP[gap];
}

type AccessFacts = {
  occupancy: string;
  tenant: { phone: string | null; email: string | null; channel: string } | null;
  lastVisitUsedKeys: boolean;
};

/** What stops the ordinary route, as a fact. The words depend on who is reading. */
export type AccessGap = "vacant" | "no_tenant" | "no_contact" | "agency_contacts" | "keys_last_time";

export function accessGap(input: AccessFacts): AccessGap | null {
  if (input.occupancy === "vacant") return "vacant";
  if (!input.tenant) return "no_tenant";
  if (!input.tenant.phone && !input.tenant.email) return "no_contact";
  if (input.tenant.channel === "office") return "agency_contacts";
  if (input.lastVisitUsedKeys) return "keys_last_time";
  return null;
}

const AGENCY_GAP: Readonly<Record<AccessGap, string>> = {
  vacant: "Marked as vacant, so tell us how we get in.",
  no_tenant: "No tenant on file, so tell us how we get in.",
  no_contact: "No phone or email for the tenant, so tell us how we get in.",
  agency_contacts: "You chose to contact this tenant yourself, so book it on its own form.",
  keys_last_time: "Keys were used for the last job here, so tell us how we get in this time.",
};

/** The same, for the office: what to ask the agency for. */
export const OFFICE_GAP: Readonly<Record<AccessGap, string>> = {
  vacant: "Marked as vacant. Ask the agency how we get in.",
  no_tenant: "No tenant on file. Ask the agency who lives there, or how we get in.",
  no_contact: "No phone or email for the tenant. Ask the agency for one.",
  agency_contacts: "The agency contacts this tenant itself. Ask it to request the visit.",
  keys_last_time: "Keys were used last time. Ask the agency how we get in this time.",
};

/**
 * What the office was shown about one property: its dates, and who would be contacted and where. Sent back with the
 * request, so a tenant, an address or a date that changed in between is looked at again before anybody is written to.
 */
export function reviewSignature(row: Pick<BatchRow, "due" | "route" | "contact" | "tenantName">): string {
  return JSON.stringify([dueSignature(row.due), row.route, row.contact, row.tenantName]);
}

/** Every date on file for a property, as one string, so a page can say which dates it was showing. */
export function dueSignature(due: BatchRow["due"]): string {
  return Object.entries(due).sort(([a], [b]) => a.localeCompare(b)).map(([product, date]) => `${product}=${date}`).join(";") || "none";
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
  /** Where a link would go: the tenant's email or mobile. Null when none would. */
  contact: string | null;
  /** Set when this property has to be booked on its own form. */
  ownForm: string | null;
  /** The same thing as a fact, for a reader who is not the agency. */
  gap: AccessGap | null;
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
