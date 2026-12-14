/**
 * The queries behind `npm run db:release-check`, kept here so a test can run them against a real (disposable) schema.
 *
 * **What this guards.** Migrating before the new build is live leaves the *old* build writing for a few minutes. Every
 * migration in the 0016–0021 range is additive and defaulted, so no old write is rejected (see
 * docs/RELEASE_HANDOVER.md, "Old build on the migrated schema"). Three things the old build can still leave behind that
 * the new build treats as wrong are checked here, plus what is waiting in the outbox:
 *
 *  1. a live invoice for a job with no `invoice_job` claim (the old build knows nothing of claims). Until repaired, a
 *     monthly invoice could pick that job up a second time;
 *  2. an invoice voided although it has payment history (the old build has no such guard);
 *  3. a monthly-billing agency (none should exist before the new build is live).
 */
export const CLAIMS_MISSING_SQL = `
  SELECT i.id AS invoice_id, i.primary_job_id AS job_id
    FROM invoice i
   WHERE i.primary_job_id IS NOT NULL AND i.status <> 'void'
     AND NOT EXISTS (SELECT 1 FROM invoice_job ij WHERE ij.job_id = i.primary_job_id)
  UNION
  SELECT l.invoice_id, l.job_id
    FROM invoice_line l JOIN invoice i ON i.id = l.invoice_id
   WHERE l.job_id IS NOT NULL AND i.status <> 'void'
     AND NOT EXISTS (SELECT 1 FROM invoice_job ij WHERE ij.job_id = l.job_id)`;

/** The same idempotent backfill migration 0018 ran; safe to repeat. */
export const CLAIMS_REPAIR_SQL = `
  INSERT INTO invoice_job (job_id, invoice_id)
    SELECT "primary_job_id", "id" FROM invoice WHERE "primary_job_id" IS NOT NULL AND "status" <> 'void'
  ON CONFLICT (job_id) DO NOTHING;
  INSERT INTO invoice_job (job_id, invoice_id)
    SELECT DISTINCT ON (l.job_id) l.job_id, i.id
      FROM invoice_line l JOIN invoice i ON i.id = l.invoice_id
     WHERE l.job_id IS NOT NULL AND i.status <> 'void'
     ORDER BY l.job_id, i.created_at
  ON CONFLICT (job_id) DO NOTHING`;

export const VOIDED_WITH_PAYMENTS_SQL = `
  SELECT i.id AS invoice_id FROM invoice i
   WHERE i.status = 'void'
     AND (i.paid_at IS NOT NULL OR EXISTS (SELECT 1 FROM payment p WHERE p.invoice_id = i.id))`;

export const MONTHLY_AGENCIES_SQL = `SELECT count(*)::int AS n FROM agent_organisation WHERE billing_cycle = 'monthly'`;

export const OUTBOX_WAITING_SQL = `
  SELECT state, channel, count(*)::int AS n FROM outbound_email
   WHERE state IN ('pending','failed') GROUP BY state, channel ORDER BY state, channel`;

/** Everything written to the tables the old build could touch since a given instant (ISO), for an operator to eyeball. */
export const WRITTEN_SINCE_SQL = `
  SELECT 'invoice' AS what, count(*)::int AS n FROM invoice WHERE created_at >= $1::timestamptz
  UNION ALL SELECT 'job', count(*)::int FROM job WHERE created_at >= $1::timestamptz
  UNION ALL SELECT 'property', count(*)::int FROM property WHERE created_at >= $1::timestamptz
  UNION ALL SELECT 'tenancy', count(*)::int FROM tenancy WHERE created_at >= $1::timestamptz`;
