import { ReleaseCertificate } from "./ReleaseCertificate";
import { UploadCertificate } from "./UploadCertificate";
import type { PendingDocument } from "@/lib/documents/certificates";
import type { JobCertificate } from "@/lib/documents/certificates";
import type { RecordDetails } from "@/lib/documents/release-and-send";

/**
 * The gas safety record, from the job.
 *
 * **What this replaced.** Four numbered steps: download a file of the
 * customer's details, open the generator, import the file, then come back and
 * upload the PDF. Every one of them was a thing to remember while standing in
 * somebody's hallway, and every certificate left a document full of a
 * customer's name and address in the device's Downloads folder.
 *
 * It is now one button. The form opens against this job, fills in what
 * the application already knows, keeps the draft on the server, and submits
 * the finished PDF straight into the same review queue the upload fed. No
 * file is downloaded and nothing is imported.
 *
 * **What has not changed, deliberately.** Submitting is not issuing. The
 * record is *awaiting review*; the office, or a lead engineer on this page,
 * opens it, reads it and releases it, and only then is anybody emailed or a
 * renewal date moved. The wording below says so in as many words, because an engineer
 * who believes the certificate has gone out will not chase it.
 *
 * **Manual upload is kept, and kept secondary.** A record prepared somewhere
 * else — on a laptop, in the standalone generator, on a job that was not in
 * the application — still needs a way in. It is behind a disclosure rather
 * than in the way of the thing almost everybody wants.
 */
