import { bookingConfig } from "@/lib/booking/config";
import { products, type ProductId } from "@/lib/booking/products";
import { isoDateInZone } from "@/lib/booking/time";
import { certifiedProductsFor } from "@/lib/compliance/position";
import { parseCalendarDate } from "@/lib/compliance/renewal";
import { renewalWorkLabel } from "@/lib/portal/dashboard";

/**
 * What goes in an agency's downloads: the register's rows, the names of the
 * certificate files, and which certificates were asked for.
 *
 * Pure. It reads nothing and scopes nothing; `queries.ts` does both. It states
 * what is on file and draws no conclusion from it: there is no "compliant"
 * column, because a date in a table does not establish that.
 */

// ---------------------------------------------------------------------------
// The register
// ---------------------------------------------------------------------------

/**
 * The column headings.
 *
 * The property and landlord ones are the importer's own names, written for a
 * person (its header matcher ignores case and spaces), so the file can be read
 * back by the portfolio import.
 *
 * **The dates deliberately are not.** The importer's `certificate_expiry` means
 * a gas safety certificate's, and this file also has a row for a boiler
 * service. Under that heading, a service's renewal would be read back as a
 * CP12 expiry nobody ever issued.
 */
export const REGISTER_HEADINGS = [
  "Property reference",
  "Full address",
  "Property number or name",
  "Street",
  "Town",
  "Postcode",
  "Landlord name",
  "Service",
  "Renewal date on file",
  "Last inspection date",
  "Latest certificate number",
  "Latest certificate inspection date",
  "Work in hand",
  "Job reference",
  "Appointment date",
] as const;

export type RegisterProperty = {
  id: string;
  externalRef: string | null;
  houseOrName: string;
  street: string;
  town: string | null;
  postcode: string;
  landlordName: string;
};
/** The active position for one service. */
export type RegisterPosition = { propertyId: string; productId: string; dueDate: string; inspectionDate: string | null };
/** A released, current certificate. `productId` is the job's. */
export type RegisterCertificate = { propertyId: string; productId: string; certificateNumber: string; inspectionDate: string; issuedAt: Date };
/** An open job. `productId` is the job's. */
export type RegisterJob = { propertyId: string; productId: string; reference: string; status: string; appointmentStart: Date | null; createdAt: Date };

/** The product's name, or the id itself for one no longer in the registry. Never another product's name. */
const productName = (id: string) => products[id as ProductId]?.name ?? id;
const shortName = (id: string) => products[id as ProductId]?.subjectName ?? id;

/** The services a job carries out: a bundle is its parts, anything else is itself. */
function servicesOf(jobProductId: string): readonly string[] {
  return products[jobProductId as ProductId]?.componentIds ?? [jobProductId];
}

/** The services a released document is a record of. A bundle's certificate is a record of the CP12 and not of the service. */
function servicesRecordedBy(jobProductId: string): readonly string[] {
  const certified = certifiedProductsFor(jobProductId);
  return certified.length > 0 ? certified : servicesOf(jobProductId);
}

function group<T extends { propertyId: string }>(items: readonly T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const list = map.get(item.propertyId);
    if (list) list.push(item);
    else map.set(item.propertyId, [item]);
  }
  return map;
}

/**
 * One row per property and service.
 *
 * A service has a row when anything is on file for it: a renewal date, a
 * released certificate, or an open job. A property with none of the three has
 * one row with the service left blank, so no property is ever missing from the
 * file. An open job is shown only against the service it covers, as on the
 * Renewals page.
 */
export function registerRows(input: {
  properties: readonly RegisterProperty[];
  positions: readonly RegisterPosition[];
  certificates: readonly RegisterCertificate[];
  jobs: readonly RegisterJob[];
}): (string | null)[][] {
  const positions = group(input.positions);
  const certificates = group(input.certificates);
  const jobs = group(input.jobs);
  const order = Object.keys(products);

  return input.properties.flatMap((property) => {
    const held = positions.get(property.id) ?? [];
    const released = certificates.get(property.id) ?? [];
    const open = jobs.get(property.id) ?? [];

    const services = new Set<string>([
      ...held.map((p) => p.productId),
      ...released.flatMap((c) => servicesRecordedBy(c.productId)),
      ...open.flatMap((j) => servicesOf(j.productId)),
    ]);
    const listed: (string | null)[] = services.size > 0 ? [...services].sort((a, b) => order.indexOf(a) - order.indexOf(b)) : [null];

    return listed.map((service) => {
      const position = held.find((p) => p.productId === service);
      const latest = released
        .filter((c) => service !== null && servicesRecordedBy(c.productId).includes(service))
        .sort((a, b) => b.inspectionDate.localeCompare(a.inspectionDate) || b.issuedAt.getTime() - a.issuedAt.getTime())[0];
      const work = open
        .filter((j) => service !== null && servicesOf(j.productId).includes(service))
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      const inspections = [position?.inspectionDate, latest?.inspectionDate].filter((d): d is string => Boolean(d)).sort();

      return [
        property.externalRef,
        [`${property.houseOrName} ${property.street}`, property.town, property.postcode].filter(Boolean).join(", "),
        property.houseOrName,
        property.street,
        property.town,
        property.postcode,
        property.landlordName,
        service ? productName(service) : null,
        position?.dueDate ?? null,
        inspections.at(-1) ?? null,
        latest?.certificateNumber ?? null,
        latest?.inspectionDate ?? null,
        // Several open jobs are listed in the same order in all three columns, never reduced to one.
        work.length > 0 ? work.map((j) => renewalWorkLabel(j.status)).join("; ") : "No",
        work.map((j) => j.reference).join("; ") || null,
        work.some((j) => j.appointmentStart)
          ? work.map((j) => (j.appointmentStart ? isoDateInZone(j.appointmentStart, bookingConfig.timeZone) : "not booked")).join("; ")
          : null,
      ];
    });
  });
}

