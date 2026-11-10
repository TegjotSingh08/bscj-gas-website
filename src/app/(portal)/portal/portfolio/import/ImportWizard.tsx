"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";

import {
  confirmImportAction,
  previewImportAction,
  type ConfirmState,
  type PreviewState,
} from "./actions";
import type { PlannedRow, RowAction } from "@/lib/portfolio/import/plan";
import { PROFILE_CHOICES } from "@/lib/portfolio/import/profile";

/**
 * Upload, review, confirm.
 *
 * Three states in one component because they are one task: the agent needs the
 * preview still on screen while they decide, and a wizard that navigated away
 * would either lose the review or need somewhere to store it.
 *
 * The signed plan travels in a hidden field. It is what the server writes from
 * — not the table below, which is presentation — so nothing rendered here can
 * change what happens, however it is edited in a browser's dev tools.
 */

const ACTION_LABEL: Record<RowAction, string> = {
  create: "Will be added",
  duplicate_in_file: "Repeated in your file",
  conflict: "Differs from your record",
  unchanged: "Already matches",
  error: "Cannot be read",
};

const ACTION_CLASS: Record<RowAction, string> = {
  create: "bg-navy-50 text-navy-900 border-navy-200",
  duplicate_in_file: "bg-white text-navy-700 border-navy-200",
  conflict: "bg-flame-400/10 text-navy-900 border-flame-500",
  unchanged: "bg-white text-navy-700 border-navy-100",
  error: "bg-flame-400/10 text-navy-900 border-flame-500",
};

function Badge({ action }: { action: RowAction }) {
  return (
    <span
      className={`inline-block rounded-lg border-2 px-2 py-0.5 text-xs font-bold ${ACTION_CLASS[action]}`}
    >
      {ACTION_LABEL[action]}
    </span>
  );
}

export function ImportWizard() {
  const [preview, previewAction, previewPending] = useActionState<
    PreviewState,
    FormData
  >(previewImportAction, {});
  /*
    **The chosen file, held here as well as in the input.**

    React resets an uncontrolled form after a server action completes, so by
    the time the sheet question comes back the file input is empty. Asking
    somebody to find their spreadsheet again just to say "the second tab" is
    the kind of small cruelty that gets a feature abandoned, so the file is
    kept and re-sent with the answer.

    It is re-sent, not trusted: the server reads and re-parses the bytes from
    scratch on every call and derives everything itself. This only saves the
    person a trip to the file picker.
  */
  const [chosenFile, setChosenFile] = useState<File | null>(null);
  const [confirmed, confirmAction, confirmPending] = useActionState<
    ConfirmState,
    FormData
  >(confirmImportAction, {});

  /*
    The upload form sits below a long reference list, so on a phone the answer
    to "Check my file" lands well off-screen and nothing appears to happen.
    When a reading comes back, bring the upload section — which holds the
    error, the mapping, the warnings and the preview that follows — into view.
  */
  const uploadRef = useRef<HTMLElement>(null);
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    /* Focus moves with the view, so a keyboard or screen-reader user lands on the result too. */
    uploadRef.current?.focus({ preventScroll: true });
    uploadRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [preview, confirmed.error]);

  if (confirmed.done) return <Result state={confirmed} />;

  return (
    <>
      <section
        ref={uploadRef}
        tabIndex={-1}
        aria-label="Upload and review"
        className="mt-4 scroll-mt-4 rounded-2xl outline-none border border-navy-200 bg-white p-5"
      >
        <h2 className="text-sm font-extrabold text-navy-900">
          1. Upload your file
        </h2>

        <form action={previewAction} className="mt-4">
          {preview.error && (
            <p
              role="alert"
              className="mb-4 rounded-xl border border-flame-500 bg-flame-400/10 px-4 py-3 text-sm font-semibold text-navy-900"
            >
              {preview.error}
            </p>
          )}

          {preview.missingColumns && preview.missingColumns.length > 0 && (
            <p className="mb-4 rounded-xl border border-navy-200 bg-navy-50 px-4 py-3 text-sm text-navy-900">
              Still needed:{" "}
              <span className="font-mono text-xs font-bold">
                {preview.missingColumns.join(", ")}
              </span>
            </p>
          )}

          {preview.duplicatedColumns && preview.duplicatedColumns.length > 0 && (
            <p className="mb-4 rounded-xl border border-flame-500 bg-flame-400/10 px-4 py-3 text-sm text-navy-900">
              Claimed twice:{" "}
              <span className="font-mono text-xs font-bold">
                {preview.duplicatedColumns.join(", ")}
              </span>
              . Two columns cannot mean the same thing — pick one.
            </p>
          )}

          {/*
            The mapping panel appears once a file has been read, whether it
            succeeded or not — a failed read is exactly when an agent needs to
            say what their headings mean, and re-uploading the same file with
            the choices attached is one click.
          */}
          {preview.resolved && preview.resolved.length > 0 && (
            <MappingPanel
              resolved={preview.resolved}
              configured={preview.profileConfigured === true}
              profile={preview.profile}
            />
          )}

          <input
            id="file"
            name="file"
            type="file"
            accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            required
            onChange={(event) => setChosenFile(event.target.files?.[0] ?? null)}
            className="block w-full rounded-xl border border-navy-200 bg-white px-4 py-3 text-sm text-navy-900 file:mr-4 file:rounded-lg file:border-0 file:bg-navy-100 file:px-4 file:py-2 file:text-sm file:font-bold file:text-navy-900"
          />

          {/*
            A workbook's two questions. They are rendered **inside the same
            form** on purpose: the file input still holds the file, so
            answering costs one click rather than finding the file again.
          */}
          {preview.choose && (
            <WorkbookChoice
              choose={preview.choose}
              pending={previewPending}
              disabled={chosenFile === null}
              onAnswer={(answer) => {
                if (!chosenFile) return;
                const data = new FormData();
                data.set("file", chosenFile);
                data.set("sheetIndex", String(answer.sheetIndex));
                if (answer.headerRow !== undefined) {
                  data.set("headerRow", String(answer.headerRow));
                }
                previewAction(data);
              }}
            />
          )}

          <button
            type="submit"
            disabled={previewPending}
            className="mt-4 min-h-12 rounded-xl bg-flame-500 px-6 py-3 text-base font-bold text-navy-900 hover:bg-flame-400 disabled:opacity-60"
          >
            {previewPending ? "Reading…" : "Check my file"}
          </button>
          <p className="mt-2 text-xs text-navy-700">
            This reads the file and shows you what it would do. It writes
            nothing.
          </p>
        </form>
      </section>

      {preview.profileDrift && (
        <section
          data-testid="profile-drift"
          role="alert"
          className="mt-6 rounded-2xl border border-flame-500 bg-white p-5"
        >
          <h2 className="text-sm font-extrabold text-navy-900">
            This file does not match its saved settings
          </h2>
          <p className="mt-1 text-sm text-navy-800">{preview.profileDrift}</p>
        </section>
      )}

      {(preview.valueConcernSummary || preview.skippedRows) && (
        <ValueConcerns
          summary={preview.valueConcernSummary}
          concerns={preview.valueConcerns}
          skipped={preview.skippedRows}
        />
      )}

      {preview.plan && preview.sealed && (
        <Review
          plan={preview.plan}
          sealed={preview.sealed}
          filename={preview.filename}
          unknownColumns={preview.unknownColumns}
          action={confirmAction}
          pending={confirmPending}
          error={confirmed.error}
        />
      )}
    </>
  );
}

