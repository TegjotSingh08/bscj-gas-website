import "server-only";

import { recordAudit } from "@/lib/audit/record";
import { assertCan } from "@/lib/auth/roles";
import { NotAuthenticatedError, type Session } from "@/lib/auth/session";
import { bookingConfig } from "@/lib/booking/config";
import { isoDateInZone } from "@/lib/booking/time";
import { business } from "@/lib/business";
import { getLandlord } from "@/lib/portfolio/queries";
import { toCsv } from "./csv";
import { findCertificates, readCertificateFiles, readRegister } from "./queries";
import { overLimit, readCertificateFilter, REGISTER_HEADINGS } from "./rows";
import { zipParts } from "./zip";

/**
 * The two downloads, as responses. The portal and the office both answer with
 * these; what differs is only who may ask and whose records they are, which the
 * route has settled before calling.
 *
 * **A GET that changes nothing** except to record that it happened.
 */

export type Agency = { id: string; name: string };
type Caller = { session: Session; agency: Agency; backHref: string };

/** What the document route sends, as an attachment. */
const PRIVATE = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  // Belt and braces with the cross-site refusal below: no other site may load this as a subresource.
  "Cross-Origin-Resource-Policy": "same-origin",
} as const;

const NOTHING_RUNS = "default-src 'none'; object-src 'none'; frame-ancestors 'self'";

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Why there is no file, on a page.
 *
 * These links are followed by a person in a browser, so a JSON error would be
 * what they saw. Every value is escaped: an address is somebody else's text.
 */
function refusal(status: number, title: string, message: string, backHref: string, items: readonly string[] = []): Response {
  const list = items.length > 0 ? `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>` : "";
  return new Response(
    `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)}</title>` +
      `<style>body{font:1rem/1.6 system-ui,sans-serif;color:#0b1b30;max-width:36rem;margin:3rem auto;padding:0 1.25rem}h1{font-size:1.5rem;line-height:1.25}a{color:inherit;font-weight:700;display:inline-block;padding:.6rem 0}</style></head>` +
      `<body><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p>${list}<p><a href="${escapeHtml(backHref)}">Go back</a></p></body></html>`,
    { status, headers: { ...PRIVATE, "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": `${NOTHING_RUNS}; style-src 'unsafe-inline'` } },
  );
}

const json = (error: string, status: number) => Response.json({ error }, { status, headers: PRIVATE });

/**
 * Asked for by another website.
 *
 * The session cookie is `SameSite=Lax`, so an image, script or frame on another
 * site is already answered as signed out, and that is all the document route
 * relies on. A *link* there does carry the cookie. Following one would show the
 * other site nothing, but it would drop a file of an agency's records on the
 * person's machine and write an audit line they did not mean. The browser says
 * where a request came from, so it is refused before anything is read. A
 * browser too old to say is left to the cookie.
 */
function fromAnotherSite(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  return site === "cross-site" || site === "same-site";
}

/**
 * The guard's answer as a status: 401 with no session, and one 404 for every
 * other reason, so nothing is learnt about which agencies exist.
 */
export async function answer(request: Request, identify: () => Promise<Caller | null>, respond: (caller: Caller) => Promise<Response>): Promise<Response> {
  if (fromAnotherSite(request)) return json("cross_site", 403);
  let caller: Caller | null;
  try {
    caller = await identify();
  } catch (error) {
    return error instanceof NotAuthenticatedError ? json("unauthenticated", 401) : json("not_found", 404);
  }
  return caller ? respond(caller) : json("not_found", 404);
}

/** Whose file it is and the day it was made. Plain ASCII, so the header needs no encoding. */
function attachment(kind: string, agency: Agency, extension: string): string {
  const who = agency.name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 50).replace(/-+$/, "");
  return `attachment; filename="${[kind, who, isoDateInZone(new Date(), bookingConfig.timeZone)].filter(Boolean).join("-")}.${extension}"`;
}

/** Counts, and whose records. No address, name, number or filter. */
const audit = ({ session, agency }: Caller, kind: string, detail: Record<string, number>) =>
  recordAudit({ actorUserId: session.user.id, actorDescription: session.user.email, kind, subjectType: "agent_organisation", subjectId: agency.id, detail });

export async function registerDownload(caller: Caller): Promise<Response> {
  assertCan(caller.session.user.role, "portfolio:read");

  const register = await readRegister(caller.agency.id);
  if (register.status === "too_many") {
    return refusal(413, "That register is too large to download here", `Please call us on ${business.phoneDisplay} and we will arrange it.`, caller.backHref);
  }
  if (register.status === "unavailable") {
    return refusal(503, "The register could not be made just now", "Nothing was downloaded. Please try again in a few minutes.", caller.backHref);
  }

  await audit(caller, "export.register", { properties: register.properties, rows: register.rows.length });
  return new Response(toCsv(REGISTER_HEADINGS, register.rows), {
    headers: {
      ...PRIVATE,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": attachment("property-register", caller.agency, "csv"),
      "Content-Security-Policy": NOTHING_RUNS,
    },
  });
}

export async function certificatesDownload(caller: Caller, params: URLSearchParams): Promise<Response> {
  assertCan(caller.session.user.role, "certificate:read");
  const { agency, backHref } = caller;

  const parsed = readCertificateFilter({ from: params.get("from"), to: params.get("to"), landlord: params.get("landlord") });
  if (!parsed.ok) return refusal(400, "No certificates were downloaded", parsed.message, backHref);

  // Another agency's landlord and one that does not exist are the same answer.
  const { landlordId } = parsed.filter;
  if (landlordId && !(await getLandlord(agency.id, landlordId).catch(() => null))) {
    return refusal(404, "No certificates were downloaded", "That landlord could not be found.", backHref);
  }

  const unavailable = () => refusal(503, "The certificates could not be read just now", "Nothing was downloaded. Please try again in a few minutes.", backHref);
  const found = await findCertificates(agency.id, parsed.filter);
  if (!found) return unavailable();
  if (found.length === 0) {
    return refusal(404, "There are no certificates to download", "No released certificate has an inspection date in that range. Choose different dates.", backHref);
  }

  const tooMany = overLimit(found.length, found.reduce((sum, c) => sum + (c.sizeBytes ?? 0), 0));
  if (tooMany) return refusal(413, "That is too many for one download", tooMany, backHref);

  const read = await readCertificateFiles(caller.session.scope, found);
  if (read.status === "too_large") {
    return refusal(413, "That is too much for one download", "Choose a shorter range of dates, or one landlord, and download the rest separately.", backHref);
  }
  if (read.status === "unreadable") {
    return refusal(
      503,
      "A certificate could not be read, so nothing was downloaded",
      `We stopped rather than give you a folder with a gap in it. Try again in a few minutes. If it happens again, call us on ${business.phoneDisplay}, and choose dates that leave out what is listed here to download the others. Not read:`,
      backHref,
      read.labels,
    );
  }

  const parts = zipParts(read.files);
  await audit(caller, "export.certificates", { certificates: read.files.length });

  /*
    Sent a file at a time. The pieces are already in memory, bounded by the
    limit; this is so they are not joined into one more copy, and because a
    host may cap a response that is sent whole.
  */
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const part = parts.shift();
      if (part) controller.enqueue(part);
      else controller.close();
    },
  });
  return new Response(body, {
    headers: {
      ...PRIVATE,
      "Content-Type": "application/zip",
      "Content-Disposition": attachment("gas-safety-certificates", agency, "zip"),
      "Content-Security-Policy": NOTHING_RUNS,
    },
  });
}
