import type { MetadataRoute } from "next";
import { business } from "@/lib/business";
import { b2bSitePublished } from "@/lib/config/publication";

const routes = [
  { path: "/", priority: 1, changeFrequency: "weekly" as const },
  {
    path: "/gas-safety-certificate-wolverhampton",
    priority: 0.9,
    changeFrequency: "weekly" as const,
  },
  { path: "/book", priority: 0.9, changeFrequency: "weekly" as const },
  { path: "/about", priority: 0.6, changeFrequency: "monthly" as const },
  { path: "/contact", priority: 0.6, changeFrequency: "monthly" as const },
  { path: "/privacy", priority: 0.2, changeFrequency: "yearly" as const },
  { path: "/terms", priority: 0.2, changeFrequency: "yearly" as const },
];

/** Listed only when the B2B site is published; otherwise they answer 404. */
const b2bRoutes = [
  "/letting-agents",
  "/portfolio-management",
  "/how-it-works",
  "/gas-safety-and-boiler-servicing",
  "/landlords-and-homeowners",
  "/request-a-demo",
  "/commercial-enquiries",
].map((path) => ({ path, priority: 0.8, changeFrequency: "monthly" as const }));

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();
  const all = b2bSitePublished() ? [...routes, ...b2bRoutes] : routes;
  return all.map((route) => ({
    url: `${business.url}${route.path}`,
    lastModified,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));
}
