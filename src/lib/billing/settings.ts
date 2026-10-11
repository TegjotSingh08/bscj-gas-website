import type { InvoiceTerms } from "@/lib/settings/business-identity";

/**
 * Billing automation settings. Pure parsing and rules; the store is separate.
 *
 * **Everything is off until a person turns it on, and nothing is invented.**
 * There are two categories because the two kinds of work have different
 * commercial arrangements and BSCJ has not decided what they are:
 *
 * - `direct` — a customer who booked on the website (no agency).
 * - `agency` — a job commissioned through a letting agent's portal.
 *
 * Each category has its own switch, its own optional payment-terms override
 * (falling back to the business-wide terms, and to *nothing* if neither is
 * set), and its own reminder timing. No default is a number: a missing term is
 * a missing term and blocks issuing, which is the existing rule.
 *
 * `enabledSince` is what keeps "turn it on" from billing history: automatic
 * invoicing considers only jobs completed **after** that moment.
 */

export const BILLING_AUTOMATION_KEY = "billing_automation";

export type BillingCategory = "direct" | "agency";

export type CategorySettings = {
  enabled: boolean;
  /** ISO timestamp. Only jobs completed at or after it are considered. */
  enabledSince: string | null;
  /** Per-category override of the business-wide terms. Null falls back. */
  terms: InvoiceTerms;
  /** Days relative to the due date, e.g. [7, 21]. Empty means no reminders. */
  reminderOffsetsDays: number[];
  /** ISO timestamp. Only invoices issued at or after it are reminded. */
  remindersSince: string | null;
};

export type BillingAutomation = {
  direct: CategorySettings;
  agency: CategorySettings;
  /**
   * A direct customer books a property they are standing at and gives no
   * separate billing address. When — and only when — this is on, that
   * customer's booked address is used as their billing address. Off by default:
   * the property address is otherwise never a substitute for a billing address.
   */
  directUsePropertyAddress: boolean;
};

const EMPTY_TERMS: InvoiceTerms = {
  paymentTerms: null,
  paymentDueDays: null,
  paymentInstructions: null,
};

export const EMPTY_CATEGORY: CategorySettings = {
  enabled: false,
  enabledSince: null,
  terms: EMPTY_TERMS,
  reminderOffsetsDays: [],
  remindersSince: null,
};

export const EMPTY_BILLING_AUTOMATION: BillingAutomation = {
  direct: EMPTY_CATEGORY,
  agency: EMPTY_CATEGORY,
  directUsePropertyAddress: false,
};

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function isoOrNull(value: unknown): string | null {
  return typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null;
}

function parseCategory(value: unknown): CategorySettings {
  if (typeof value !== "object" || value === null) return EMPTY_CATEGORY;
  const raw = value as Record<string, unknown>;
  const terms = (raw.terms ?? {}) as Record<string, unknown>;
  const days = terms.paymentDueDays;
  const offsets = Array.isArray(raw.reminderOffsetsDays)
    ? raw.reminderOffsetsDays.filter(
        (n): n is number => typeof n === "number" && Number.isInteger(n) && n >= -30 && n <= 365,
      )
    : [];

  return {
    enabled: raw.enabled === true,
    enabledSince: isoOrNull(raw.enabledSince),
    terms: {
      paymentTerms: text(terms.paymentTerms),
      paymentDueDays:
        typeof days === "number" && Number.isInteger(days) && days >= 0 ? days : null,
      paymentInstructions: text(terms.paymentInstructions),
    },
    reminderOffsetsDays: [...new Set(offsets)].sort((a, b) => a - b).slice(0, 5),
    remindersSince: isoOrNull(raw.remindersSince),
  };
}

export function parseBillingAutomation(value: unknown): BillingAutomation {
  if (typeof value !== "object" || value === null) return EMPTY_BILLING_AUTOMATION;
  const raw = value as Record<string, unknown>;
  return {
    direct: parseCategory(raw.direct),
    agency: parseCategory(raw.agency),
    directUsePropertyAddress: raw.directUsePropertyAddress === true,
  };
}

/** Which category a job or invoice falls in. Decided by the agency link alone. */
export function categoryOf(input: { agentOrganisationId: string | null }): BillingCategory {
  return input.agentOrganisationId ? "agency" : "direct";
}

/**
 * The terms an invoice in this category is issued with: the category's own
 * where set, otherwise the business-wide ones, otherwise null. **Field by
 * field** — an override of the due days alone does not discard the wording.
 */
export function effectiveTerms(
  global: InvoiceTerms,
  category: CategorySettings,
): InvoiceTerms {
  return {
    paymentTerms: category.terms.paymentTerms ?? global.paymentTerms,
    paymentDueDays: category.terms.paymentDueDays ?? global.paymentDueDays,
    paymentInstructions: category.terms.paymentInstructions ?? global.paymentInstructions,
  };
}

/**
 * Applies a change to one category, stamping `enabledSince` /
 * `remindersSince` only when something is *newly* switched on — so saving the
 * form again does not move the cut-off forward and silently drop jobs, and
 * switching off and on again starts from now, not from history.
 */
export function updateCategory(
  previous: CategorySettings,
  next: {
    enabled: boolean;
    terms: InvoiceTerms;
    reminderOffsetsDays: number[];
  },
  now: Date,
): CategorySettings {
  const turningOn = next.enabled && !previous.enabled;
  const remindersOn = next.reminderOffsetsDays.length > 0;
  const remindersWereOn = previous.reminderOffsetsDays.length > 0;
  return {
    enabled: next.enabled,
    enabledSince: next.enabled ? (turningOn ? now.toISOString() : previous.enabledSince) : null,
    terms: next.terms,
    reminderOffsetsDays: next.reminderOffsetsDays,
    remindersSince: remindersOn
      ? remindersWereOn
        ? previous.remindersSince
        : now.toISOString()
      : null,
  };
}
