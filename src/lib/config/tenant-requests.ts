import { sharedDiaryProblems } from "./shared-diary";

/**
 * Whether a private landlord may ask BSCJ to arrange a time with their tenant.
 *
 * Off unless the deployment says `BSCJ_TENANT_REQUESTS=1`, and the page and its
 * action both answer as if they did not exist without it. Read on each request.
 *
 * **It also refuses to open unless the website shares this office's calendar and
 * its store of held times.** Otherwise a tenant could be given a time a website
 * customer already has, so the switch alone is not enough.
 */
export function tenantRequestsOpen(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.BSCJ_TENANT_REQUESTS !== "1" || env.BSCJ_MARKETING_ONLY === "1") return false;
  return sharedDiaryProblems(env).length === 0;
}

/**
 * Whether any tenant, a letting agent's or a landlord's, may choose a time online.
 *
 * Where a public website is known to take bookings of its own, both have to work
 * from one diary first, or a tenant could be given a time a customer already has.
 * Until then no invitation goes out, a link says to call, and the office books the
 * time by phone. Without a separate website there is no second diary to clash with.
 */
export function tenantsMayChooseTimes(env: NodeJS.ProcessEnv = process.env): boolean {
  return !env.BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID?.trim() || sharedDiaryProblems(env).length === 0;
}
