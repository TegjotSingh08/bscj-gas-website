/**
 * Publication of the agency-facing public site.
 *
 * One switch, absent by default. With `BSCJ_AGENCY_PAGE=1` **at build time**
 * the B2B homepage, navigation and pages are published; without it every B2B
 * route answers 404 and the site is the private-customer site. Only the exact
 * value `"1"` counts: `"true"`, `"yes"` and `"0"` are all things somebody might
 * type meaning off or on, and a looser check would misread them.
 *
 * This release contains no portal, admin, engineer, tenant or payment code at
 * all, so there is nothing further to hide.
 */
export function agencyPagePublished(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return env.BSCJ_AGENCY_PAGE === "1";
}

export const b2bSitePublished = agencyPagePublished;

/** A bare https origin: no credentials, path, query or fragment. Anything else is ignored rather than half-used. */
function bareOrigin(value: string | undefined): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const plain = url.protocol === "https:" && !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash;
    return plain ? url.origin : null;
  } catch {
    return null;
  }
}

/**
 * Where "Agency login" leads. **Unset until an intended customer-facing portal
 * is approved**, in which case the page says access is by arrangement and links
 * nowhere.
 */
export function portalLoginHref(
  env: NodeJS.ProcessEnv = process.env,
): { signIn: string; forgot: string } | null {
  const origin = bareOrigin(env.BSCJ_PORTAL_URL);
  return origin ? { signIn: `${origin}/portal/login`, forgot: `${origin}/account/forgot` } : null;
}

/**
 * Where a landlord goes to have BSCJ arrange a time with their tenant.
 *
 * Read **at build time** from `BSCJ_TENANT_REQUEST_ORIGIN`, and absent by default,
 * so the choice is not shown at all. It is a plain link to a form on the operations
 * platform. This site handles none of what is typed there and holds no key to it.
 */
export function tenantRequestHref(env: NodeJS.ProcessEnv = process.env): string | null {
  const origin = bareOrigin(env.BSCJ_TENANT_REQUEST_ORIGIN);
  return origin ? `${origin}/arrange-with-tenant` : null;
}
