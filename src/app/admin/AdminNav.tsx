import Link from "next/link";

import { Icon, type IconName } from "@/components/ui/Icon";
import { Wordmark } from "@/components/ui/Wordmark";
import { SignOutButton } from "./SignOutButton";

/**
 * The office navigation: a sidebar from laptop width, a menu below it.
 *
 * A server component: it renders what `requireAdmin()` has already resolved
 * rather than fetching anything of its own, so no page pays for it twice. The
 * small-screen menu is a native `<details>`, which works from the keyboard and
 * without JavaScript, and closes by itself because each page renders its own.
 *
 * Every entry opens a working screen. Nothing is listed ahead of being built.
 */
export type AdminSection =
  | "dashboard"
  | "due"
  | "jobs"
  | "arrange"
  | "website"
  | "invoices"
  | "billing"
  | "organisations"
  | "staff"
  | "reconcile"
  | "settings"
  | "security"
  | "day";

type Item = { href: string; label: string; key: AdminSection; icon: IconName };

const GROUPS: { name: string; items: Item[] }[] = [
  {
    name: "Work",
    items: [
      { href: "/admin", label: "Overview", key: "dashboard", icon: "dashboard" },
      { href: "/admin/jobs", label: "Jobs", key: "jobs", icon: "clipboard" },
      { href: "/admin/arrange", label: "To arrange", key: "arrange", icon: "phone" },
      { href: "/admin/due", label: "Renewals due", key: "due", icon: "refresh" },
      { href: "/admin/website-bookings", label: "Website bookings", key: "website", icon: "calendar" },
    ],
  },
  {
    name: "Money",
    items: [
      { href: "/admin/invoices", label: "Invoices", key: "invoices", icon: "receipt" },
      { href: "/admin/billing", label: "Billing", key: "billing", icon: "check" },
    ],
  },
  {
    name: "People and set-up",
    items: [
      { href: "/admin/organisations", label: "Agencies", key: "organisations", icon: "building" },
      { href: "/admin/staff", label: "Engineers", key: "staff", icon: "users" },
      { href: "/engineer", label: "Engineer’s day", key: "day", icon: "home" },
      { href: "/admin/reconcile", label: "Reconciliation", key: "reconcile", icon: "alert" },
      { href: "/admin/settings", label: "Business details", key: "settings", icon: "shield" },
      { href: "/admin/security", label: "Sign-in security", key: "security", icon: "key" },
    ],
  },
];

function Links({ current }: { current: AdminSection }) {
  return GROUPS.map((group) => (
    <div key={group.name}>
      <p className="ops-nav-group">{group.name}</p>
      <ul>
        {group.items.map((item) => (
          <li key={item.key}>
            <Link href={item.href} aria-current={current === item.key ? "page" : undefined} className="ops-nav-link">
              <Icon name={item.icon} className="h-5 w-5 shrink-0" />
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  ));
}

export function AdminNav({
  userName,
  current,
}: {
  userName: string;
  current: AdminSection;
}) {
  return (
    <>
      <a href="#ops-content" className="ops-skip">
        Skip to content
      </a>
      <header className="ops-nav">
        {/* Laptop and wider. */}
        <div className="hidden min-h-full flex-col p-3 lg:flex">
          <Link href="/admin" aria-label="BSCJ Gas & Heating — office overview" className="mb-1 rounded-lg px-2 py-3">
            <Wordmark />
          </Link>
          <nav aria-label="Office">
            <Links current={current} />
          </nav>
          <div className="mt-auto px-2 pb-2 pt-6">
            <p className="ops-muted mb-2 text-sm [overflow-wrap:anywhere]">{userName}</p>
            <SignOutButton variant="onDark" />
          </div>
        </div>

        {/* Below it. */}
        <details className="ops-menu lg:hidden">
          <summary className="flex min-h-14 flex-wrap items-center justify-between gap-3 px-4 py-2">
            <Wordmark />
            <span className="ops-button">
              <Icon name="menu" className="h-5 w-5" />
              Menu
            </span>
          </summary>
          <div className="max-h-[75vh] overflow-y-auto border-t border-navy-200 px-3 pb-4">
            <nav aria-label="Office">
              <Links current={current} />
            </nav>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 px-3">
              <p className="ops-muted text-sm [overflow-wrap:anywhere]">{userName}</p>
              <SignOutButton variant="onDark" />
            </div>
          </div>
        </details>
      </header>
      <div id="ops-content" tabIndex={-1} className="focus:outline-none" />
    </>
  );
}
