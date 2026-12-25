"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";

import { SIGN_IN_CODES } from "@/lib/auth/sign-in-codes";

/**
 * The sign-in form, shared by the staff area and the agency portal.
 *
 * One credential check, one form. Both audiences are `app_user` rows verified
 * by the same server code; only the branding around them and where they land
 * afterwards differ, so both are props rather than a second component.
 *
 * One deliberate rule: **every failure says the same thing.** Distinguishing an
 * unknown address from a wrong password would turn this form into a way to
 * find out who works here, and the server already takes the same time over
 * both — saying so here would give away what that hides. A suspended user and
 * a suspended agency are refused with the same words, for the same reason.
 *
 * An account with a second step is asked for its code only once the server has
 * accepted the password, and nobody is signed in until both are right. The
 * password stays in this component's memory in between and is sent again with
 * the code, so there is no half-signed-in cookie to steal.
 */

const NOT_RECOGNISED = "Those details were not recognised.";
const WAIT = "Too many attempts. Wait 15 minutes and try again.";

/** What to say about a refusal, and whether to ask for a code. Anything unknown says the usual thing. */
const REFUSALS: Record<string, { message: string | null; askForCode: boolean }> = {
  [SIGN_IN_CODES.tooMany]: { message: WAIT, askForCode: false },
  [SIGN_IN_CODES.codeNeeded]: { message: null, askForCode: true },
  [SIGN_IN_CODES.codeWrong]: {
    message: "That code was not right, or has already been used. Wait for the next one and try again.",
    askForCode: true,
  },
  [SIGN_IN_CODES.codeLimited]: { message: WAIT, askForCode: true },
  [SIGN_IN_CODES.codeUnreadable]: {
    message:
      "The second step on this account cannot be checked, because the server key it was saved with has changed. It can only be removed from the terminal. See “Lost phone” in docs/OPERATIONS_SECURITY.md.",
    askForCode: false,
  },
};

const fieldClass =
  "mt-1.5 w-full rounded-xl border-2 border-navy-200 bg-white px-4 py-3 text-base text-navy-900 focus:border-flame-500 focus:outline-none";

/**
 * Only ever a path on this site, so `next` cannot become an open redirect.
 *
 * It must also stay inside the surface the person signed in to: an agency
 * arriving with `?next=/admin` gets their own dashboard, not a redirect loop
 * against a guard that will refuse them anyway.
 */
function safeNext(value: string | undefined, home: string): string {
  if (!value) return home;
  if (!value.startsWith("/") || value.startsWith("//")) return home;
  if (!value.startsWith(home)) return home;
  return value;
}

export function CredentialsForm({
  next,
  home,
}: {
  next?: string;
  /** Where this audience belongs: "/admin" or "/portal". */
  home: string;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Set once the password was accepted and a code is wanted. */
  const [accepted, setAccepted] = useState<{ email: string; password: string } | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);

    const form = new FormData(event.currentTarget);
    const details = accepted ?? {
      email: String(form.get("email") ?? ""),
      password: String(form.get("password") ?? ""),
    };

    try {
      const result = await signIn("credentials", {
        ...details,
        ...(accepted ? { code: String(form.get("code") ?? "") } : {}),
        redirect: false,
      });

      if (result?.error) {
        const refusal = REFUSALS[result.code ?? ""] ?? { message: NOT_RECOGNISED, askForCode: false };
        setError(refusal.message);
        setAccepted(refusal.askForCode ? details : null);
        return;
      }
      window.location.assign(safeNext(next, home));
    } catch {
      setError(NOT_RECOGNISED);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-6">
      {error && (
        <p
          role="alert"
          className="mb-4 rounded-xl border-2 border-flame-500 bg-flame-400/10 px-4 py-3 text-sm font-semibold text-navy-900"
        >
          {error}
        </p>
      )}

      {accepted ? (
        <div>
          <label htmlFor="code" className="block text-sm font-bold text-navy-900">
            Code from your authenticator app
          </label>
          <input
            id="code"
            name="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={9}
            autoFocus
            required
            aria-describedby="code-hint"
            className={fieldClass}
          />
          <p id="code-hint" className="mt-2 text-sm leading-relaxed text-navy-600">
            Six digits. The app shows a new code every 30 seconds.
          </p>
        </div>
      ) : (
        <>
          <div>
            <label htmlFor="email" className="block text-sm font-bold text-navy-900">
              Email
            </label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="username"
              required
              className={fieldClass}
            />
          </div>

          <div className="mt-4">
            <label
              htmlFor="password"
              className="block text-sm font-bold text-navy-900"
            >
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              className={fieldClass}
            />
          </div>
        </>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="mt-6 w-full rounded-xl bg-flame-500 px-6 py-4 text-base font-extrabold text-navy-900 hover:bg-flame-400 active:bg-flame-600 disabled:opacity-60"
      >
        {submitting ? "Signing in…" : "Sign in"}
      </button>

      {accepted && (
        <button
          type="button"
          onClick={() => {
            setAccepted(null);
            setError(null);
          }}
          className="mt-3 min-h-11 w-full rounded-xl px-6 py-2 text-sm font-bold text-navy-800 underline"
        >
          Start again
        </button>
      )}
    </form>
  );
}