export function CertificateHandoff({
  jobId,
  reference,
  pending,
  released,
  storageRequirement,
  draft,
  returned,
  readOnly = false,
  release = null,
  emailNotes,
}: {
  jobId: string;
  reference: string;
  /** Uploaded or submitted and waiting for the office. */
  pending: PendingDocument[];
  /** Already released, so the engineer can see it went through. */
  released: JobCertificate[];
  /** Set when documents cannot be stored yet; says what is missing. */
  storageRequirement: string | null;
  /** Whether a record is part-written, so the button says the right thing. */
  draft: { exists: boolean; submittedAt: Date | null; readyToSign: boolean } | null;
  /** The office sent a record back and it has not been answered yet. */
  returned?: { reason: string; returnedAt: Date } | null;
  /** A lead engineer looking at somebody else's visit: what has been filed, and no form. */
  readOnly?: boolean;
  /** Set for a lead engineer, who may issue it from here. `emailTo` is words, never an address. */
  release?: { emailTo: string | null; details: ReadonlyMap<string, RecordDetails> } | null;
  /** What became of the email about each issued certificate. Null when that could not be read. */
  emailNotes: ReadonlyMap<string, string> | null;
}) {
  const resuming = Boolean(draft?.exists) && !draft?.submittedAt;
  const submitted = Boolean(draft?.submittedAt);
  const toSign = Boolean(draft?.readyToSign) && !returned;

  const issued = pending.length === 0 && released.some((cert) => cert.status === "issued");

  return (
    <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
      <h2 className="text-sm font-extrabold uppercase tracking-wide text-navy-600">
        Gas safety record
      </h2>

      {readOnly ? (
        pending.length + released.length === 0 && <p className="mt-2 text-sm text-navy-800">Nothing has been sent to the office yet.</p>
      ) : storageRequirement ? (
        <p
          role="alert"
          className="mt-3 rounded-xl border-2 border-flame-500 bg-flame-400/10 px-4 py-3 text-sm font-semibold text-navy-900"
        >
          Records cannot be saved yet. {storageRequirement} Keep the PDF safe
          and send it to the office the way you do now.
        </p>
      ) : (
        <>
          {returned && !submitted && (
            <div
              role="alert"
              className="mt-3 rounded-xl border-2 border-flame-500 bg-flame-400/10 px-4 py-3 text-sm text-navy-900"
            >
              <p className="font-extrabold">The office has sent this back for correction</p>
              <p className="mt-1 whitespace-pre-wrap font-semibold">{returned.reason}</p>
              <p className="mt-2 text-xs leading-relaxed text-navy-800">
                Your readings are still there. Correct what is wrong, sign it
                again — the signatures were cleared — and submit it again. The
                original is kept, and nothing has been issued.
              </p>
            </div>
          )}
          {submitted ? (
            <p
              role="status"
              className="mt-3 rounded-xl border-2 border-trust-500 bg-trust-50 px-4 py-3 text-sm font-semibold text-navy-900"
            >
              {issued
                ? "This certificate is finished and issued."
                : release
                ? "Signed and ready to release below. It is not issued yet, and nobody has been emailed."
                : "Submitted and waiting for the office to review it. It is not issued yet — nobody has been emailed."}
            </p>
          ) : (
            <p className="mt-2 text-sm leading-relaxed text-navy-800">
              {toSign
                ? `Everything is filled in. Read it through, sign it and ${release ? "then release it here" : "send it to the office"}.`
                : resuming
                ? "You have a record part-written for this job. It is saved on the office system, not on this phone, so it is here whichever device you pick up."
                : "The addresses, dates, certificate number and your own details are already filled in. You add the appliances, their readings and your checks."}
            </p>
          )}

          <a
            href={`/engineer/jobs/${encodeURIComponent(jobId)}/record`}
            className={`mt-3 block rounded-xl px-5 text-center text-base font-extrabold text-navy-900 ${submitted ? "border-2 border-navy-300 py-3" : "bg-flame-500 py-4 hover:bg-flame-400"} focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy-900`}
          >
            {submitted
              ? "Open the record again"
              : returned
                ? "Correct and resubmit"
                : toSign
                ? "Read and sign"
                : resuming
                ? "Continue draft"
                : "Fill in the certificate"}
          </a>
          <a
            href={`/engineer/certificate?job=${encodeURIComponent(jobId)}`}
            className="mt-2 flex min-h-11 items-center justify-center text-sm font-bold text-flame-700 underline"
          >
            Use the full A4 sheet instead
          </a>

          {!submitted && <p className="mt-2 text-xs leading-relaxed text-navy-600">
            Saving keeps your work. <strong>{release ? "Finish and check" : "Submit for review"}</strong>{" "}
            {release ? "finishes the PDF for you to check here" : "sends it to the office"} — it does not issue the certificate and emails
            nobody.
          </p>}
        </>
      )}

      {pending.length > 0 && (
        <section id="release" className="mt-4 scroll-mt-4 rounded-xl bg-navy-50 px-4 py-3">
          <h3 className="text-xs font-bold uppercase tracking-wide text-navy-600">
            {release ? "Ready to release" : "Waiting for the office"}
          </h3>
          {release && pending.map((doc) => (
            <ReleaseCertificate
              key={doc.id}
              jobId={jobId}
              document={{ id: doc.id, filename: doc.filename }}
              recorded={release.details.get(doc.id) ?? null}
              isCorrection={released.some((cert) => cert.status === "issued")}
              emailTo={release.emailTo}
            />
          ))}
          <ul className="mt-2 grid gap-2 text-sm">
            {pending.map((doc) => (
              <li key={doc.id} className="flex flex-wrap items-baseline gap-2">
                <a
                  href={`/api/documents/${doc.id}`}
                  target="_blank"
                  rel="noopener"
                  className="font-bold text-flame-700 underline"
                >
                  {doc.filename}
                </a>
                <span className="text-xs text-navy-600">
                  {(doc.sizeBytes / 1024).toFixed(0)} KB · {" "}
                  {doc.uploadedAt.toLocaleString("en-GB", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-navy-600">
            {release ? "Not issued yet. The office can also release it." : "Not issued yet. An administrator has to read it first."}
          </p>
        </section>
      )}

      {released.length > 0 && (
        <section className="mt-4 rounded-xl bg-trust-50 px-4 py-3">
          <h3 className="text-xs font-bold uppercase tracking-wide text-trust-600">
            Issued
          </h3>
          <ul className="mt-2 grid gap-1 text-sm text-navy-800">
            {released.map((cert) => (
              <li key={cert.id}>
                <strong className="font-extrabold">
                  {cert.certificateNumber}
                </strong>
                {cert.version > 1 && ` (version ${cert.version})`} ·{" "}
                {cert.status === "issued" ? "current" : "superseded"}
                {cert.documentId && (
                  <>
                    {" · "}
                    <a
                      href={`/api/documents/${cert.documentId}`}
                      target="_blank"
                      rel="noopener"
                      className="font-bold text-flame-700 underline"
                    >
                      open
                    </a>
                  </>
                )}
                {cert.status === "issued" && emailNotes && (
                  <span className="block text-xs">{emailNotes.get(cert.id) ?? "It has not been emailed to anybody. The office can send it."}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/*
        The way in for a record made somewhere else. Closed by default: it is
        the exception now, and an upload control sitting open next to the main
        button is an invitation to go back to carrying files about.
      */}
      {!storageRequirement && !readOnly && (
        <details className="mt-4 rounded-xl border-2 border-navy-200 bg-navy-50 px-4 py-3">
          <summary className="cursor-pointer text-sm font-bold text-navy-900">
            Prepared a PDF somewhere else? Upload it instead
          </summary>
          <p className="mt-2 text-xs leading-relaxed text-navy-600">
            For a record written in the standalone generator or on a laptop.
            It goes to the office for review in exactly the same way.
          </p>
          <UploadCertificate jobId={jobId} uploadedCount={pending.length} />
        </details>
      )}

      <p className="sr-only">
        Reference {reference}. The record is authorised against this job and
        your account; it is not available from the reference alone.
      </p>
    </section>
  );
}
