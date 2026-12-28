import "server-only";

import { and, asc, desc, eq, inArray, notInArray, or, sql } from "drizzle-orm";

import { assignmentCondition, type AccessScope } from "@/lib/auth/scope";
import { includesGasSafetyRecord, PRODUCT_IDS } from "@/lib/booking/products";
import { getDb } from "@/lib/db/client";
import { appUsers, certificateDrafts, certificates, jobs, properties } from "@/lib/db/schema";
import { sanitiseDraftFields } from "./certificate-draft-fields";
import { awaitsOnlySignature } from "./certificate-signatures";
import { certificateStage, type CertificateStage } from "./certificate-stage";

/**
 * The engineer's certificates, wherever each one has got to.
 *
 * Read from the visits, not from a second list, so a visit that needs a record
 * cannot be missing from here. Filtered by the scope it is given: their own jobs, or
 * every job for a lead. It opens nothing; the form and the PDF each check again.
 */

const WITHOUT_RECORD = PRODUCT_IDS.filter((id) => !includesGasSafetyRecord(id));
const LIMIT = 200;

export type OpenCertificate = {
  jobId: string;
  reference: string;
  houseOrName: string | null;
  street: string | null;
  postcode: string;
  productId: string;
  appointmentStart: Date | null;
  assignedEngineerId: string | null;
  assignedTo: string | null;
  stage: Exclude<CertificateStage, "issued">;
  returnReason: string | null;
  waitingDocumentId: string | null;
  draftSavedAt: Date | null;
};

const waiting = sql<string | null>`(
  select d.id from document d
  where d.job_id = ${jobs.id} and d.kind = 'certificate' and d.returned_at is null
    and not exists (select 1 from certificate c where c.document_id = d.id)
  order by d.uploaded_at desc limit 1)`;

/** The latest one sent back, unless something has been filed since. */
const returnReason = sql<string | null>`(
  select coalesce(d.return_reason, '') from document d
  where d.job_id = ${jobs.id} and d.kind = 'certificate' and d.returned_at is not null
    and not exists (select 1 from document later where later.job_id = d.job_id and later.kind = 'certificate' and later.uploaded_at > d.returned_at)
  order by d.returned_at desc limit 1)`;

const released = sql<boolean>`exists (select 1 from certificate c where c.job_id = ${jobs.id})`;

/** Visits under way or done whose record is not issued yet. Null when it could not be read. */
export async function listOpenCertificates(scope: AccessScope): Promise<OpenCertificate[] | null> {
  const db = getDb();
  if (!db) return null;
  try {
    const rows = await db
      .select({
        jobId: jobs.id,
        reference: jobs.reference,
        houseOrName: properties.houseOrName,
        street: properties.street,
        postcode: properties.postcode,
        productId: jobs.productId,
        appointmentStart: jobs.appointmentStart,
        assignedEngineerId: jobs.assignedEngineerId,
        assignedTo: appUsers.name,
        returnReason,
        waitingDocumentId: waiting,
        released,
        draftSavedAt: certificateDrafts.updatedAt,
        draftFields: certificateDrafts.fields,
        // What the signature was put against, never the picture of it.
        signedHash: sql<string | null>`${certificateDrafts.signatures} -> 'issued' ->> 'contentHash'`,
      })
      .from(jobs)
      .innerJoin(properties, eq(properties.id, jobs.propertyId))
      .leftJoin(appUsers, eq(appUsers.id, jobs.assignedEngineerId))
      .leftJoin(certificateDrafts, eq(certificateDrafts.jobId, jobs.id))
      .where(
        assignmentCondition(
          jobs.assignedEngineerId,
          scope,
          and(
            inArray(jobs.lifecycleStatus, ["in_progress", "remedial_required", "completed"]),
            notInArray(jobs.productId, WITHOUT_RECORD),
            // Issued and finished with, unless a later one is waiting or was sent back.
            or(sql`not ${released}`, sql`${waiting} is not null`, sql`${returnReason} is not null`),
          ),
        ),
      )
      .orderBy(asc(jobs.appointmentStart), asc(jobs.id))
      .limit(LIMIT);

    return rows.flatMap(({ released: isReleased, draftFields, signedHash, ...row }) => {
      const stage = certificateStage({ returnReason: row.returnReason, waitingDocumentId: row.waitingDocumentId, released: isReleased, draftStarted: row.draftSavedAt !== null, readyToSign: row.draftSavedAt !== null && awaitsOnlySignature(sanitiseDraftFields(draftFields), signedHash) });
      return stage === "issued" ? [] : [{ ...row, stage }];
    });
  } catch {
    return null;
  }
}

export type IssuedCertificate = {
  id: string;
  jobId: string;
  certificateNumber: string;
  version: number;
  current: boolean;
  inspectionDate: string;
  nextDueDate: string;
  documentId: string | null;
  houseOrName: string | null;
  street: string | null;
  postcode: string;
  assignedTo: string | null;
};

/** Issued records, newest inspection first. Searches the number, the address and the job reference. */
export async function listIssuedCertificates(scope: AccessScope, search = ""): Promise<IssuedCertificate[] | null> {
  const db = getDb();
  if (!db) return null;
  const term = search.trim().slice(0, 80);
  const like = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
  try {
    const rows = await db
      .select({
        id: certificates.id,
        jobId: jobs.id,
        certificateNumber: certificates.certificateNumber,
        version: certificates.version,
        status: certificates.status,
        inspectionDate: certificates.inspectionDate,
        nextDueDate: certificates.nextDueDate,
        documentId: certificates.documentId,
        houseOrName: properties.houseOrName,
        street: properties.street,
        postcode: properties.postcode,
        assignedTo: appUsers.name,
      })
      .from(certificates)
      .innerJoin(jobs, eq(jobs.id, certificates.jobId))
      .innerJoin(properties, eq(properties.id, jobs.propertyId))
      .leftJoin(appUsers, eq(appUsers.id, jobs.assignedEngineerId))
      .where(
        assignmentCondition(
          jobs.assignedEngineerId,
          scope,
          term
            ? or(
                sql`${certificates.certificateNumber} ilike ${like}`,
                sql`${jobs.reference} ilike ${like}`,
                sql`concat_ws(' ', ${properties.houseOrName}, ${properties.street}, ${properties.town}) ilike ${like}`,
                sql`replace(${properties.postcode}, ' ', '') ilike replace(${like}, ' ', '')`,
              )
            : undefined,
        ),
      )
      .orderBy(desc(certificates.inspectionDate), desc(certificates.issuedAt))
      .limit(LIMIT);
    return rows.map(({ status, ...row }) => ({ ...row, current: status === "issued" }));
  } catch {
    return null;
  }
}
