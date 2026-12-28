import type { Metadata } from "next";

import { isPracticeCopy } from "@/lib/ops/practice";
import "../admin/ops.css";

/**
 * The engineer's shell, in the same look as the office.
 *
 * Its own layout, for the same reason `/admin` and `/portal` have one: nothing
 * from the marketing site belongs around a tool somebody is holding in a van,
 * and none of it should ship to a public page either.
 *
 * `noindex` on the whole surface. These pages carry an address, an access
 * note and a tenant's phone number.
 */
export const metadata: Metadata = {
  title: { default: "BSCJ Engineer", template: "%s | BSCJ Engineer" },
  robots: { index: false, follow: false, nocache: true },
};

export default function EngineerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="ops-shell min-h-screen">
      {isPracticeCopy() && (
        <p className="ops-practice px-4 py-2 text-center text-sm font-semibold" data-testid="practice-copy">
          Practice copy. Every customer and job here is made up. Nothing is sent and nothing is real.
        </p>
      )}
      {children}
    </div>
  );
}
