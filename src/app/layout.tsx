import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { business, cp12 } from "@/lib/business";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(business.url),
  title: {
    default: `Gas Safety Certificate Wolverhampton ${cp12.priceDisplay} | ${business.name}`,
    template: `%s | ${business.name}`,
  },
  description: `Fixed-price ${cp12.priceDisplay} gas safety certificates (CP12) in Wolverhampton from a Gas Safe registered engineer. Book online, pay after completion, digital certificate emailed the same day.`,
  applicationName: business.name,
  authors: [{ name: business.legalName }],
  openGraph: {
    type: "website",
    locale: "en_GB",
    siteName: business.name,
    url: business.url,
    title: `Gas Safety Certificate Wolverhampton ${cp12.priceDisplay} | ${business.name}`,
    description: `Fixed-price ${cp12.priceDisplay} CP12 gas safety certificates in Wolverhampton by a Gas Safe registered engineer. Book online in under a minute.`,
  },
  robots: { index: true, follow: true },
  alternates: { canonical: "/" },
};

/**
 * The document, and nothing else.
 *
 * The customer-facing header, footer, sticky call bar and business JSON-LD
 * used to live here, which meant every route got them — including the staff
 * area, where a "Book your CP12" bar sat over the sign-in form and the public
 * bundle was shipped to an internal tool. They now belong to the `(site)`
 * group, which covers exactly the pages a customer can reach.
 *
 * Route groups change no URLs. `/`, `/book` and the rest resolve exactly as
 * they did; only what wraps them has moved.
 */
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-GB" className={`${inter.variable} h-full`}>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
