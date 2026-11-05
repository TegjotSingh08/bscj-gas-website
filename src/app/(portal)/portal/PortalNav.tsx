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
      <nav aria-label="Portal" className="mx-auto mt-3 max-w-6xl px-3 pb-3 sm:mt-2 sm:px-5 sm:pb-0">
        {/*
          Phones: every destination is visible at once in a grid, so nothing hides
          behind a sideways scroll. From the sm breakpoint up it becomes the usual
          row of tabs with an underline on the current page.
        */}
        <ul className="grid grid-cols-3 gap-2 sm:flex sm:gap-1">
          {links.map((link) => {
            const isCurrent = current === link.key;
            return (
              <li key={link.key} className="sm:shrink-0">
                <Link
                  href={link.href}
                  aria-current={isCurrent ? "page" : undefined}
                  className={
                    isCurrent
                      ? "flex min-h-12 items-center justify-center rounded-xl bg-navy-900 px-3 text-sm font-extrabold text-white sm:rounded-none sm:border-b-4 sm:border-flame-500 sm:bg-transparent sm:px-4 sm:text-navy-900"
                      : "flex min-h-12 items-center justify-center rounded-xl border border-navy-200 px-3 text-sm font-bold text-navy-900 hover:border-navy-600 sm:rounded-none sm:border-0 sm:border-b-4 sm:border-transparent sm:px-4 sm:text-navy-700 sm:hover:text-navy-900"
                  }
                >
                  {link.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </header>
  );
}
