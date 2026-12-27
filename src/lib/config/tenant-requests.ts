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
