import type { Metadata } from "next";

import { Wordmark } from "@/components/ui/Wordmark";
import { business } from "@/lib/business";

/** The landlord's request page. Its own plain shell: it belongs to neither the public site nor the tenant's journey. */
const description = "Ask BSCJ Gas & Heating to arrange a time with your tenant.";
export const metadata: Metadata = {
  title: { absolute: "Arrange a time with my tenant | BSCJ" },
  description,
  openGraph: { title: "Arrange a time with my tenant", description, siteName: business.name, locale: "en_GB", type: "website", images: [] },
  twitter: { card: "summary", title: "Arrange a time with my tenant", description, images: [] },
  alternates: { canonical: null },
  // Not `no-referrer`: a browser then posts forms with a blank origin, and they are refused. See pay/layout.tsx.
  referrer: "same-origin",
  robots: { index: false, follow: false, nocache: true },
};

export default function RequestLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="app-shell min-h-screen bg-paper">
      <header className="bg-navy-900"><div className="mx-auto max-w-2xl px-4 py-3"><Wordmark /></div></header>
      {children}
      <footer className="mx-auto max-w-2xl px-4 py-8 text-center text-xs text-navy-600">
        Need help? Call or WhatsApp <a href={`tel:${business.phone}`} className="font-bold underline">{business.phoneDisplay}</a>.
      </footer>
    </div>
  );
}
