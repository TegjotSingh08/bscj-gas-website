/**
 * How much of each kind of information is older than its proposed review point.
 *
 * **Counts only.** It reads no name, address or number, changes nothing, and is not
 * a deletion job: there is none. The review points are a proposal waiting for
 * approval (docs/RETENTION_PROPOSAL.md), and what is due is a question for a
 * person, because a dispute or an unpaid invoice can be a reason to keep it.
 *
 * Each figure excludes work that is still open. Records marked `kept` are counted
 * so that nobody mistakes them for something a clear-out may touch.
 */
export type RetentionCategory = { key: string; label: string; review: string; sql: string };

const YEAR = "interval '12 months'";
/** The job ended, one way or another, and that long ago. */
const ended = (job: string) => `${job}.lifecycle_status in ('completed', 'cancelled') and coalesce(${job}.completed_at, ${job}.cancelled_at, ${job}.updated_at) < now() - ${YEAR}`;

export const RETENTION_CATEGORIES: readonly RetentionCategory[] = [
  { key: "key_safe_details", label: "Key-safe details on finished jobs", review: "as soon as the job ends", sql: `select count(*)::int as n from job_access a join job j on j.id = a.job_id where a.method = 'key_safe' and j.lifecycle_status in ('completed', 'cancelled')` },
  { key: "access_arrangements", label: "Key holders and access arrangements", review: "12 months after the job", sql: `select count(*)::int as n from job_access a join job j on j.id = a.job_id where ${ended("j")}` },
  { key: "former_tenants", label: "Contact details of tenants who moved out", review: "12 months after they left", sql: `select count(*)::int as n from tenancy t where t.ended_on < (now() - ${YEAR})::date and (t.email is not null or t.phone is not null) and not exists (select 1 from job j where j.tenancy_id = t.id and not (${ended("j")}))` },
  { key: "job_tenant_details", label: "Tenant details copied onto finished jobs", review: "12 months after the job", sql: `select count(*)::int as n from job j where ${ended("j")} and jsonb_typeof(j.property_snapshot->'tenant') = 'object'` },
  { key: "unaccepted_requests", label: "Landlord requests that never became a visit", review: "12 months after the request closed", sql: `select count(*)::int as n from job j where j.source = 'website_landlord' and j.lifecycle_status = 'cancelled' and j.cancelled_at < now() - ${YEAR} and not exists (select 1 from invoice_job i where i.job_id = j.id) and not exists (select 1 from certificate c where c.job_id = j.id)` },
  { key: "dead_links", label: "Booking links that no longer work", review: "12 months after they expired", sql: `select count(*)::int as n from scheduling_token t where t.expires_at < now() - ${YEAR}` },
  { key: "certificates", label: "Gas safety certificates", review: "kept", sql: `select count(*)::int as n from certificate` },
  { key: "invoices", label: "Invoices", review: "kept", sql: `select count(*)::int as n from invoice` },
  { key: "payments", label: "Payments", review: "kept", sql: `select count(*)::int as n from payment` },
  { key: "audit", label: "Security and activity records", review: "kept", sql: `select count(*)::int as n from audit_event` },
];

export type RetentionLine = { key: string; label: string; review: string; count: number };

/** `run` must be on a read-only transaction. The caller makes it one. */
export async function retentionReport(run: (sql: string) => Promise<{ n: number }[]>): Promise<RetentionLine[]> {
  const lines: RetentionLine[] = [];
  for (const { key, label, review, sql } of RETENTION_CATEGORIES) lines.push({ key, label, review, count: Number((await run(sql))[0].n) });
  return lines;
}
