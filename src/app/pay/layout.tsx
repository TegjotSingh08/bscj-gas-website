import type { Metadata } from "next";

import { business } from "@/lib/business";

/**
 * The payment shell: no navigation, no marketing, nothing to click except the
 * payment. `noindex`, and a `same-origin` referrer policy so the token in the
 * address is never sent to the payment provider or anyone else as a referrer.
 *
 * **Not `no-referrer`.** Under `no-referrer` a browser sends `Origin: null` on a
 * native form POST (a tap before the page's JavaScript is ready, or JavaScript
 * off), and Next's server-action origin check rejects it: a blank 500 page on the
 * payment button. `same-origin` keeps the privacy property — nothing is sent to
 * any other site, Stripe included — and lets that POST carry its real origin.
 * Reproduced and fixed on a production build, 22 October 2026.
 */
export const metadata: Metadata = {
  title: { default: "Pay invoice", template: "%s | BSCJ" },
  robots: { index: false, follow: false, nocache: true },
  referrer: "same-origin",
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
