import Link from "next/link";

import { SignOutButton } from "./SignOutButton";

/**
 * The portal header.
 *
 * A server component: it renders what `requireAgent()` already resolved rather
 * than fetching anything of its own, so no page pays for it twice.
 */
export function PortalNav({
  organisationName,
  userName,
  current,
}: {
  organisationName: string;
  userName: string;
  current: "dashboard" | "portfolio" | "renewals" | "jobs" | "invoices" | "landlords";
}) {
  const links = [
    { href: "/portal", label: "Dashboard", key: "dashboard" },
    { href: "/portal/portfolio", label: "Portfolio", key: "portfolio" },
    { href: "/portal/compliance", label: "Renewals", key: "renewals" },
    { href: "/portal/jobs", label: "Jobs", key: "jobs" },
    { href: "/portal/invoices", label: "Invoices", key: "invoices" },
    { href: "/portal/landlords", label: "Landlords", key: "landlords" },
  ] as const;

  return (
    <header className="border-b border-navy-200 bg-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 pt-4 sm:px-6">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wider text-flame-700">BSCJ Gas &amp; Heating</p>
          <p className="truncate text-lg font-extrabold tracking-tight text-navy-900">{organisationName}</p>
        </div>
        <div className="flex shrink-0 items-center gap-4">
          <span className="hidden text-sm text-navy-700 sm:inline">{userName}</span>
          <SignOutButton />
        </div>
      </div>
      <nav aria-label="Portal" className="mx-auto mt-2 max-w-6xl px-2 sm:px-5">
        <ul className="flex gap-1 overflow-x-auto">
          {links.map((link) => (
            <li key={link.key} className="shrink-0">
              <Link
                href={link.href}
                aria-current={current === link.key ? "page" : undefined}
                className={
                  current === link.key
                    ? "inline-flex min-h-12 items-center border-b-4 border-flame-500 px-3 text-sm font-extrabold text-navy-900 sm:px-4"
                    : "inline-flex min-h-12 items-center border-b-4 border-transparent px-3 text-sm font-bold text-navy-700 hover:text-navy-900 sm:px-4"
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
