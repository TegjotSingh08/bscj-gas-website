/**
 * Clearing the second step for one named account, from the terminal.
 *
 * The only way in when the phone is gone. It is a function so a test can run
 * the exact statement against a real database; `scripts/reset-second-step.mjs`
 * is its one caller, and nothing in the web application may import it.
 *
 * One statement: the clearing, the end of every session the account holds
 * (whoever has the phone may have one open) and the audit line happen together
 * or not at all. The password is left as it is.
 */
export type Run = (text: string, params: unknown[]) => Promise<Record<string, unknown>[]>;

export async function clearSecondStep(run: Run, email: string): Promise<boolean> {
  const rows = await run(
    `WITH cleared AS (
       UPDATE app_user
       SET totp_secret = NULL, session_version = session_version + 1, updated_at = now()
       WHERE email = $1 AND totp_secret IS NOT NULL
       RETURNING id
     ), logged AS (
       INSERT INTO audit_event (actor_description, kind, subject_type, subject_id)
       SELECT 'terminal command', 'account.second_step.reset', 'app_user', id::text FROM cleared
     )
     SELECT id FROM cleared`,
    [email.trim().toLowerCase()],
  );
  return rows.length === 1;
}
