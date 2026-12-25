import Link from "next/link";

import { Icon, type IconName } from "@/components/ui/Icon";
import { Wordmark } from "@/components/ui/Wordmark";
import { business } from "@/lib/business";
import { PortalMenu } from "./PortalMenu";
import { SignOutButton } from "./SignOutButton";

type Key = "dashboard" | "portfolio" | "renewals" | "jobs" | "invoices" | "landlords";

const LINKS: { href: string; label: string; key: Key; icon: IconName }[] = [
  { href: "/portal", label: "Dashboard", key: "dashboard", icon: "dashboard" },
  { href: "/portal/portfolio", label: "Portfolio", key: "portfolio", icon: "building" },
  { href: "/portal/compliance", label: "Renewals", key: "renewals", icon: "refresh" },
  { href: "/portal/jobs", label: "Jobs", key: "jobs", icon: "clipboard" },
  { href: "/portal/invoices", label: "Invoices", key: "invoices", icon: "receipt" },
  { href: "/portal/landlords", label: "Landlords", key: "landlords", icon: "users" },
];

/** Bottom bar on phones: the four most used. The rest live behind "More". */
const PRIMARY: Key[] = ["dashboard", "portfolio", "renewals", "jobs"];

/**
 * The portal's navigation.
 *
 * Laptop and up: a branded sidebar. Phones and tablets: a slim top bar with the
 * mark and a bottom tab bar, with the remaining destinations, contact and
 * sign-out in a "More" sheet — so nothing is crammed and every destination is
 * one or two taps away. A server component: it renders what `requireAgent()`
 * already resolved. The demonstration chip shows only on the throwaway demo
 * database (`BSCJ_DISPOSABLE_DB=1`), never in a real deployment.
 */
export function PortalNav({
  organisationName,
  userName,
  current,
}: {
  organisationName: string;
  userName: string;
  current: Key;
}) {
  const demo = process.env.BSCJ_DISPOSABLE_DB === "1";
  const more = LINKS.filter((l) => !PRIMARY.includes(l.key));

  return (
    <>
      {/* Bypass block: the sidebar has eight stops before the page's own content. */}
      <a
        href="#portal-main"
        className="sr-only z-50 rounded-xl bg-flame-500 px-5 py-3 text-sm font-extrabold text-navy-900 focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to content
      </a>

      {/* ---------- Laptop: sidebar ---------- */}
      <aside data-portal-sidebar className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-navy-900 text-white lg:flex">
        <div className="px-6 pb-6 pt-7">
          <Link href="/portal" aria-label="BSCJ Gas & Heating — dashboard" className="inline-flex rounded-lg">
            <Wordmark />
          </Link>
        </div>
        <nav aria-label="Portal" className="flex-1 overflow-y-auto px-3">
          <ul className="space-y-1">
            {LINKS.map((link) => {
              const isCurrent = current === link.key;
              return (
                <li key={link.key}>
                  <Link
                    href={link.href}
                    aria-current={isCurrent ? "page" : undefined}
                    className={`group relative flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-bold transition-colors ${
                      isCurrent ? "bg-white/10 text-white" : "text-navy-200 hover:bg-white/5 hover:text-white"
                    }`}
                  >
                    {isCurrent && <span aria-hidden className="absolute inset-y-2 left-0 w-1 rounded-full bg-flame-500" />}
                    <Icon name={link.icon} className={`h-5 w-5 ${isCurrent ? "text-flame-400" : "text-navy-200 group-hover:text-white"}`} />
                    {link.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="space-y-3 border-t border-white/10 p-4">
          {demo && (
            <p className="rounded-lg bg-flame-500/15 px-3 py-2 text-xs font-bold leading-snug text-flame-400">
              Demonstration — fictional data
            </p>
          )}
          <div className="px-1">
            <p className="truncate text-sm font-extrabold text-white">{organisationName}</p>
            <p className="truncate text-xs text-navy-200">{userName}</p>
          </div>
          <SignOutButton variant="onDark" />
        </div>
      </aside>

      {/* ---------- Phone and tablet: top bar ---------- */}
      <header className="sticky top-0 z-30 bg-navy-900 text-white lg:hidden">
        <div className="mx-auto flex min-h-16 max-w-3xl flex-wrap items-center justify-between gap-x-3 px-4">
          <Link href="/portal" aria-label="BSCJ Gas & Heating — dashboard" className="max-w-full rounded-lg">
            <Wordmark />
          </Link>
          <div className="min-w-0 text-right">
            <p className="truncate text-sm font-extrabold">{organisationName}</p>
            {demo && <p className="text-[0.7rem] font-bold uppercase tracking-wider text-flame-400">Demonstration</p>}
          </div>
        </div>
      </header>

      {/* ---------- Phone and tablet: bottom bar ---------- */}
      <nav
        aria-label="Portal"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-navy-900 pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <ul className="mx-auto flex max-w-xl flex-wrap">
          {LINKS.filter((l) => PRIMARY.includes(l.key)).map((link) => {
            const isCurrent = current === link.key;
            return (
              <li key={link.key} className="flex min-w-fit flex-1">
                <Link
                  href={link.href}
                  aria-current={isCurrent ? "page" : undefined}
                  className={`relative flex min-h-14 flex-1 flex-col items-center justify-center gap-1 text-xs font-bold transition-colors active:bg-white/10 ${isCurrent ? "text-white" : "text-navy-200"}`}
                >
                  {isCurrent && <span aria-hidden className="absolute inset-x-5 top-0 h-1 rounded-b-full bg-flame-500" />}
                  <Icon name={link.icon} className={`h-6 w-6 ${isCurrent ? "text-flame-400" : ""}`} />
                  {link.label}
                </Link>
              </li>
            );
          })}
          <li className="flex min-w-fit flex-1">
            <PortalMenu
              items={more.map((l) => ({ href: l.href, label: l.label, icon: l.icon, current: current === l.key }))}
              active={more.some((l) => l.key === current)}
              userName={userName}
              phone={business.phone}
              phoneDisplay={business.phoneDisplay}
              whatsappHref={business.whatsappHref}
            />
          </li>
        </ul>
      </nav>
    </>
  );
}
