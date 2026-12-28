import type { NextConfig } from "next";

/**
 * Response headers.
 *
 * Deliberately the uncontroversial set. A full Content-Security-Policy needs
 * nonces for Next's inline bootstrap and real testing against the deployed
 * app; adding one blind before launch would risk a white page for a customer
 * mid-booking. It is recorded as post-launch work in LAUNCH_CHECKLIST.md
 * instead. HSTS is left to the host, which sets it on the apex domain.
 */
const securityHeaders = [
  // No MIME sniffing. The JSON-LD blocks and the API responses are the two
  // places a sniffed content type could matter.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Nothing here should ever be framed — there is no embed use case, and a
  // framed booking form is a clickjacking target.
  { key: "X-Frame-Options", value: "DENY" },
  // Send the origin to third parties, never the full path. Booking URLs carry
  // no personal data, but the postcode endpoint is a POST from /book and the
  // referrer should not advertise the customer's journey.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The site asks for none of these, so nothing may.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
];

/**
 * Marketing-only build.
 *
 * `BSCJ_MARKETING_ONLY=1` at build time makes the deployment serve the public
 * website and the private-customer booking flow and nothing else: every
 * private surface is rewritten to a path that does not exist, so it answers
 * 404. The publication flag only controls marketing pages; the portal, admin,
 * engineer, tenant and payment routes are in the same build wherever it is
 * deployed, so this is what makes "marketing only" true of a deployment.
 *
 * Absent by default: the pilot and local development are unchanged. `/book`
 * and the APIs it calls are deliberately not listed. Exported for its test.
 */
export const tenantJourneyHeaders = [
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Cache-Control", value: "private, no-store" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

export const MARKETING_ONLY_PRIVATE_PREFIXES = [
  "/login",
  "/admin",
  "/portal",
  "/engineer",
  "/schedule",
  "/arrange-with-tenant",
  "/account",
  "/pay",
  "/api/admin",
  "/api/portal",
  "/api/engineer",
  "/api/documents",
  "/api/auth",
  "/api/cron",
  "/api/webhooks",
] as const;

export function marketingOnlyRewrites(env: NodeJS.ProcessEnv = process.env) {
  if (env.BSCJ_MARKETING_ONLY !== "1") return [];
  return MARKETING_ONLY_PRIVATE_PREFIXES.flatMap((prefix) => [
    { source: prefix, destination: "/not-available" },
    { source: `${prefix}/:path*`, destination: "/not-available" },
  ]);
}

/**
 * The pilot's own address, asked to stay out of search results.
 *
 * The pilot serves the same public pages as the real site at an address nobody
 * should find first. The rule is tied to that exact host, so it needs no
 * environment variable and cannot apply to `www.bscj-solutions.com`, whichever
 * project or branch is serving it. `robots.txt` still allows crawling on
 * purpose: a page that may not be fetched is a page whose `noindex` is never
 * read. This is a request to search engines, **not access control**.
 */
export const PILOT_HOST = "bscj-v2-pilot.vercel.app";

export const pilotNoIndex = {
  source: "/:path*",
  has: [{ type: "host" as const, value: PILOT_HOST.replaceAll(".", "\\.") }],
  headers: [{ key: "X-Robots-Tag", value: "noindex" }],
};

const nextConfig: NextConfig = {
  async rewrites() {
    return { beforeFiles: marketingOnlyRewrites(), afterFiles: [], fallback: [] };
  },

  // The framework version is not something a customer needs and not something
  // an attacker should be handed.
  poweredByHeader: false,

  // Next stops a form's upload at 1 MB unless told otherwise, and a certificate
  // PDF can be larger. Above MAX_DOCUMENT_BYTES, below the host's own 4.5 MB.
  experimental: { serverActions: { bodySizeLimit: "4300kb" } },

  // The throwaway demonstration session hides the development badge so a
  // presentation is not distracted by it. Unset everywhere else.
  ...(process.env.BSCJ_DISPOSABLE_DB === "1" ? { devIndicators: false as const } : {}),

  /*
    The certificate generator is read from disk at request time by
    `/engineer/certificate`, so its three files have to travel with the
    deployment. Nothing imports them, so the bundler cannot infer that on
    its own, and the failure mode without this is a 500 in production and a
    working generator everywhere else.
  */
  outputFileTracingIncludes: {
    "/engineer/certificate/[[...file]]": [
      "./vendor/cp12-generator/index.html",
      "./vendor/cp12-generator/lib/*.js",
    ],
  },

  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      pilotNoIndex,
      /*
        A tenant's link has its key in the address. Nothing on that journey is
        sent onwards as a referrer, kept by a cache, or offered to a search engine.
      */
      { source: "/schedule/:path*", headers: tenantJourneyHeaders },
      { source: "/arrange-with-tenant", headers: tenantJourneyHeaders },
      /*
        The one place that may be framed, and only by this origin: the phone
        certificate editor draws the certificate (preview and PDF) with the
        generator running in a same-origin frame. Later rules win for the same
        key, so this narrows `DENY` for this route alone.
      */
      {
        source: "/engineer/certificate/:path*",
        headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }],
      },
    ];
  },
};

export default nextConfig;
