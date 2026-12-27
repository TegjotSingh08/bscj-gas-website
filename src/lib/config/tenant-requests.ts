/**
 * Whether a private landlord may ask BSCJ to arrange a time with their tenant.
 *
 * Off unless the deployment says `BSCJ_TENANT_REQUESTS=1`, and the page and its
 * action both answer as if they did not exist without it. Read on each request.
 *
 * **It also refuses to open where the website's diary is a different one.** A
 * tenant's choice is checked against this office's calendar. If website bookings
 * are kept in another calendar, a tenant could be given a time a website customer
 * already has, so the switch alone is not enough.
 */
export function tenantRequestsOpen(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.BSCJ_TENANT_REQUESTS !== "1" || env.BSCJ_MARKETING_ONLY === "1") return false;
  const website = env.BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID?.trim();
  return !website || website === env.GOOGLE_CALENDAR_ID?.trim();
}
