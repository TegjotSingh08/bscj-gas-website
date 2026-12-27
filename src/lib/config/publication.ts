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

/**
 * Where "Agency login" leads. **Unset until an intended customer-facing portal
 * is approved**, in which case the page says access is by arrangement and links
 * nowhere. `BSCJ_PORTAL_URL` must be a bare https origin (no credentials, path,
 * query or fragment); anything else is ignored rather than half-used.
 */
export function portalLoginHref(
  env: NodeJS.ProcessEnv = process.env,
): { signIn: string; forgot: string } | null {
  const raw = env.BSCJ_PORTAL_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const plain =
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      url.pathname === "/" &&
      !url.search &&
      !url.hash;
    if (plain) {
      return {
        signIn: `${url.origin}/portal/login`,
        forgot: `${url.origin}/account/forgot`,
      };
    }
  } catch {
    /* an unusable value is no value */
  }
  return null;
}
