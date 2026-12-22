import { ImageResponse } from "next/og";
import { notFound } from "next/navigation";

import { business } from "@/lib/business";
import { b2bSitePublished } from "@/lib/config/publication";

/**
 * The share card for the agency-facing pages. Rendered once at build time, and
 * a 404 when those pages are not published.
 */
export const dynamic = "force-static";

export function GET() {
  if (!b2bSitePublished()) notFound();
  return new ImageResponse(
    (
      <div
        style={{
          height: "100%",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          backgroundColor: "#0b1b30",
          padding: 80,
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", fontSize: 30, color: "#ffab2e", fontWeight: 700 }}>
          FOR AGENCIES, PROPERTY MANAGERS AND LANDLORDS
        </div>
        <div style={{ display: "flex", fontSize: 76, fontWeight: 800, color: "white", lineHeight: 1.1, marginTop: 28 }}>
          Your entire property portfolio.
        </div>
        <div style={{ display: "flex", fontSize: 76, fontWeight: 800, color: "#ffab2e", lineHeight: 1.1, marginTop: 8 }}>
          One gas safety solution.
        </div>
        <div style={{ display: "flex", fontSize: 32, color: "#c2d5ec", marginTop: 36 }}>
          {business.name} · Work by Gas Safe registered engineers
        </div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
