import "server-only";

import { and, asc, desc, eq, gte, isNotNull, lte, notInArray } from "drizzle-orm";

import type { AccessScope } from "@/lib/auth/scope";
import { getDb } from "@/lib/db/client";
import { certificates, complianceCycles, customers, documents, jobs, properties, propertyImportLinks } from "@/lib/db/schema";
import { readDocumentFor } from "@/lib/documents/certificates";
import { TERMINAL_STATUSES } from "@/lib/jobs/lifecycle";
import { CERTIFICATE_LIMITS, certificateFileNames, certificateLabel, registerRows, type CertificateFilter } from "./rows";
import type { ZipFile } from "./zip";

/**
 * Reading one agency's records so it can take them away.
 *
 * **`organisationId` is the first argument of every function and is in the
 * `WHERE` of every query**, on each table that carries it. For an agency it
 * comes from the session; for the office it is the agency whose page is open.
 * There is no variant without one.
 */

/** Refused above this rather than cut short: a register with properties missing from it looks complete. */
export const REGISTER_LIMIT = 10_000;

export type RegisterResult =
  | { status: "ok"; properties: number; rows: (string | null)[][] }
  | { status: "too_many" }
  | { status: "unavailable" };

/**
 * Every active property and what is on file for it.
 *
 * No tenant is read here, so none can reach the file. Access notes and the
 * per-visit access instructions are not read either.
 */
export async function readRegister(organisationId: string): Promise<RegisterResult> {
  const db = getDb();
  if (!db) return { status: "unavailable" };

  const theirs = and(eq(properties.agentOrganisationId, organisationId), eq(properties.isActive, true));

  try {
    const [held, links, positions, released, open] = await Promise.all([
      db
        .select({
          id: properties.id,
          houseOrName: properties.houseOrName,
          street: properties.street,
          town: properties.town,
          postcode: properties.postcode,
          landlordName: customers.name,
        })
        .from(properties)
        .innerJoin(customers, eq(customers.id, properties.customerId))
        .where(theirs)
        .orderBy(asc(properties.postcode), asc(properties.street), asc(properties.houseOrName), asc(properties.id))
        .limit(REGISTER_LIMIT + 1),
      db
        .select({ propertyId: propertyImportLinks.propertyId, externalRef: propertyImportLinks.externalRef })
        .from(propertyImportLinks)
        .where(and(eq(propertyImportLinks.agentOrganisationId, organisationId), isNotNull(propertyImportLinks.externalRef)))
        // The reference last seen in one of their files wins, by being set last below.
        .orderBy(asc(propertyImportLinks.lastSeenAt)),
      db
        .select({
          propertyId: complianceCycles.propertyId,
          productId: complianceCycles.productId,
          dueDate: complianceCycles.dueDate,
          inspectionDate: complianceCycles.inspectionDate,
        })
        .from(complianceCycles)
        .innerJoin(properties, eq(properties.id, complianceCycles.propertyId))
        .where(and(theirs, eq(complianceCycles.agentOrganisationId, organisationId), eq(complianceCycles.status, "active"))),
      db
        .select({
          propertyId: certificates.propertyId,
          productId: jobs.productId,
          certificateNumber: certificates.certificateNumber,
          inspectionDate: certificates.inspectionDate,
          issuedAt: certificates.issuedAt,
        })
        .from(certificates)
        .innerJoin(jobs, eq(jobs.id, certificates.jobId))
        // `issued` only: a superseded number is history, and the register is what stands now.
        .where(and(eq(certificates.agentOrganisationId, organisationId), eq(jobs.agentOrganisationId, organisationId), eq(certificates.status, "issued"))),
      db
        .select({
          propertyId: jobs.propertyId,
          productId: jobs.productId,
          reference: jobs.reference,
          status: jobs.lifecycleStatus,
          appointmentStart: jobs.appointmentStart,
          createdAt: jobs.createdAt,
        })
        .from(jobs)
        // Open means what it means on the Renewals page: not finished and not cancelled.
        .where(and(eq(jobs.agentOrganisationId, organisationId), notInArray(jobs.lifecycleStatus, [...TERMINAL_STATUSES]))),
    ]);

    if (held.length > REGISTER_LIMIT) return { status: "too_many" };

    const references = new Map(links.map((link) => [link.propertyId, link.externalRef]));
    return {
      status: "ok",
      properties: held.length,
      rows: registerRows({
        properties: held.map((property) => ({ ...property, externalRef: references.get(property.id) ?? null })),
        positions,
        certificates: released,
        jobs: open,
      }),
    };
  } catch {
    return { status: "unavailable" };
  }
}