const VIA_LABEL: Record<string, string> = {
  template: "standard heading",
  saved: "your agency's profile",
  chosen: "chosen for this upload",
  unmapped: "not used",
};

function choiceLabel<T extends string>(
  choices: readonly { value: T; label: string }[],
  value: T | undefined,
): string {
  return choices.find((choice) => choice.value === value)?.label ?? String(value);
}

/**
 * How this file was read, shown before anything is written.
 *
 * **Read-only.** What a column means is BSCJ's decision, taken once after
 * looking at the agency's spreadsheet and recorded as a profile, so every
 * upload is read the same way and an agent cannot change it mid-import — by
 * accident or otherwise. What the agent gets is the clear preview: every
 * heading, what it was taken to be, and the four readings that a heading alone
 * cannot express.
 */
function MappingPanel({
  resolved,
  configured,
  profile,
}: {
  resolved: NonNullable<PreviewState["resolved"]>;
  configured: boolean;
  profile: PreviewState["profile"];
}) {
  const used = resolved.filter((column) => column.key);
  const ignored = resolved.filter((column) => !column.key);

  return (
    <details className="mb-4 rounded-xl border border-navy-200 bg-white p-4" open>
      <summary className="cursor-pointer text-sm font-bold text-navy-900">
        How we read your file ({used.length} of {resolved.length} columns used)
      </summary>

      <p className="mt-2 text-xs text-navy-700">
        {configured
          ? "BSCJ has set up how your spreadsheet is read. If any of this is wrong, tell us and we will change it — do not edit your file."
          : "Read using the standard headings, because no profile has been set up for your agency yet. If your export uses different wording, ask BSCJ to set one up."}
      </p>

      <ul className="mt-3 space-y-1 text-sm">
        {used.map((column) => (
          <li
            key={`${column.header}-${column.index}`}
            className="flex flex-col gap-0.5 border-b border-navy-100 pb-2 last:border-0 sm:grid sm:grid-cols-2 sm:gap-3"
          >
            <span className="break-all font-mono text-xs font-bold text-navy-900">
              {column.header || <em className="font-sans">(no heading)</em>}
            </span>
            <span className="text-navy-800">
              <span className="sm:hidden">Used as: </span>
              {column.key}{" "}
              <span className="text-xs text-navy-700">
                ({VIA_LABEL[column.via] ?? column.via})
              </span>
            </span>
          </li>
        ))}
      </ul>

      {ignored.length > 0 && (
        <p className="mt-3 text-xs text-navy-700">
          Not used:{" "}
          <span className="font-mono font-bold">
            {ignored.map((column) => column.header).join(", ")}
          </span>
        </p>
      )}

      {profile && (
        <dl className="mt-4 grid gap-2 border-t border-navy-100 pt-3 text-xs sm:grid-cols-2">
          <div>
            <dt className="font-bold uppercase tracking-wide text-navy-700">
              Second name column
            </dt>
            <dd className="text-navy-900">
              {choiceLabel(PROFILE_CHOICES.occupierRole, profile.occupierRole)}
            </dd>
          </div>
          <div>
            <dt className="font-bold uppercase tracking-wide text-navy-700">
              Dates
            </dt>
            <dd className="text-navy-900">
              {choiceLabel(PROFILE_CHOICES.dateOrder, profile.dateOrder)}
            </dd>
          </div>
          <div>
            <dt className="font-bold uppercase tracking-wide text-navy-700">
              Addresses
            </dt>
            <dd className="text-navy-900">
              {choiceLabel(PROFILE_CHOICES.addressMode, profile.addressMode)}
            </dd>
          </div>
          <div>
            <dt className="font-bold uppercase tracking-wide text-navy-700">
              Missing landlord contact
            </dt>
            <dd className="text-navy-900">
              {choiceLabel(PROFILE_CHOICES.landlordMatch, profile.landlordMatch)}
            </dd>
          </div>
        </dl>
      )}
    </details>
  );
}

