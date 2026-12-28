import Link from "next/link";
import type { ReactNode } from "react";

import { Icon, type IconName } from "@/components/ui/Icon";
import { Wordmark } from "@/components/ui/Wordmark";

/**
 * The staff navigation: a sidebar from laptop width, a menu below it. The office
 * and the engineers use the same one with their own entries.
 *
 * A server component that renders what the page's guard has already resolved. The
 * small-screen menu is a native `<details>`, which works from the keyboard and
 * without JavaScript, and closes by itself because each page renders its own.
 */
export type NavItem<Key extends string = string> = { href: string; label: string; key: Key; icon: IconName };
export type NavGroup<Key extends string = string> = { name: string; items: readonly NavItem<Key>[] };

function Links({ groups, current }: { groups: readonly NavGroup[]; current: string | null }) {
  return groups.map((group) => (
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

export function OpsNav({
  label,
  home,
  homeLabel,
  groups,
  current,
  userName,
  role,
  signOut,
  tabs,
  still = false,
}: {
  /** What the navigation is called to a screen reader. */
  label: string;
  home: string;
  homeLabel: string;
  groups: readonly NavGroup[];
  current: string | null;
  userName: string;
  role?: string;
  signOut: ReactNode;
  /** On a phone, the few used all day, kept at the bottom under a thumb. */
  tabs?: readonly NavItem[];
  /** On a phone, let the bar scroll away: the page has its own. */
  still?: boolean;
}) {
  const who = (
    <p className="ops-muted text-sm [overflow-wrap:anywhere]">
      {userName}
      {role && <span className="block text-xs font-semibold">{role}</span>}
    </p>
  );
  return (
    <>
      <a href="#ops-content" className="ops-skip">
        Skip to content
      </a>
      <header className="ops-nav" data-still={still || undefined}>
        {/* Laptop and wider. */}
        <div className="hidden min-h-full flex-col p-3 lg:flex">
          <Link href={home} aria-label={homeLabel} className="mb-1 rounded-lg px-2 py-3">
            <Wordmark />
          </Link>
          <nav aria-label={label}>
            <Links groups={groups} current={current} />
          </nav>
          <div className="mt-auto px-2 pb-2 pt-6">
            <div className="mb-2">{who}</div>
            {signOut}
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
            <nav aria-label={label}>
              <Links groups={groups} current={current} />
            </nav>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 px-3">
              {who}
              {signOut}
            </div>
          </div>
        </details>
      </header>
      {tabs && (
        <nav aria-label={`${label}, main sections`} className="ops-tabs lg:hidden">
          {tabs.map((item) => (
            <Link key={item.key} href={item.href} aria-current={current === item.key ? "page" : undefined} className="ops-tab">
              <Icon name={item.icon} className="h-6 w-6" />
              {item.label}
            </Link>
          ))}
        </nav>
      )}
      <div id="ops-content" tabIndex={-1} className="focus:outline-none" />
    </>
  );
}
