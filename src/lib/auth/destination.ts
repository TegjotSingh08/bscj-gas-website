import type { AppRole } from "./roles";

/**
 * Where somebody goes once they have signed in. Pure.
 *
 * One sign-in page serves the office, engineers and agencies, so it has to send each
 * of them to their own screens. **The role comes from the database row the server has
 * just read**, never from the browser, a link or the session token.
 *
 * This only chooses a page. It grants nothing: every page still makes its own check
 * (`requireAdmin`, `requireEngineer`, `requireAgent`).
 */
export const SIGN_IN_PATH = "/login";

const HOME: Readonly<Record<AppRole, string>> = {
  admin: "/admin",
  engineer: "/engineer",
  agent_owner: "/portal",
  agent_member: "/portal",
};

/** The areas each role may be returned to. An administrator can work an engineer's screens; nobody else crosses over. */
const AREAS: Readonly<Record<AppRole, readonly string[]>> = {
  admin: ["/admin", "/engineer"],
  engineer: ["/engineer"],
  agent_owner: ["/portal"],
  agent_member: ["/portal"],
};

const SIGN_IN_PAGES = [SIGN_IN_PATH, "/admin/login", "/portal/login"];

/**
 * The page they were heading for if it is theirs, otherwise their own front page.
 *
 * `next` comes from a link anybody can write. It is read as an address on this site
 * and must still be on this site, in one of the role's own areas, after that.
 */
export function destinationFor(role: AppRole, next?: unknown): string {
  const home = HOME[role];
  if (typeof next !== "string" || !next.startsWith("/")) return home;
  const here = "https://this-site.invalid";
  let url: URL;
  try {
    url = new URL(next, here);
  } catch {
    return home;
  }
  if (url.origin !== here || SIGN_IN_PAGES.includes(url.pathname)) return home;
  const theirs = AREAS[role].some((area) => url.pathname === area || url.pathname.startsWith(`${area}/`));
  return theirs ? `${url.pathname}${url.search}` : home;
}