// ---------------------------------------------------------------------------
// Which certificates
// ---------------------------------------------------------------------------

/**
 * The most one ZIP will hold. BSCJ's certificate is a page or two at a few
 * hundred kilobytes, so the two run out at about the same point. The files are
 * held in memory together before anything is sent, which is what the size bounds.
 */
export const CERTIFICATE_LIMITS = { files: 150, bytes: 60 * 1024 * 1024 } as const;

export type CertificateFilter = { from: string | null; to: string | null; landlordId: string | null };
export type FilterResult = { ok: true; filter: CertificateFilter } | { ok: false; message: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A blank date is no bound on that side. A date that is not one is refused
 * rather than ignored: quietly widening the range would hand over certificates
 * nobody asked for.
 */
export function readCertificateFilter(raw: { from?: string | null; to?: string | null; landlord?: string | null }): FilterResult {
  const from = raw.from?.trim() || null;
  const to = raw.to?.trim() || null;
  const landlordId = raw.landlord?.trim() || null;
  if ((from && !parseCalendarDate(from)) || (to && !parseCalendarDate(to))) return { ok: false, message: "One of those dates is not a date we can read. Choose it again." };
  if (from && to && to < from) return { ok: false, message: "The end date is before the start date." };
  if (landlordId && !UUID.test(landlordId)) return { ok: false, message: "That landlord could not be found." };
  return { ok: true, filter: { from, to, landlordId } };
}

const megabytes = (bytes: number) => `${Math.ceil(bytes / 1024 / 1024)} MB`;

/** Why this many cannot go in one ZIP and what to do about it, or null when they can. */
export function overLimit(files: number, bytes: number): string | null {
  if (files <= CERTIFICATE_LIMITS.files && bytes <= CERTIFICATE_LIMITS.bytes) return null;
  return `That is ${files} certificate${files === 1 ? "" : "s"} (about ${megabytes(bytes)}). One download holds up to ${CERTIFICATE_LIMITS.files} certificates and ${megabytes(CERTIFICATE_LIMITS.bytes)}. Choose a shorter range of dates, or one landlord, and download the rest separately.`;
}

// ---------------------------------------------------------------------------
// What each file is called
// ---------------------------------------------------------------------------

/** Cuts to a number of UTF-8 bytes without splitting a character. A file name is limited in bytes. */
function within(text: string, bytes: number): string {
  let used = 0;
  let out = "";
  for (const char of text) {
    used += Buffer.byteLength(char);
    if (used > bytes) break;
    out += char;
  }
  return out;
}

/**
 * Text that is safe inside a file name on Windows and Mac.
 *
 * Accents are kept. What goes is what either system refuses or misreads: path
 * separators, the characters Windows reserves, and control and invisible
 * formatting characters, one of which can make a name display backwards.
 */
function namePart(text: string, bytes: number): string {
  const clean = text
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .replace(/\p{C}/gu, "")
    .replace(/[<>:"/\\|?*]/g, "-")
    .trim();
  return within(clean, bytes).trim();
}

/** Windows treats these as devices whatever follows the first dot. */
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(?=\s*(\.|$))/i;

export type NamedCertificate = {
  houseOrName: string;
  street: string;
  postcode: string;
  productId: string;
  inspectionDate: string;
  certificateNumber: string;
  version: number;
  status: string;
};

/** What a person would call it: the same words name the file and the certificate that could not be read. */
export function certificateLabel(c: NamedCertificate): string {
  const label = [
    `${namePart(`${c.houseOrName} ${c.street}`, 100)}, ${namePart(c.postcode, 12)}`,
    namePart(shortName(c.productId), 40),
    c.inspectionDate,
    // The job page's own words for the two: a version after the first, and "Superseded".
    `${namePart(c.certificateNumber, 60)}${c.version > 1 ? ` version ${c.version}` : ""}${c.status === "issued" ? "" : " SUPERSEDED"}`,
  ].join(" - ");
  // A leading dot hides the file on a Mac.
  return label.replace(/^[.\s]+/, "").replace(RESERVED, "_$1");
}

/** One name each, in order. Compared without case, because neither Windows nor a Mac tells `Rose` from `rose`. */
export function certificateFileNames(certificates: readonly NamedCertificate[]): string[] {
  const used = new Set<string>();
  return certificates.map((certificate) => {
    const label = certificateLabel(certificate);
    let name = `${label}.pdf`;
    for (let n = 2; used.has(name.toLowerCase()); n += 1) name = `${label} (${n}).pdf`;
    used.add(name.toLowerCase());
    return name;
  });
}
