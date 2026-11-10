import type { Metadata } from "next";

/**
 * The agency portal shell.
 *
 * Its own route group and its own layout, for the same reason `/admin` has
 * one: nothing from the marketing site — the sticky call bar, the customer
 * header, the business JSON-LD — belongs around an agency's account, and none
 * of the portal's chrome should ever ship to a public page.
 *
 * `noindex` on the whole surface. An agency's portfolio is not a search result.
 */
export const metadata: Metadata = {
  title: { default: "BSCJ Portal", template: "%s | BSCJ Portal" },
  robots: { index: false, follow: false, nocache: true },
};

export default function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  /*
    `portal-shell` scopes the portal's visual layer (see globals.css). The left
    padding makes room for the sidebar only when a page renders one (not the
    sign-in page), and the bottom padding clears the phone tab bar.
  */
  return (
    <div className="portal-shell min-h-screen bg-paper pb-0 md:pb-20 lg:pb-0 lg:has-[[data-portal-sidebar]]:pl-64">
      {children}
    </div>
  );
}