function Review({
  plan,
  sealed,
  filename,
  unknownColumns,
  action,
  pending,
  error,
}: {
  plan: NonNullable<PreviewState["plan"]>;
  sealed: string;
  filename?: string;
  unknownColumns?: string[];
  action: (formData: FormData) => void;
  pending: boolean;
  error?: string;
}) {
  const { counts } = plan;
  const conflicts = plan.rows.filter((row) => row.action === "conflict");
  /*
    Two different kinds of row end up as `error`, and calling both "cannot be
    read" is misleading: a row held because its landlord has no email address
    was read perfectly well, and the fix is a different one — an address in the
    spreadsheet, or a word with BSCJ about the setting. They are separated so
    each gets the instruction that actually applies to it.
  */
  const allErrors = plan.rows.filter((row) => row.action === "error");
  /*
    A row held because the agency's policy says not to record a landlord it
    cannot contact, and a row held because **two landlords share that name**,
    are different problems with different fixes. They were grouped together
    under the policy's explanation, which told an agent their settings said
    something they did not: `match_existing_by_name` records contactless
    landlords, and holds this row only because the name is ambiguous.
  */
  const heldByPolicy = allErrors.filter(
    (row) =>
      row.landlordContactMissing === true &&
      row.errors?.[0]?.column === "landlord_email",
  );
  const heldByAmbiguity = allErrors.filter(
    (row) =>
      row.landlordContactMissing === true &&
      row.errors?.[0]?.column === "landlord_name",
  );
  const errors = allErrors.filter((row) => row.landlordContactMissing !== true);
  /** Rows that will be written with a landlord we have no way of contacting. */
  const contactless = plan.rows.filter(
    (row) => row.action === "create" && row.landlordContactMissing === true,
  );
  /*
    Rows that cannot be written until somebody says who the landlord is. A
    unique matching name is evidence, not identity — two landlords can share
    one — so the import suggests and a person decides.
  */
  const identities = plan.rows.filter(
    (row) => row.landlordChoiceRequired === true,
  );

  return (
    <form action={action} className="mt-4">
      <input type="hidden" name="plan" value={sealed} />

      <section className="rounded-3xl bg-white shadow-card ring-1 ring-navy-900/5 p-5">
        <h2 className="text-sm font-extrabold text-navy-900">
          2. Check what this will do
        </h2>
        {filename && (
          <p className="mt-1 text-xs text-navy-700">
            From <span className="font-bold">{filename}</span>
          </p>
        )}

        {error && (
          <p
            role="alert"
            className="mt-4 rounded-xl border border-flame-500 bg-flame-400/10 px-4 py-3 text-sm font-semibold text-navy-900"
          >
            {error}
          </p>
        )}

        {unknownColumns && unknownColumns.length > 0 && (
          <p className="mt-4 rounded-xl border border-navy-200 bg-navy-50 px-4 py-3 text-sm text-navy-900">
            These columns were not recognised and will be ignored:{" "}
            <span className="font-mono text-xs font-bold">
              {unknownColumns.join(", ")}
            </span>
            . If one of them holds something you need, rename it to match the
            template and upload again.
          </p>
        )}

        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <Count label="To be added" value={counts.create} emphasis />
          <Count label="Need a decision" value={counts.conflict} />
          <Count label="Already match" value={counts.unchanged} />
          <Count label="Repeated" value={counts.duplicate_in_file} />
          <Count label="Not imported" value={counts.error} />
        </dl>

        {heldByPolicy.length > 0 && (
          <div className="mt-5 rounded-xl border border-edge bg-navy-50 p-4">
            <h3 className="text-sm font-extrabold text-navy-900">
              {heldByPolicy.length} row
              {heldByPolicy.length === 1 ? " was" : "s were"} held — no landlord
              email address
            </h3>
            <p className="mt-1 text-xs text-navy-700">
              Your agency&rsquo;s import settings say to hold these rather than
              record a landlord we cannot contact. Add the email addresses to
              those rows and upload the file again; everything else below still
              goes in. If your portfolio genuinely has no addresses for these
              landlords, ask BSCJ to change the setting for your agency.
            </p>
            <ul className="mt-3 space-y-1">
              {heldByPolicy.slice(0, 50).map((row) => (
                <li key={row.line} className="text-sm">
                  <span className="font-bold text-navy-900">Row {row.line}</span>{" "}
                  <span className="text-navy-700">{row.address}</span>
                </li>
              ))}
            </ul>
            {heldByPolicy.length > 50 && (
              <p className="mt-2 text-xs text-navy-700">
                …and {heldByPolicy.length - 50} more.
              </p>
            )}
          </div>
        )}

        {/*
          A different problem entirely: the name is on file more than once, so
          there is nothing sensible to suggest. Saying "your settings say to
          hold these" here would be describing a setting that says the opposite.
        */}
        {heldByAmbiguity.length > 0 && (
          <div className="mt-5 rounded-xl border border-edge bg-navy-50 p-4">
            <h3 className="text-sm font-extrabold text-navy-900">
              {heldByAmbiguity.length} row
              {heldByAmbiguity.length === 1 ? " was" : "s were"} held — more than
              one landlord of that name
            </h3>
            <p className="mt-1 text-xs text-navy-700">
              These rows carry no landlord email, and you already have more than
              one landlord with that name — so there is no way to tell which is
              meant, and guessing would attach the property to the wrong person.
              Add an email address to those rows and upload again. They may
              genuinely be two different people, so nothing is merged.
            </p>
            <ul className="mt-3 space-y-1">
              {heldByAmbiguity.slice(0, 50).map((row) => (
                <li key={row.line} className="text-sm">
                  <span className="font-bold text-navy-900">Row {row.line}</span>{" "}
                  <span className="text-navy-700">{row.address}</span>
                </li>
              ))}
            </ul>
            {heldByAmbiguity.length > 50 && (
              <p className="mt-2 text-xs text-navy-700">
                …and {heldByAmbiguity.length - 50} more.
              </p>
            )}
          </div>
        )}

        {contactless.length > 0 && (
          <div className="mt-5 rounded-xl border border-edge bg-navy-50 p-4">
            <h3 className="text-sm font-extrabold text-navy-900">
              {contactless.length} propert{contactless.length === 1 ? "y" : "ies"}{" "}
              will be recorded with no landlord email address
            </h3>
            {/*
              Said here rather than left to be discovered later. Recording a
              contactless landlord is a legitimate choice — the property, its
              address and its due date are all worth having — but it defers
              something, and the person confirming the import should know what.
            */}
            <p className="mt-1 text-xs text-navy-700">
              The property, its address and its certificate date are recorded
              normally, and we will not invent an address. What has to wait is
              anything that needs to <span className="font-bold">reach</span>{" "}
              that landlord: sending them a certificate, or issuing them an
              invoice, will ask for an address before it goes anywhere. You can
              add one at any time on the landlord&rsquo;s own page.
            </p>
          </div>
        )}

        {errors.length > 0 && (
          <div className="mt-5 rounded-xl border border-flame-500 bg-flame-400/10 p-4">
            <h3 className="text-sm font-extrabold text-navy-900">
              {errors.length} row{errors.length === 1 ? "" : "s"} cannot be read
            </h3>
            <p className="mt-1 text-xs text-navy-700">
              These are skipped. Everything else can still go in — fix these in
              your spreadsheet and upload it again afterwards.
            </p>
            <ul className="mt-3 space-y-2">
              {errors.slice(0, 50).map((row) => (
                <li key={row.line} className="text-sm">
                  <span className="font-bold text-navy-900">
                    Row {row.line}
                  </span>{" "}
                  <span className="text-navy-700">{row.address}</span>
                  <ul className="mt-1 ml-4 list-disc text-xs text-navy-700">
                    {row.errors?.map((problem, index) => (
                      <li key={index}>
                        <span className="font-mono font-bold">
                          {problem.column}
                        </span>
                        : {problem.message}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
            {errors.length > 50 && (
              <p className="mt-2 text-xs text-navy-700">
                …and {errors.length - 50} more.
              </p>
            )}
          </div>
        )}

        {identities.length > 0 && (
          <div className="mt-5">
            <h3 className="text-sm font-extrabold text-navy-900">
              {identities.length} propert{identities.length === 1 ? "y" : "ies"}{" "}
              where we need to know which landlord this is
            </h3>
            <p className="mt-1 text-xs text-navy-700">
              These rows have no landlord email, and the name already appears in
              your portfolio. A name is not proof it is the same person, so
              nothing is attached until you say. Rows you leave unanswered are
              not imported.
            </p>

            <ul className="mt-3 space-y-3">
              {identities.map((row) => (
                <IdentityRow key={row.line} row={row} />
              ))}
            </ul>
          </div>
        )}

        {conflicts.length > 0 && (
          <div className="mt-5">
            <h3 className="text-sm font-extrabold text-navy-900">
              {conflicts.length} propert{conflicts.length === 1 ? "y" : "ies"}{" "}
              you already have, with differences
            </h3>
            <p className="mt-1 text-xs text-navy-700">
              Nothing here changes unless you tick it. Leaving a row alone keeps
              what you already have.
            </p>

            <ul className="mt-3 space-y-3">
              {conflicts.map((row) => (
                <ConflictRow key={row.line} row={row} />
              ))}
            </ul>
          </div>
        )}

        <details className="mt-5">
          <summary className="cursor-pointer text-sm font-bold text-navy-900">
            Every row ({plan.rows.length})
          </summary>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead>
                <tr className="border-b-2 border-navy-200 text-xs uppercase tracking-wide text-navy-700">
                  <th className="py-2 pr-3 font-bold">Row</th>
                  <th className="py-2 pr-3 font-bold">Property</th>
                  <th className="py-2 pr-3 font-bold">Landlord</th>
                  <th className="py-2 pr-3 font-bold">Certificate expiry</th>
                  <th className="py-2 font-bold">What happens</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-navy-100">
                {plan.rows.map((row) => (
                  <tr key={row.line}>
                    <td className="py-2 pr-3 align-top text-navy-700">
                      {row.line}
                    </td>
                    <td className="py-2 pr-3 align-top text-navy-900">
                      {row.address}
                      {row.action === "duplicate_in_file" && (
                        <span className="block text-xs text-navy-700">
                          Same as row {row.duplicateOfLine}
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3 align-top text-navy-700">
                      {row.record?.landlord.name ?? "—"}
                      {row.landlordExisting && (
                        <span className="block text-xs text-navy-700">
                          Same email as one on file — will be reused
                        </span>
                      )}
                      {row.landlordChoiceRequired && (
                        <span className="block text-xs font-bold text-navy-700">
                          Needs a decision — see above
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3 align-top text-navy-700">
                      {row.dueDateLong ?? "Not known"}
                    </td>
                    <td className="py-2 align-top">
                      <Badge action={row.action} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>

      <section className="mt-4 rounded-3xl bg-white shadow-card ring-1 ring-navy-900/5 p-5">
        <h2 className="text-sm font-extrabold text-navy-900">3. Confirm</h2>
        <p className="mt-2 text-sm text-navy-700">
          This adds up to <span className="font-bold">{counts.create}</span>{" "}
          propert{counts.create === 1 ? "y" : "ies"}, plus any differences you
          ticked above. No work is booked and no tenant is contacted.
        </p>
        {identities.length > 0 && (
          <p className="mt-2 text-sm font-bold text-navy-900">
            {identities.length} of them need a landlord chosen above. Any you
            leave unanswered are left out, and you can import them again.
          </p>
        )}
        <button
          type="submit"
          disabled={pending || counts.create + conflicts.length === 0}
          className="mt-4 min-h-12 rounded-xl bg-flame-500 px-6 py-3 text-base font-bold text-navy-900 hover:bg-flame-400 disabled:opacity-60"
        >
          {pending ? "Importing…" : "Import these properties"}
        </button>
        {counts.create + conflicts.length === 0 && (
          <p className="mt-2 text-xs text-navy-700">
            There is nothing to write — every row is already in your portfolio,
            repeated, or could not be read.
          </p>
        )}
      </section>
    </form>
  );
}

/**
 * One property whose landlord has to be identified before it can be written.
 *
 * Neither option is preselected and there is no default: a radio group nobody
 * touched submits nothing, and the server reads that as "unanswered" and holds
 * the row. Attaching a property — and the invoices that follow it — to whoever
 * shares a name is the outcome this exists to prevent, and the second option
 * exists because distinct people genuinely do share names. Nobody is told to
 * merge two records on that evidence.
 */
function IdentityRow({ row }: { row: PlannedRow }) {
  const [choice, setChoice] = useState<"existing" | "new" | null>(null);
  const name = row.record?.landlord.name ?? "";

  return (
    <li className="rounded-xl border border-edge bg-navy-50 p-4">
      <p className="text-sm font-bold text-navy-900">
        Row {row.line} — {row.address}
      </p>
      <p className="mt-1 text-sm text-navy-700">
        Your file says the landlord is{" "}
        <span className="font-bold text-navy-900">{name}</span>, with no email.
        You already have a landlord called{" "}
        <span className="font-bold text-navy-900">
          {row.suggestedLandlordName ?? name}
        </span>
        .
      </p>

      <div className="mt-3 space-y-2">
        <label className="flex items-start gap-2 text-sm text-navy-900">
          <input
            type="radio"
            name={`landlord-${row.line}`}
            value="existing"
            checked={choice === "existing"}
            onChange={() => setChoice("existing")}
            className="mt-0.5 h-4 w-4"
          />
          <span>
            <span className="font-bold">It is the same person.</span> Add this
            property to the landlord you already have.
          </span>
        </label>

        <label className="flex items-start gap-2 text-sm text-navy-900">
          <input
            type="radio"
            name={`landlord-${row.line}`}
            value="new"
            checked={choice === "new"}
            onChange={() => setChoice("new")}
            className="mt-0.5 h-4 w-4"
          />
          <span>
            <span className="font-bold">It is a different person</span> who
            happens to have the same name. Record them separately.
          </span>
        </label>
      </div>

      {choice === null && (
        <p className="mt-2 text-xs font-bold text-navy-700">
          Not answered — this row will not be imported.
        </p>
      )}
    </li>
  );
}

/**
 * One conflicting property.
 *
 * The checkbox is **unticked by default and named per row**, so the submission
 * carries an explicit decision for each one and an absent value is read as
 * "leave it alone". A row whose differences an import may not apply gets no
 * checkbox at all, rather than one that would silently do nothing.
 */
function ConflictRow({ row }: { row: PlannedRow }) {
  const [apply, setApply] = useState(false);
  const applicable = row.conflictsApplicable === true;

  return (
    <li className="rounded-xl border border-flame-500 bg-flame-400/5 p-4">
      <p className="text-sm font-bold text-navy-900">
        Row {row.line} — {row.address}
      </p>

      <ul className="mt-2 space-y-2">
        {row.conflicts?.map((conflict, index) => (
          <li key={index} className="text-sm">
            <span className="font-bold text-navy-900">{conflict.field}</span>
            <div className="mt-0.5 grid gap-1 sm:grid-cols-2">
              <p className="text-navy-700">
                <span className="text-xs uppercase tracking-wide text-navy-700">
                  You have
                </span>
                <br />
                {conflict.current}
              </p>
              <p className="text-navy-700">
                <span className="text-xs uppercase tracking-wide text-navy-700">
                  Your file says
                </span>
                <br />
                {conflict.incoming}
              </p>
            </div>
            <p className="mt-1 text-xs text-navy-700">{conflict.effect}</p>
          </li>
        ))}
      </ul>

      {applicable ? (
        <label className="mt-3 flex items-start gap-2 text-sm font-bold text-navy-900">
          <input
            type="checkbox"
            name={`resolution-${row.line}`}
            value="update"
            checked={apply}
            onChange={(event) => setApply(event.target.checked)}
            className="mt-0.5 h-4 w-4"
          />
          Apply these changes to this property
        </label>
      ) : (
        <p className="mt-3 text-xs font-bold text-navy-700">
          This one needs changing on the property itself — an import will not do
          it.
        </p>
      )}
    </li>
  );
}

function Count({
  label,
  value,
  emphasis,
}: {
  label: string;
  value: number;
  emphasis?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border-2 p-3 ${
        emphasis ? "border-navy-600 bg-navy-50" : "border-navy-200 bg-white"
      }`}
    >
      <dt className="text-xs font-bold uppercase tracking-wide text-navy-700">
        {label}
      </dt>
      <dd className="mt-0.5 text-2xl font-extrabold text-navy-900">{value}</dd>
    </div>
  );
}

/**
 * What actually happened.
 *
 * Reports a partial failure **as a partial failure**, with the rows that did
 * not go in named by line number. "Some of it worked" is not something an
 * agent can act on; "rows 14 and 88 did not" is.
 */
function Result({ state }: { state: ConfirmState }) {
  const done = state.done;
  if (!done) return null;

  const failed = done.rows.filter((row) => row.outcome === "failed");
  const skipped = done.rows.filter((row) => row.outcome === "skipped");

  return (
    <section className="mt-4 rounded-3xl bg-white shadow-card ring-1 ring-navy-900/5 p-5">
      <h2 className="text-lg font-extrabold text-navy-900">
        {done.failed === 0 ? "Import finished" : "Import partly finished"}
      </h2>

      {done.repeat && (
        <p className="mt-2 rounded-xl border border-navy-200 bg-navy-50 px-4 py-3 text-sm text-navy-900">
          This import had already been submitted, so nothing was written twice.
          Here is what it did the first time.
        </p>
      )}

      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Count label="Added" value={done.created} emphasis />
        <Count label="Updated" value={done.updated} />
        <Count label="Left alone" value={done.skipped} />
        <Count label="Failed" value={done.failed} />
      </dl>

      {failed.length > 0 && (
        <div className="mt-5 rounded-xl border border-flame-500 bg-flame-400/10 p-4">
          <h3 className="text-sm font-extrabold text-navy-900">
            These rows did not go in
          </h3>
          <ul className="mt-2 space-y-1 text-sm text-navy-700">
            {failed.map((row) => (
              <li key={row.line}>
                Row {row.line} — {"reason" in row ? row.reason : ""}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-navy-700">
            Everything else is in. Fix these rows and import them on their own —
            re-uploading the whole file is safe, the rest will show as already
            in your portfolio.
          </p>
        </div>
      )}

      {skipped.length > 0 && (
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-bold text-navy-900">
            {skipped.length} row{skipped.length === 1 ? "" : "s"} left alone
          </summary>
          <ul className="mt-2 space-y-1 text-sm text-navy-700">
            {skipped.map((row) => (
              <li key={row.line}>
                Row {row.line} — {"reason" in row ? row.reason : ""}
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="mt-5 flex flex-wrap gap-3">
        <Link
          href="/portal/portfolio"
          className="inline-flex items-center justify-center text-center min-h-12 rounded-xl bg-flame-500 px-6 py-3 text-base font-bold text-navy-900 hover:bg-flame-400"
        >
          See my portfolio
        </Link>
        {/*
          A plain anchor, deliberately. This page is already at this URL, so a
          client-side <Link> is a no-op that leaves the wizard on "Import
          finished" with no way back to the upload form; a full load resets it.
        */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a
          href="/portal/portfolio/import"
          className="inline-flex items-center justify-center text-center min-h-12 rounded-xl border border-edge px-6 py-3 text-base font-bold text-navy-900 hover:border-navy-600"
        >
          Import another file
        </a>
      </div>
    </section>
  );
}

/**
 * The two questions a workbook asks that a CSV does not.
 *
 * Shown rather than answered. A sheet chosen for somebody is how last year's
 * archive gets imported over this year, and a heading row guessed wrong puts
 * a title line where the column names should be — both silent, both expensive.
 *
 * Each option carries the sheet's size and its first rows, because "Sheet1"
 * and "Sheet2" tell nobody anything and the content does.
 */
function WorkbookChoice({
  choose,
  pending,
  disabled,
  onAnswer,
}: {
  choose: NonNullable<PreviewState["choose"]>;
  pending: boolean;
  disabled: boolean;
  onAnswer: (answer: { sheetIndex: number; headerRow?: number }) => void;
}) {
  const askingAboutHeader = choose.reason === "header";
  const sheet =
    choose.sheetIndex !== undefined
      ? choose.sheets.find((option) => option.index === choose.sheetIndex)
      : undefined;

  /*
    **No sheet is pre-selected.** The first tab is as often last year's archive
    as this year's portfolio, and a default that one click accepts is a choice
    made for somebody. When the question is the heading row the sheet is
    already known and this holds it.
  */
  const [sheetIndex, setSheetIndex] = useState<number | null>(
    choose.sheetIndex ?? null,
  );
  const [headerRow, setHeaderRow] = useState(sheet?.headerRow ?? 0);

  return (
    <section
      data-testid="workbook-choice"
      className="mb-4 rounded-2xl border border-flame-500 bg-flame-400/10 p-4"
    >
      <h3 className="text-sm font-extrabold text-navy-900">
        {askingAboutHeader
          ? "Which row has the column headings?"
          : "Which sheet holds the portfolio?"}
      </h3>
      <p className="mt-1 text-xs text-navy-700">
        {askingAboutHeader
          ? "This sheet does not start with headings that are recognised, so it needs checking rather than guessing."
          : "This workbook has more than one sheet with something in it. Nothing is read until you say which."}
      </p>

      {!askingAboutHeader && (
        <ul className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-2">
          {choose.sheets.map((option) => (
            <li key={option.index} className="min-w-0">
              <label className="flex min-w-0 cursor-pointer gap-3 rounded-xl border border-navy-200 bg-white p-3">
                <input
                  type="radio"
                  name="chooseSheet"
                  value={option.index}
                  checked={sheetIndex === option.index}
                  onChange={() => setSheetIndex(option.index)}
                  className="mt-1"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-navy-900">
                    {option.name}
                  </span>
                  <span className="block text-xs text-navy-700">
                    {option.rows} row{option.rows === 1 ? "" : "s"},{" "}
                    {option.columns} column{option.columns === 1 ? "" : "s"} ·{" "}
                    {option.headerReason}
                  </span>
                  {option.sample[0] && (
                    <span className="mt-1 block truncate text-xs text-navy-700">
                      Starts: {option.sample[0].filter(Boolean).join(" · ")}
                    </span>
                  )}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}

      {askingAboutHeader && sheet && (
        <>
          <p className="mt-2 text-xs font-semibold text-navy-900">
            {sheet.headerReason}
          </p>
          <ul className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-2">
            {sheet.sample.map((row, index) => (
              <li key={index} className="min-w-0">
                <label className="flex min-w-0 cursor-pointer gap-3 rounded-xl border border-navy-200 bg-white p-3">
                  <input
                    type="radio"
                    name="chooseHeaderRow"
                    value={index}
                    checked={headerRow === index}
                    onChange={() => setHeaderRow(index)}
                    className="mt-1"
                  />
                  <span className="min-w-0">
                    <span className="block text-xs font-bold text-navy-700">
                      Row {index + 1}
                    </span>
                    <span className="block truncate text-sm text-navy-900">
                      {row.filter(Boolean).join(" · ") || "(empty)"}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-navy-700">
            Rows above the one you pick are skipped, and shown on the preview so
            you can check none of them was data.
          </p>
        </>
      )}

      {/*
        `type="button"`, deliberately. Submitting the surrounding form would
        send an empty file input — React has already reset it — so this sends
        the file the browser still holds, together with the answer.
      */}
      <button
        type="button"
        disabled={pending || disabled || sheetIndex === null}
        onClick={() => {
          if (sheetIndex === null) return;
          onAnswer(
            askingAboutHeader ? { sheetIndex, headerRow } : { sheetIndex },
          );
        }}
        className="mt-3 rounded-xl bg-navy-900 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-60"
      >
        {pending
          ? "Reading…"
          : askingAboutHeader
            ? "Use this row"
            : "Use this sheet"}
      </button>
      {!disabled && sheetIndex === null && (
        <p className="mt-2 text-xs text-navy-700">Pick a sheet to continue.</p>
      )}
      {disabled && (
        <p className="mt-2 text-xs text-navy-700">
          Choose the file again to continue — the browser cleared it.
        </p>
      )}
    </section>
  );
}

/**
 * What the spreadsheet had already lost before it was uploaded.
 *
 * **Reported, never repaired.** Excel stores `07512851193` typed into a
 * General cell as the number 7512851193, and the zero is gone from the file.
 * Adding one back here would be this software inventing a telephone number,
 * which on a gas safety record is a number nobody can ring — so the screen
 * says what happened and who can fix it.
 */
function ValueConcerns({
  summary,
  concerns,
  skipped,
}: {
  summary?: string;
  concerns?: { row: number; heading: string; message: string }[];
  skipped?: string[][];
}) {
  return (
    <section
      data-testid="value-concerns"
      className="mt-6 rounded-3xl bg-white shadow-card ring-1 ring-navy-900/5 p-5"
    >
      <h2 className="text-sm font-extrabold text-navy-900">
        What the spreadsheet had already changed
      </h2>

      {summary ? (
        <>
          <p className="mt-1 text-sm text-navy-700">{summary}</p>
          <ul className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-2">
            {concerns?.slice(0, 8).map((concern, index) => (
              <li
                key={`${concern.row}-${concern.heading}-${index}`}
                className="rounded-xl border border-navy-200 bg-navy-50 px-3 py-2 text-xs text-navy-800"
              >
                <strong>
                  Row {concern.row}, “{concern.heading}”
                </strong>{" "}
                — {concern.message}
              </li>
            ))}
          </ul>
          {concerns && concerns.length > 8 && (
            <p className="mt-2 text-xs text-navy-700">
              and {concerns.length - 8} more like it.
            </p>
          )}
        </>
      ) : (
        <p className="mt-1 text-sm text-navy-700">
          Nothing in the file looks as though it lost a leading zero, or holds a formula.
        </p>
      )}

      {skipped && skipped.length > 0 && (
        <>
          <h3 className="mt-4 text-xs font-extrabold uppercase tracking-wide text-navy-700">
            Rows skipped above the headings
          </h3>
          <ul className="mt-2 grid gap-1">
            {skipped.slice(0, 5).map((row, index) => (
              <li key={index} className="truncate text-xs text-navy-700">
                {row.filter(Boolean).join(" · ")}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-navy-700">
            These were above the heading row, so they were not imported. If one
            of them was a property, choose a different heading row.
          </p>
        </>
      )}
    </section>
  );
}
