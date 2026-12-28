import { OpsNav, type NavGroup } from "@/components/ops/OpsNav";
import { SignOutButton } from "./SignOutButton";

/**
 * The office navigation. It renders what `requireAdmin()` has already resolved
 * rather than fetching anything of its own, so no page pays for it twice.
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
  | "certificates"
  | "day";

const GROUPS: readonly NavGroup<AdminSection>[] = [
  {
    name: "Work",
    items: [
      { href: "/admin", label: "Overview", key: "dashboard", icon: "dashboard" },
      { href: "/admin/jobs", label: "Jobs", key: "jobs", icon: "clipboard" },
      { href: "/admin/arrange", label: "To arrange", key: "arrange", icon: "phone" },
      { href: "/engineer/certificates", label: "Certificates", key: "certificates", icon: "shield" },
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
      { href: "/engineer", label: "Engineer screens", key: "day", icon: "home" },
      { href: "/admin/reconcile", label: "Reconciliation", key: "reconcile", icon: "alert" },
      { href: "/admin/settings", label: "Business details", key: "settings", icon: "shield" },
      { href: "/admin/security", label: "Sign-in security", key: "security", icon: "key" },
    ],
  },
];

export function AdminNav({
  userName,
  current,
}: {
  userName: string;
  current: AdminSection;
}) {
  return (
    <OpsNav
      label="Office"
      home="/admin"
      homeLabel="BSCJ Gas & Heating — office overview"
      groups={GROUPS}
      current={current}
      userName={userName}
      signOut={<SignOutButton variant="onDark" />}
    />
  );
}