/**
 * The released certificates a filter asks for, or null when they cannot be read.
 *
 * The same set the portal lists on each job (`listAgencyJobCertificates`): a
 * certificate row exists only once a person has released the document, so a PDF
 * waiting for review, or sent back to the engineer, is not in it. Superseded
 * versions are, because the portal keeps and shows them; the file name says
 * which they are. The range is over the date of inspection. The landlord is the
 * one the job was done for.
 */
export async function findCertificates(organisationId: string, filter: CertificateFilter) {
  const db = getDb();
  if (!db) return null;
  try {
    return await db
      .select({
        documentId: certificates.documentId,
        sizeBytes: documents.sizeBytes,
        issuedAt: certificates.issuedAt,
        houseOrName: properties.houseOrName,
        street: properties.street,
        postcode: properties.postcode,
        productId: jobs.productId,
        inspectionDate: certificates.inspectionDate,
        certificateNumber: certificates.certificateNumber,
        version: certificates.version,
        status: certificates.status,
      })
      .from(certificates)
      .innerJoin(jobs, eq(jobs.id, certificates.jobId))
      .innerJoin(properties, eq(properties.id, certificates.propertyId))
      // Left-joined: a certificate with no file is one that cannot be supplied, and has to be noticed.
      .leftJoin(documents, eq(documents.id, certificates.documentId))
      .where(
        and(
          eq(certificates.agentOrganisationId, organisationId),
          eq(jobs.agentOrganisationId, organisationId),
          filter.from ? gte(certificates.inspectionDate, filter.from) : undefined,
          filter.to ? lte(certificates.inspectionDate, filter.to) : undefined,
          filter.landlordId ? eq(jobs.customerId, filter.landlordId) : undefined,
        ),
      )
      .orderBy(asc(certificates.inspectionDate), asc(properties.postcode), asc(certificates.certificateNumber), desc(certificates.version), asc(certificates.id));
  } catch {
    return null;
  }
}

export type FoundCertificate = NonNullable<Awaited<ReturnType<typeof findCertificates>>>[number];

/** Reads in flight at once. Enough to be quick; few enough not to open a hundred connections to the store. */
const AT_ONCE = 5;

/**
 * Every file, or none.
 *
 * **One that cannot be read fails the whole download.** The alternative, a ZIP
 * of the rest with a note inside naming the gap, is easy to file away unread,
 * and an agency would then hold a folder it believes is complete. Nothing is
 * sent until every file is in hand, so a refusal never arrives as half a ZIP.
 *
 * Each file goes through `readDocumentFor`, the same decision the ordinary
 * "open the certificate" link makes, with the caller's own scope. There is no
 * second reading of who may have a document here.
 */
export async function readCertificateFiles(
  scope: AccessScope,
  found: readonly FoundCertificate[],
): Promise<{ status: "ok"; files: ZipFile[] } | { status: "unreadable"; labels: string[] } | { status: "too_large" }> {
  const names = certificateFileNames(found);
  const files: ZipFile[] = [];
  let bytes = 0;

  for (let start = 0; start < found.length; start += AT_ONCE) {
    const batch = found.slice(start, start + AT_ONCE);
    const read = await Promise.all(
      batch.map((c) => (c.documentId ? readDocumentFor(scope, c.documentId).catch(() => null) : null)),
    );

    const labels = batch.filter((_, i) => !read[i]?.ok).map(certificateLabel);
    if (labels.length > 0) return { status: "unreadable", labels };

    read.forEach((result, i) => {
      if (!result?.ok) return;
      bytes += result.bytes.length;
      files.push({ name: names[start + i], bytes: result.bytes, modified: batch[i].issuedAt });
    });
    // The recorded sizes were within the limit. This is the real ones.
    if (bytes > CERTIFICATE_LIMITS.bytes) return { status: "too_large" };
  }
  return { status: "ok", files };
}
