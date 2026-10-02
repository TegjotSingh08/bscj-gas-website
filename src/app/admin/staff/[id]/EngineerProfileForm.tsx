"use client";

import { useActionState } from "react";

import { saveEngineerProfileAction, type ProfileState } from "./actions";
import type { EngineerCertificateProfile } from "@/lib/engineers/certificate-profile";

/**
 * One engineer's certificate details.
 *
 * **The two Gas Safe numbers are the thing this screen has to get right.**
 * The registration belongs to the business and the ID card number belongs to
 * the person; they are different identifiers on different lines of the
 * certificate, and a form that put them side by side with similar labels
 * would get them swapped eventually. So each says whose it is, in the label
 * and again in the hint.
 *
 * Nothing is prefilled with an example. Placeholders are shapes, not values —
 * a placeholder that looks like a real registration number is one somebody
 * will eventually save by accident.
 *
 * `inputMode="numeric"` is deliberately **absent** from the identifier
 * fields. These are text: a numeric keypad invites a numeric paste and the
 * values are stored, compared and printed as strings.
 */

const field =
  "mt-1 w-full rounded-xl border-2 border-navy-200 bg-white px-3 py-2 text-sm font-semibold text-navy-900 focus:border-flame-500";

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label
        htmlFor={id}
        className="block text-xs font-bold uppercase tracking-wide text-navy-600"
      >
        {label}
      </label>
      {children}
      {hint && <p className="mt-1 text-xs text-navy-600">{hint}</p>}
    </div>
  );
}

export function EngineerProfileForm({
  userId,
  accountName,
  profile,
}: {
  userId: string;
  accountName: string;
  profile: EngineerCertificateProfile;
}) {
  const [state, action, pending] = useActionState<ProfileState, FormData>(
    saveEngineerProfileAction,
    {},
  );

  return (
    <form action={action} className="mt-6 grid gap-6">
      <input type="hidden" name="userId" value={userId} />

      {state.error && (
        <div
          role="alert"
          className="rounded-xl border-2 border-flame-500 bg-flame-400/10 px-4 py-3 text-sm font-semibold text-navy-900"
        >
          <p>{state.error}</p>
          {state.problems && state.problems.length > 0 && (
            <ul className="mt-2 list-disc pl-5 font-normal">
              {state.problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {state.message && (
        <p
          role="status"
          data-testid="profile-saved"
          className="rounded-xl border-2 border-navy-200 bg-navy-50 px-4 py-3 text-sm font-semibold text-navy-900"
        >
          {state.message}
        </p>
      )}

      <section className="rounded-2xl border-2 border-navy-200 bg-white p-5">
        <h2 className="text-sm font-extrabold text-navy-900">
          Who carried out the inspection
        </h2>
        <div className="mt-4 grid gap-4">
          <Field
            id="printName"
            label="Engineer name, as printed"
            hint={`Leave empty to print the account name — ${accountName}.`}
          >
            <input
              id="printName"
              name="printName"
              type="text"
              className={field}
              defaultValue={profile.printName ?? ""}
              placeholder={accountName}
            />
          </Field>

          <Field
            id="idCardNumber"
            label="Gas Safe ID card number — the engineer's"
            hint="The number on this engineer's own licence card. Not the company registration. Stored and printed exactly as typed, including any leading zero."
          >
            <input
              id="idCardNumber"
              name="idCardNumber"
              type="text"
              autoComplete="off"
              className={field}
              defaultValue={profile.idCardNumber ?? ""}
              placeholder="Card number"
            />
          </Field>
        </div>
      </section>

      <section className="rounded-2xl border-2 border-navy-200 bg-white p-5">
        <h2 className="text-sm font-extrabold text-navy-900">
          The business the work is carried out under
        </h2>
        <p className="mt-1 text-xs text-navy-600">
          This appears on the engineer&rsquo;s certificates only. It is not
          BSCJ&rsquo;s invoice identity and it changes nothing a customer sees
          on the website.
        </p>
        <div className="mt-4 grid gap-4">
          <Field id="companyName" label="Company">
            <input
              id="companyName"
              name="companyName"
              type="text"
              className={field}
              defaultValue={profile.companyName ?? ""}
              placeholder="Registered or trading name"
            />
          </Field>

          <Field
            id="addressLines"
            label="Business address"
            hint="One line per line. Up to six."
          >
            <textarea
              id="addressLines"
              name="addressLines"
              rows={4}
              className={field}
              defaultValue={profile.addressLines.join("\n")}
              placeholder={"Unit and street\nArea\nTown"}
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="postcode" label="Postcode">
              <input
                id="postcode"
                name="postcode"
                type="text"
                className={field}
                defaultValue={profile.postcode ?? ""}
                placeholder="Postcode"
              />
            </Field>

            <Field
              id="phone"
              label="Telephone"
              hint="Stored as text, so a leading zero is kept."
            >
              <input
                id="phone"
                name="phone"
                type="text"
                autoComplete="off"
                className={field}
                defaultValue={profile.phone ?? ""}
                placeholder="Contact number"
              />
            </Field>
          </div>

          <Field
            id="gasSafeNumber"
            label="Gas Safe registration — the business's"
            hint="The registration number of the business above. Not the engineer's ID card number."
          >
            <input
              id="gasSafeNumber"
              name="gasSafeNumber"
              type="text"
              autoComplete="off"
              className={field}
              defaultValue={profile.gasSafeNumber ?? ""}
              placeholder="Registration number"
            />
          </Field>
        </div>
      </section>

      <div>
        <button
          type="submit"
          disabled={pending}
          className="rounded-xl bg-flame-500 px-5 py-3 text-sm font-extrabold text-navy-900 disabled:opacity-60"
        >
          {pending ? "Saving…" : "Save certificate profile"}
        </button>
      </div>
    </form>
  );
}
