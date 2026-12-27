/**
 * Pages that exist in the codebase but are not published yet.
 *
 * **The distinction this exists to make honest.** A page was described as
 * "unpublished" because it carried `noindex` and was absent from the sitemap.
 * Neither is an access control: a route that exists is reachable by anyone who
 * types it the moment it is deployed, and `noindex` is a request to search
 * engines rather than a rule about who may read it.
 *
 * So publication is a switch, absent by default, and the route answers 404
 * without it — the same answer an unknown route gives, so the page's existence
 * is not disclosed either. Turning it on is an environment change on the
 * deployment: the owner decides when their page goes live, and deploying the
 * code does not decide it for them.
 *
 * Deliberately **not** a database setting. A public marketing page should not
 * take a query to render, and "is this launched" is a property of a deployment
 * rather than of the business's records.
 */

/**
 * Whether the letting-agent page is published on this deployment.
 *
 * Evaluated when the site is built, so the homepage, navigation and every B2B
 * page stay static and fast, and always agree with one another. Turning it on
 * is a variable plus a redeploy. Only the exact opt-in counts: `"false"`, `"0"` and `"no"` are all
 * things somebody might type meaning *off*, and a looser check would read every
 * one of them as on.
 */
export function agencyPagePublished(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return env.BSCJ_AGENCY_PAGE === "1";
}

/**
 * The whole agency-facing public site (B2B homepage, navigation, services and
 * demonstration pages) is published by the same single switch as the
 * letting-agent page. One decision, one variable: with it absent the public
 * site is exactly the existing private-customer site.
 */
export const b2bSitePublished = agencyPagePublished;

/**
 * Where "Agency login" leads.
 *
 * On a deployment that also hosts the portal this is the relative `/login`,
 * the one page that serves the office, engineers and agencies. A marketing-only deployment (`BSCJ_MARKETING_ONLY=1`) has
 * no portal, so `BSCJ_PORTAL_URL` names the origin that does, for example a
 * dedicated portal host. It must be a plain https origin: no credentials, path,
 * query or fragment, so nothing can smuggle a different destination in.
 * Anything else is ignored. Returns `null` when the portal is not reachable
 * from this deployment, and the page then says access is by arrangement
 * instead of linking to a 404.
 */
export function portalLoginHref(
  env: NodeJS.ProcessEnv = process.env,
): { signIn: string; forgot: string } | null {
  const raw = env.BSCJ_PORTAL_URL?.trim();
  if (raw) {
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
          signIn: `${url.origin}/login`,
          forgot: `${url.origin}/account/forgot`,
        };
      }
    } catch {
      /* fall through: an unusable value is no value */
    }
    return null;
  }
  if (env.BSCJ_MARKETING_ONLY === "1") return null;
  return { signIn: "/login", forgot: "/account/forgot" };
}
