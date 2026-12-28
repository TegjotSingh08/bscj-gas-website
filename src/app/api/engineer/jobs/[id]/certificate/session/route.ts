import { NextResponse } from "next/server";

import { requireEngineerOrThrow } from "@/lib/auth/session";
import { getJobForPrefill } from "@/lib/jobs/engineer-queries";
import { getBusinessIdentity } from "@/lib/settings/store";
import { buildCp12Payload, type Cp12PrefillFacts } from "@/lib/jobs/cp12-prefill";
import { getProfileFor } from "@/lib/engineers/profile-store";
import { loadCertificateDraft } from "@/lib/documents/certificate-drafts";
import { latestOpenReturn } from "@/lib/documents/certificates";
import { canUploadCertificate } from "@/lib/documents/release";
import { starterFields } from "@/lib/documents/certificate-starter";
import { bookingConfig } from "@/lib/booking/config";
import { getJobAccess } from "@/lib/access/service";
import { describeSignatures } from "@/lib/documents/certificate-signatures";

/**
 * Everything the connected generator needs to open on a job, in one request.
 *
 * The prefill and the saved draft together, because they are only useful
 * together: the generator applies the prefill to a blank sheet and then lays
 * the draft over it, so a value the engineer has already typed is never
 * replaced by an administrative one. Two requests would let the page render
 * between them and show a sheet that is briefly wrong.
 *
 * **Nothing here is decided by the caller.** The job id in the path is a
 * lookup key; the read is scoped by assignment inside the query, and the
 * draft's own module re-derives access from the job row. An engineer who is
 * not on this job gets the answer they would get for a job that does not
 * exist — the same 404, with nothing in it that distinguishes the two.
 *
 * **No file leaves the application.** This is the replacement for the
 * downloaded prefill: same payload, same allow-list, delivered to the page
 * that asked for it instead of to the device's Downloads folder.
 */

export const dynamic = "force-dynamic";

function notFound() {
  return NextResponse.json(
    { error: "not_found" },
    { status: 404, headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  let session;
  try {
    session = await requireEngineerOrThrow();
  } catch {
    return NextResponse.json(
      { error: "unauthenticated" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const { id } = await params;

  const loaded = await loadCertificateDraft({ session, jobId: id });
  if (!loaded.ok) return notFound();

  /* Scoped by assignment inside the query, as the download always was. */
  const job = await getJobForPrefill(session.scope, id);
  if (!job) return notFound();

  const identity = await getBusinessIdentity();
  /* The office's reason, when it sent this record back and it is still open. */
  const returned = await latestOpenReturn(loaded.job.id);

  const facts: Cp12PrefillFacts = {
    reference: job.reference,
    property: {
      houseOrName: job.houseOrName,
      street: job.street,
      town: job.town,
      postcode: job.postcode,
    },
    tenancy:
      (job.tenantName || job.tenantPhone) && !job.tenantEndedOn
        ? { name: job.tenantName, phone: job.tenantPhone }
        : null,
    occupierUnknown: Boolean(job.tenantEndedOn),
    customer: {
      name: job.customerName,
      company: job.customerCompany,
      phone: job.customerPhone,
    },
    engineerName: job.engineerName,
    /*
      The **assigned** engineer's certificate profile, looked up from the job
      row. Never the viewer's, and never an id from the request: an
      administrator opening this on somebody else's job must see that
      engineer's details, because the certificate records who carried out the
      inspection rather than who is looking at it.
    */
    engineerProfile: await getProfileFor(job.assignedEngineerId),
    business: {
      displayName: identity.displayName,
      addressLines: identity.addressLines,
      postcode: identity.postcode,
      phone: identity.phone,
      gasSafeNumber: identity.gasSafeNumber,
    },
  };

  const prefill = buildCp12Payload(facts, new Date());
  /*
    What a record starts with beyond the names: its number, dates, the customer's
    address and the printed names. Only before anything has been saved, so nothing an
    engineer has typed or emptied is ever filled in again.
  */
  let starter = {};
  if (loaded.draft.revision === 0) {
    const access = await getJobAccess(id, session.user.role === "admin" ? { kind: "office" } : { kind: "engineer", userId: session.user.id });
    starter = starterFields(
      {
        reference: job.reference,
        appointmentStart: job.appointmentStart,
        workStartedAt: job.workStartedAt,
        property: { address: prefill.fields.jobAddress, postcode: prefill.fields.jobPostcode },
        customerAddressLines: job.customerAddressLines,
        customerPostcode: job.customerPostcode,
        engineerName: prefill.fields.instEngineer,
        occupierName: prefill.fields.jobName,
        someoneThere: access?.occupancy !== "vacant",
      },
      bookingConfig.timeZone,
    );
  }

  return NextResponse.json(
    {
      job: {
        id: loaded.job.id,
        reference: loaded.job.reference,
        /*
          Whether this job can carry a certificate at all. The generator uses
          it to explain rather than to decide — every write re-checks it.
        */
        canSubmit: canUploadCertificate(loaded.job.lifecycleStatus),
      },
      prefill,
      starter,
      draft: {
        fields: loaded.draft.fields,
        revision: loaded.draft.revision,
        updatedAt: loaded.draft.updatedAt?.toISOString() ?? null,
        submittedAt: loaded.draft.submittedAt?.toISOString() ?? null,
        /*
          The marks already on the record, so a resumed sheet shows what was
          signed rather than an empty box the engineer would sign twice.
        */
        signatures: describeSignatures(loaded.draft.signatures),
      },
      returned: returned
        ? { reason: returned.reason, returnedAt: returned.returnedAt.toISOString() }
        : null,
    },
    {
      status: 200,
      headers: {
        // Customer details. Nothing may hold a copy on the way past.
        "Cache-Control": "no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
