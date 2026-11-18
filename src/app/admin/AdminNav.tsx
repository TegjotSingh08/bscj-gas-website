import Link from "next/link";

import { Wordmark } from "@/components/ui/Wordmark";
import { SignOutButton } from "./SignOutButton";

/**
 * The admin header.
 *
 * A server component: it renders what `requireAdmin()` has already resolved
 * rather than fetching anything of its own, so no page pays for it twice.
 *
 * It exists because the admin area had grown five pages that each invented
 * their own heading and their own way back — which is fine for one screen and
 * unusable for a tool somebody works in all day.
 */
export type AdminSection =
  | "dashboard"
  | "due"
  | "jobs"
  | "invoices"
  | "billing"
  | "organisations"
  | "staff"
  | "reconcile"
  | "settings"
  | "day";

export function AdminNav({
  userName,
  current,
}: {
  userName: string;
  current: AdminSection;
}) {
  const links = [
    { href: "/admin", label: "Dashboard", key: "dashboard" },
    { href: "/admin/due", label: "Renewals due", key: "due" },
    { href: "/admin/jobs", label: "Jobs", key: "jobs" },
    { href: "/admin/invoices", label: "Invoices", key: "invoices" },
    { href: "/admin/billing", label: "Billing", key: "billing" },
    { href: "/admin/organisations", label: "Agencies", key: "organisations" },
    { href: "/admin/reconcile", label: "Reconciliation", key: "reconcile" },
    { href: "/admin/staff", label: "Engineers", key: "staff" },
    { href: "/engineer", label: "Engineer’s day", key: "day" },
    { href: "/admin/settings", label: "Business details", key: "settings" },
  ] as const;

  return (
    <header className="bg-navy-900 text-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 pt-4">
        <div className="flex items-center gap-4">
          <Link href="/admin" aria-label="BSCJ Gas & Heating — office dashboard" className="rounded-lg">
            <Wordmark />
          </Link>
          <span className="hidden rounded-full bg-white/10 px-3 py-1 text-xs font-bold uppercase tracking-wider text-navy-200 sm:inline">
            Office
          </span>
        </div>
        <div className="flex items-center gap-4">
          <span className="hidden text-sm text-navy-200 sm:inline">{userName}</span>
          <SignOutButton variant="onDark" />
        </div>
      </div>
      <nav aria-label="Office" className="mx-auto mt-3 max-w-6xl px-2 sm:px-4">
        {/* Wraps on a narrow screen rather than hiding destinations behind a sideways scroll. */}
        <ul className="flex flex-wrap gap-x-1 md:flex-nowrap md:overflow-x-auto">
          {links.map((link) => (
            <li key={link.key} className="shrink-0">
              <Link
                href={link.href}
                aria-current={current === link.key ? "page" : undefined}
                className={
                  current === link.key
                    ? "inline-flex min-h-11 items-center whitespace-nowrap border-b-4 border-flame-500 px-3 text-sm font-extrabold text-white sm:px-4"
                    : "inline-flex min-h-11 items-center whitespace-nowrap border-b-4 border-transparent px-3 text-sm font-bold text-navy-200 hover:text-white sm:px-4"
                }
              >
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}
