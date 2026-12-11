/**
 * Telling an updated export from a correction made since it was taken.
 *
 * An upload is compared three ways: what the file says now, what the record says now, and what the file said the last
 * time it was applied (`LastValues`, kept per agency and import source). Only the third makes it possible to see that
 * the record differs from the file because somebody here corrected it, not because the export changed. Pure; no
 * database, so every rule is testable on its own.
 */

import type { ImportRecord } from "./rows";

/** What an export last said about one property, per group of fields that are applied together. */
export type LastValues = {
  landlord?: { name?: string; company?: string; phone?: string };
  tenant?: { name?: string; email?: string; phone?: string };
  certificate?: { dueDate?: string };
};

export type GroupKey = keyof LastValues;

/** What applying one difference does. Stable names, carried inside the signed plan. */
export type ConflictKey =
  | "landlord_details"
  | "landlord_other"
  | "street"
  | "tenant_new"
  | "tenant_replace"
  | "tenant_contact"
  | "certificate";

/**
 * How one differing value relates to what was last imported.
 *
 * - `safe`: the record still holds what the last import put there (or nothing), so the file is the only thing that moved.
 * - `stale`: the file says what it said last time; the record was changed since. An old export must not undo that.
 * - `review`: both moved, or there is nothing to compare against. A person decides.
 */
export type ChangeStatus = "safe" | "review" | "stale";

export const text = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
export const digits = (value: string | null | undefined) =>
  (value ?? "").replace(/[^\d+]/g, "").replace(/^\+44/, "").replace(/^0/, "");

export type Comparator = (left: string | null | undefined, right: string | null | undefined) => boolean;
export const sameText: Comparator = (a, b) => text(a) === text(b);
export const samePhoneNumber: Comparator = (a, b) => digits(a) === digits(b);

/**
 * One field: "same", or how a difference should be treated.
 *
 * A blank cell in the file says nothing and is never a difference: it must not erase a value. A blank held value is
 * filled without question. Otherwise the last imported value decides.
 */
export function classifyField(
  held: string | null | undefined,
  incoming: string | null | undefined,
  last: string | undefined,
  same: Comparator = sameText,
): "same" | ChangeStatus {
  if (!(incoming ?? "").trim()) return "same";
  if (same(held, incoming)) return "same";
  if (!(held ?? "").trim()) return "safe";
  if (last !== undefined) {
    if (same(incoming, last)) return "stale";
    if (same(held, last)) return "safe";
  }
  return "review";
}

/** The worst of several field statuses: any review makes the whole group review; all stale is stale. */
export function worst(statuses: readonly ChangeStatus[]): ChangeStatus {
  if (statuses.includes("review")) return "review";
  if (statuses.length > 0 && statuses.every((status) => status === "stale")) return "stale";
  return "safe";
}

/** The non-blank values a record carries, by group — what will be remembered once they are applied or already match. */
export function groupsOfRecord(record: ImportRecord): LastValues {
  const pick = <T extends Record<string, string | null | undefined>>(values: T) => {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(values)) if ((value ?? "").trim()) out[key] = (value as string).trim();
    return out;
  };
  const landlord = pick({ name: record.landlord.name, company: record.landlord.company, phone: record.landlord.phone });
  const tenant = record.tenancy ? pick({ name: record.tenancy.name, email: record.tenancy.email, phone: record.tenancy.phone }) : {};
  const certificate = record.compliance?.dueDate ? { dueDate: record.compliance.dueDate } : {};
  return {
    ...(Object.keys(landlord).length ? { landlord } : {}),
    ...(Object.keys(tenant).length ? { tenant } : {}),
    ...(Object.keys(certificate).length ? { certificate } : {}),
  };
}

/** Merges what was just applied or confirmed over what was remembered, group by group, field by field. */
export function mergeLast(previous: LastValues, groups: LastValues, only: readonly GroupKey[]): LastValues {
  const next: LastValues = { ...previous };
  for (const key of only) {
    const incoming = groups[key];
    if (!incoming) continue;
    (next as Record<string, unknown>)[key] = { ...(previous[key] ?? {}), ...incoming };
  }
  return next;
}

/** Defensive read of a stored value. Anything unexpected is "nothing remembered", which only makes review stricter. */
export function parseLast(value: unknown): LastValues {
  if (typeof value !== "object" || value === null) return {};
  const raw = value as Record<string, unknown>;
  const strings = (group: unknown, keys: readonly string[]) => {
    if (typeof group !== "object" || group === null) return undefined;
    const out: Record<string, string> = {};
    for (const key of keys) {
      const v = (group as Record<string, unknown>)[key];
      if (typeof v === "string") out[key] = v;
    }
    return out;
  };
  const landlord = strings(raw.landlord, ["name", "company", "phone"]);
  const tenant = strings(raw.tenant, ["name", "email", "phone"]);
  const certificate = strings(raw.certificate, ["dueDate"]);
  return {
    ...(landlord ? { landlord } : {}),
    ...(tenant ? { tenant } : {}),
    ...(certificate ? { certificate } : {}),
  };
}

/** A label for a source: lower-case, hyphenated, bounded. The default is a source of its own. */
export function sourceSlug(label: unknown): string {
  const slug =
    typeof label === "string"
      ? label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40)
      : "";
  return slug || "default";
}
