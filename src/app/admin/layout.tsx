import type { Metadata } from "next";

import { isPracticeCopy } from "@/lib/ops/practice";
import "./ops.css";

/**
 * The admin shell.
 *
 * Its own layout, so nothing from the marketing site — the sticky call bar,
 * the booking CTA, the customer-facing header — appears around an internal
 * tool, and so none of the admin chrome is ever shipped to a public page. The
 * dark staff theme is imported here for the same reason and scoped to
 * `.ops-shell`. The engineers' layout uses it too; the portal keeps its own.
 */
export const metadata: Metadata = {
  title: { default: "BSCJ Admin", template: "%s | BSCJ Admin" },
  // Internal, and must never be indexed or followed.
  robots: { index: false, follow: false, nocache: true },
};

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="ops-shell min-h-screen">
      {isPracticeCopy() && (
        <p className="ops-practice px-4 py-2 text-center text-sm font-semibold" data-testid="practice-copy">
          Practice copy. Every customer, job and payment here is made up. Nothing is sent and nothing is real.
        </p>
      )}
      {children}
    </div>
  );
}
