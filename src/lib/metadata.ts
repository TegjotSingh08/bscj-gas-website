import type { Metadata } from "next";

import { business, cp12 } from "./business";
import { b2bSitePublished } from "./config/publication";

/**
 * The share image, described the way the root layout's auto-generated entry
 * describes it. Declaring the dimensions saves a scraper a second request and
 * lets WhatsApp lay the card out before the image arrives; the alt text
 * mirrors `app/opengraph-image.tsx`.
 */
const SHARE_IMAGE = {
  url: "/opengraph-image",
  width: 1200,
  height: 630,
  type: "image/png",
  alt: `${business.name} — Gas Safety Certificate Wolverhampton ${cp12.priceDisplay}`,
} as const;

/**
 * The share image for the agency-facing pages. The certificate card above is
 * right for /book and the CP12 page, and wrong for a page about portfolios.
 */
export const AGENCY_SHARE_IMAGE = {
  url: "/share/agencies",
  width: 1200,
  height: 630,
  type: "image/png",
  alt: `${business.name} — gas safety for property portfolios`,
} as const;

/** The agency-facing pages; everything else keeps the certificate card. */
const AGENCY_PATHS: ReadonlySet<string> = new Set([
  "/letting-agents",
  "/portfolio-management",
  "/how-it-works",
  "/gas-safety-and-boiler-servicing",
  "/request-a-demo",
  "/commercial-enquiries",
  "/agency-login",
]);

function shareImageFor(path: string) {
  const agency =
    AGENCY_PATHS.has(path) ||
    (b2bSitePublished() && (path === "/" || path === "/about"));
  return agency ? AGENCY_SHARE_IMAGE : SHARE_IMAGE;
}

/**
 * Per-page Open Graph.
 *
 * Next merges `metadata` shallowly, so a page that declares `openGraph` at all
 * **replaces** the root layout's block rather than adding to it. Setting just
 * a URL therefore silently drops `og:image`, `og:site_name`, `og:locale` and
 * `og:type` — which is exactly what had happened to the CP12 landing page, the
 * one most likely to be shared into WhatsApp.
 *
 * So every page that needs its own `og:url` gets the whole object from here.
 * `og:title` and `og:description` are deliberately omitted: Next fills those
 * from the page's own `title` and `description`, and repeating them would be
 * two more places for the copy to drift.
 *
 * `path` is relative and resolves against `metadataBase` in the root layout,
 * which is the single definition of the production origin.
 */
export function pageOpenGraph(path: string): Metadata["openGraph"] {
  return {
    type: "website",
    locale: "en_GB",
    siteName: business.name,
    url: path,
    // Declared explicitly because the file-convention image is not carried
    // across when a route supplies its own openGraph block.
    images: [shareImageFor(path)],
  };
}
