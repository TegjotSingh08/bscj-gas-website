import { OpsNav, type NavGroup } from "@/components/ops/OpsNav";
import { SignOutButton } from "../admin/SignOutButton";

/**
 * The engineer's menu: a sidebar on a laptop; on a phone the four things used all
 * day along the bottom, and everything behind Menu.
 *
 * `Renewals` is listed for a lead engineer and the office only, and its page
 * checks again. Hiding a link is not what protects it.
 */
export type EngineerSection = "today" | "calendar" | "jobs" | "certificates" | "renewals" | "details" | "office";

const TABS = [
  { href: "/engineer", label: "Today", key: "today", icon: "home" },
  { href: "/engineer/calendar", label: "Calendar", key: "calendar", icon: "calendar" },
  { href: "/engineer/jobs", label: "Jobs", key: "jobs", icon: "clipboard" },
  { href: "/engineer/certificates", label: "Certificates", key: "certificates", icon: "shield" },
] as const;

export function EngineerNav({
  user,
  lead,
  current,
  form = false,
}: {
  user: { name: string; role: string };
  lead: boolean;
  current: EngineerSection | null;
  /** The certificate form has its own bars, so on a phone the menu gets out of the way. */
  form?: boolean;
}) {
  const office = user.role === "admin";
  const groups: NavGroup<EngineerSection>[] = [
    { name: "Work", items: [...TABS, ...(lead ? [{ href: "/engineer/renewals", label: "Renewals due", key: "renewals", icon: "refresh" } as const] : [])] },
    {
      name: office ? "Office" : "You",
      items: office ? [{ href: "/admin", label: "Back to the office", key: "office", icon: "building" }] : [{ href: "/engineer/details", label: "My details", key: "details", icon: "users" }],
    },
  ];
  return (
    <OpsNav
      label="Engineer"
      home="/engineer"
      homeLabel="BSCJ Gas & Heating — today"
      groups={groups}
      current={current}
      userName={user.name}
      role={office ? "Office" : lead ? "Lead engineer" : "Engineer"}
      signOut={<SignOutButton variant="onDark" />}
      tabs={form ? undefined : TABS}
      still={form}
    />
  );
}
