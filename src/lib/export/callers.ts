import "server-only";

import { eq } from "drizzle-orm";

import { requireAdminOrThrow, requireAgentOrThrow } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { agentOrganisations } from "@/lib/db/schema";
import { isId } from "@/lib/portfolio/queries";

/** The signed-in agency user, and their own agency. Takes nothing from the request, so nothing in it can name another. */
export async function agencyCaller() {
  const session = await requireAgentOrThrow();
  return { session, agency: { id: session.organisationId, name: session.user.organisationName ?? "" }, backHref: "/portal/records" };
}

/** An administrator, and the agency whose page they are on. Null when there is no such agency. */
export async function officeCaller(id: string) {
  const session = await requireAdminOrThrow();
  const db = getDb();
  if (!db || !isId(id)) return null;
  const [agency] = await db.select({ id: agentOrganisations.id, name: agentOrganisations.name }).from(agentOrganisations).where(eq(agentOrganisations.id, id)).limit(1);
  return agency ? { session, agency, backHref: `/admin/organisations/${agency.id}` } : null;
}
