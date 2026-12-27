/**
 * Who asked for the visit, in words a tenant would recognise. Pure.
 *
 * A letting agent by its name. A private landlord by the name they gave on the request
 * itself, and only for a request where the form told them we would do so. For
 * anything else nobody is named.
 */
export function requesterName(job: { organisationName: string | null; source?: string | null; customerSnapshot?: unknown }): string | null {
  if (job.organisationName) return `Your letting agent, ${job.organisationName},`;
  if (job.source !== "website_landlord") return null;
  const name = (job.customerSnapshot as { name?: unknown } | null)?.name;
  return typeof name === "string" && name.trim() ? `Your landlord, ${name.trim()},` : "Your landlord";
}
