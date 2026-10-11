import type { Metadata } from "next";

import { business } from "@/lib/business";

/**
 * The payment shell: no navigation, no marketing, nothing to click except the
 * payment. `noindex`, and `no-referrer` so the token in the address is never
 * sent to the payment provider or anyone else as a referrer.
 */
export const metadata: Metadata = {
  title: { default: "Pay invoice", template: "%s | BSCJ" },
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

export default function PayLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-navy-50">
      <header className="bg-navy-900">
        <div className="mx-auto max-w-lg px-4 py-3">
          <span className="block text-base font-extrabold leading-tight text-white">
            BSCJ <span className="text-flame-400">Gas &amp; Heating</span>
          </span>
        </div>
      </header>
      {children}
      <footer className="mx-auto max-w-lg px-4 pb-10 text-xs text-navy-600">
        Questions about this invoice: {business.phone} · {business.emailGeneral}
      </footer>
    </div>
  );
}
