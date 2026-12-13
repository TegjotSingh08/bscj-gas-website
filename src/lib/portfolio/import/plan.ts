/**
 * Working out what an import would do, before it does any of it.
 *
 * This is the whole point of the feature. An agent uploading 200 properties
 * has to be able to see, row by row, what will be created, what matched
 * something they already have, what disagrees with what they already have, and
 * what cannot be read — **and then decide**. Nothing is written until they
 * press a second button.
 *
 * Four outcomes per row, and each was a decision:
 *
 * - **`create`** — a new property. Its landlord may be new or may be one the
 *   agency already has, matched by email, which is reused rather than
 *   duplicated.
 * - **`duplicate_in_file`** — the same address appears earlier in this file.
 *   The first occurrence is imported and the rest are reported. Importing both
 *   would produce two records for one property, which the database's unique
 *   index would refuse anyway — reporting it is the honest version.
 * - **`conflict`** — the agency already has this property, and the file says
 *   something different about it. **Nothing is overwritten by default.** Every
 *   difference is listed and the row does nothing unless the agent explicitly
 *   chooses to apply it.
 * - **`unchanged`** — already held, and the file agrees. Nothing to do.
 * - **`error`** — the row could not be read. Named column, named problem.
 *
 * Pure: it takes the file and a snapshot of what exists, and returns a plan.
 * The database reads happen in `lookup.ts` and the writes in `commit.ts`, so
 * every rule about *what an import means* is testable without either.
 */

import { formatParsedDate } from "./dates";
import type { ExistingProperty, LinkInfo, NameMatch } from "./lookup";
import { parseImportRow, type ImportRecord, type RowError, type RowValues } from "./rows";
import { DEFAULT_PROFILE, type ImportProfile } from "./profile";
import {
  classifyField,
  samePhoneNumber,
  sameText,
  worst,
  type ChangeStatus,
  type ConflictKey,
  type GroupKey,
  type LastValues,
} from "./updates";

export type RowAction =
  | "create"
  | "duplicate_in_file"
  | "conflict"
  | "unchanged"
  /** The file and the portfolio disagree about which property this is. Nothing is written until a person sorts it out. */
  | "needs_review"
  | "error";

/**
 * How an agent chose to resolve a conflict.
 *
 * `skip` is the default and is applied to any row the agent did not answer
 * for. A confirmation that arrives with a resolution missing must not guess
 * "update" — a form that loses a checkbox would then overwrite a tenant.
 */
export type Resolution = "skip" | "update";

/**
 * Who the agent said a contactless landlord is.
 *
 * `unanswered` is the default and is applied to any row that needed a choice
 * and did not get one. It **holds** the row: a lost radio button must not
 * become permission to attach a property — and the invoices that follow it —
 * to somebody who merely shares a name.
 *
 * `existing` accepts the suggestion carried in the signed envelope.
 * `new` records a second landlord of that name, which is the case a name match
 * cannot distinguish from the first: distinct people do share names, and
 * nobody should be told to merge two records because of one.
 */
export type LandlordChoice = "unanswered" | "existing" | "new";

/** One difference between the file and what is already held. */
export type Conflict = {
  /** Which kind of difference this is. Carried inside the signed plan, so only these are ever applied. */
  key: ConflictKey;
  /**
   * How the difference relates to what the file said when it was last applied.
   * `safe`: only the file has moved since. `review`: both moved, or there is nothing to compare against.
   */
  status: ChangeStatus;
  /** True when applying this could change where an open job's messages go. Never approved in bulk. */
  affectsOpenJobs?: boolean;
  /** What differs, in the agent's words. */
  field: string;
  /** What the agency currently holds. */
  current: string;
  /** What the file says. */
  incoming: string;
  /**
   * What applying it would actually do, said plainly — because "update" means
   * different things to a tenant and to a phone number, and one of them ends
   * a tenancy.
   */
  effect: string;
  /**
   * Whether an import may apply this at all.
   *
   * Two differences are reported and **never applied**: moving a property to a
   * different landlord, and changing its street. Both are portfolio
   * restructuring rather than record-keeping — the first re-parents a
   * property's billing, certificates and history, and the second changes where
   * an engineer is sent. Each is a deliberate act on the property's own
   * screen, where the person doing it can see everything it affects, and
   * neither is something a spreadsheet should be able to do in bulk.
   *
   * Saying so in the preview is the point: the difference is surfaced, so
   * nothing is silently ignored, and the row says plainly that it needs a
   * person.
   */
  applicable: boolean;
};

export type PlannedRow = {
  /** The line number in the agent's own file. */
  line: number;
  action: RowAction;
  /** Present for every action but `error`. */
  record?: ImportRecord;
  errors?: RowError[];
  /** The address, for the table. Always present, even for an error row. */
  address: string;
  /** For `duplicate_in_file`: the line it duplicates. */
  duplicateOfLine?: number;
  /** For `conflict` and `unchanged`: the property already held. */
  existingPropertyId?: string;
  conflicts?: Conflict[];
  /**
   * Whether *any* of this row's conflicts can be applied by an import.
   *
   * False means the row is reported and can only be left alone — the preview
   * offers no choice, rather than offering one that would silently do nothing.
   */
  conflictsApplicable?: boolean;
  /**
   * The state this row's conflicts were judged against, hashed.
   *
   * Carried through to the envelope and re-checked at write time — see
   * `fingerprintOf`. Absent for a row that is not a conflict, because there is
   * nothing it was judged against.
   */
  observed?: string;
  /**
   * For `create`: whether the landlord is one the agency already has.
   *
   * Only ever set from a **matching email address**, which identifies a
   * person. A matching name does not, so it is a suggestion — see below — and
   * never reported here as an established fact.
   */
  landlordExisting?: boolean;
  /**
   * How a contactless landlord was looked up, when the profile allows matching
   * by name. `ambiguous` holds the row: two landlords of one name must be
   * chosen between by a person, never by whichever came first.
   */
  landlordMatch?: NameMatch["outcome"];
  /**
   * For `landlordMatch: "one"`: the landlord this row **could** attach to.
   *
   * A suggestion, not a decision. A unique matching name is not proof of
   * identity — two landlords can share one, and the second has simply not been
   * recorded yet — so nothing attaches until a person says which it is. The id
   * travels inside the signed envelope so the browser can only accept or
   * decline the suggestion, never name a different landlord.
   */
  suggestedLandlordId?: string;
  /** The name as it is held on file, so the agent can see what they are choosing. */
  suggestedLandlordName?: string;
  /**
   * Whether this row cannot be written until somebody says who the landlord is.
   *
   * Unanswered rows are **held**, not guessed at: attaching a property to the
   * wrong person of the same name puts it, and eventually an invoice, in front
   * of a stranger, and nothing downstream would notice.
   */
  landlordChoiceRequired?: boolean;
  /**
   * Whether this row's landlord has no email address.
   *
   * Set on both the rows that are written and the rows that are held for it,
   * so the preview can explain the consequence once, in the agency's terms:
   * the property is recorded and actionable, and the things that have to
   * *reach* the landlord refuse until an address exists.
   */
  landlordContactMissing?: boolean;
  /** Dates, written out long, so a misread ordering is visible. */
  dueDateLong?: string;
  tenancyStartedLong?: string;
  /** For `needs_review`: what disagrees, and what to do about it. */
  reviewReasons?: string[];
  /** For `conflict`: every applicable difference is safe, touches no open job and can be approved with the others. */
  bulkSafe?: boolean;
  /** For `conflict`: the kinds of difference an approval would apply. Only these are written. */
  applyKeys?: ConflictKey[];
  /** Field groups where the file already agrees with the record, so they can be remembered as imported. */
  equalGroups?: GroupKey[];
  /** Differences left alone because the file is older than a change made here. */
  staleNotes?: string[];
  /** The agency's own reference, when the file had one. */
  externalRef?: string;
  /** For a row matched through its reference rather than its address: the property it was matched to. */
  matchedBy?: "reference" | "address";
};

export type ImportPlan = {
  rows: PlannedRow[];
  counts: Record<RowAction, number>;
  /** How many rows would write something if confirmed as proposed. */
  wouldWrite: number;
};

const EMPTY_COUNTS: Record<RowAction, number> = {
  create: 0,
  duplicate_in_file: 0,
  conflict: 0,
  unchanged: 0,
  needs_review: 0,
  error: 0,
};

function addressOf(values: RowValues): string {
  return (
    [values.houseOrName, values.street, values.town, values.postcode]
      .map((part) => (part ?? "").trim())
      .filter(Boolean)
      .join(", ") || "(no address)"
  );
}

/** Blank and null are both "not supplied" and must compare equal. */
function same(left: string | null | undefined, right: string | null | undefined): boolean {
  return (left ?? "").trim().toLowerCase() === (right ?? "").trim().toLowerCase();
}

function shown(value: string | null | undefined): string {
  return (value ?? "").trim() || "—";
}

/**
 * A fingerprint of everything a conflict was judged against.
 *
 * **This is what stops a stale approval overwriting somebody else's work.**
 *
 * An agent reviews two hundred rows, goes for lunch, and presses Confirm. In
 * between, a colleague changed the tenant on one of those properties. Without
 * this, the approval — which said "replace Nina with Priya" — would be applied
 * to whoever is there *now*, ending a tenancy the agent never saw and never
 * approved ending. That is the defect this exists to close, and it was real:
 * a tenancy for a third person was ended under an approval given for someone
 * else entirely.
 *
 * So the state the conflict was computed from is hashed, carried **inside the
 * signed envelope**, and re-checked against a fresh read at write time. If
 * anything it was judged against has moved, the row is skipped and the agent
 * is told to review it again.
 *
 * It covers exactly the fields `conflictsBetween` reads, normalised the same
 * way — so a difference this would call "changed" is a difference that would
 * have produced a different conflict list, and a cosmetic reformatting of a
 * phone number is not treated as somebody's edit.
 */
export function fingerprintOf(existing: ExistingProperty): string {
  const text = (value: string | null | undefined) =>
    (value ?? "").trim().toLowerCase();
  const phone = (value: string | null | undefined) =>
    (value ?? "").replace(/[^\d+]/g, "").replace(/^\+44/, "").replace(/^0/, "");

  return [
    existing.id,
    existing.landlordId,
    text(existing.landlordEmail),
    text(existing.landlordName),
    text(existing.landlordCompany),
    phone(existing.landlordPhone),
    text(existing.street),
    existing.tenancyId ?? "",
    existing.tenancyUpdatedAt ?? "",
    String(existing.openJobs ?? 0),
    existing.dueDateAuthoritative ? "authoritative" : "",
    text(existing.tenantName),
    text(existing.tenantEmail),
    phone(existing.tenantPhone),
    existing.dueDate ?? "",
  ].join("|");
}

/**
 * Everything the file says that the agency's record does not.
 *
 * Grouped so each conflict states its **effect**, not just its difference. An
 * agent ticking "apply" next to a tenant name needs to know that it ends the
 * current tenancy and starts a new one — which is the right behaviour, because
 * overwriting would erase who was actually contacted last year, but it is not
 * what "update" sounds like.
 */
function conflictsBetween(
  record: ImportRecord,
  existing: ExistingProperty,
  last: LastValues = {},
): { conflicts: Conflict[]; stale: string[]; equal: GroupKey[] } {
  const conflicts: Conflict[] = [];
  const stale: string[] = [];
  const equal: GroupKey[] = [];
  const openJobs = existing.openJobs ?? 0;

  /*
    **The landlord, and what an import may do to their record.**

    Whether the file identifies the landlord at all is the line: an email does, a name does not. So an update to a
    landlord's own record — which affects every property they own — is offered only when the file and the record
    carry the **same, non-empty** email, which is exactly the condition `commitImport` writes under.

    **A blank cell never differs.** It means "this spreadsheet does not say", not "this has no value", so a blank
    phone in the file does not erase the one on record.
  */
  const fileEmail = (record.landlord.email ?? "").trim();
  const heldEmail = (existing.landlordEmail ?? "").trim();
  const bothIdentified = fileEmail !== "" && heldEmail !== "";
  const lastLandlord = last.landlord ?? {};
  const landlordFields = [
    { label: "Name", held: existing.landlordName, incoming: record.landlord.name, last: lastLandlord.name, same: sameText },
    { label: "Company", held: existing.landlordCompany, incoming: record.landlord.company, last: lastLandlord.company, same: sameText },
    { label: "Phone", held: existing.landlordPhone, incoming: record.landlord.phone, last: lastLandlord.phone, same: samePhoneNumber },
  ].map((field) => ({ ...field, outcome: classifyField(field.held, field.incoming, field.last, field.same) }));
  const landlordDiffers = landlordFields.some((field) => field.outcome !== "same");

  if (bothIdentified && !sameText(fileEmail, heldEmail)) {
    conflicts.push({
      key: "landlord_other",
      status: "review",
      field: "Landlord",
      current: `${existing.landlordName} (${shown(existing.landlordEmail)})`,
      incoming: `${record.landlord.name} (${shown(record.landlord.email)})`,
      effect:
        "An import will not move a property to a different landlord — that re-parents its billing, certificates and history. Change it on the property, where you can see what it affects.",
      applicable: false,
    });
  } else if (bothIdentified) {
    if (!landlordDiffers) equal.push("landlord");
    else {
      const differing = landlordFields.filter((field) => field.outcome !== "same");
      const status = worst(differing.map((field) => field.outcome as ChangeStatus));
      if (status === "stale") {
        stale.push("Landlord details: this file is older than your own edits, so they were left alone.");
      } else {
        const changing = differing.filter((field) => field.outcome !== "stale");
        conflicts.push({
          key: "landlord_details",
          status,
          field: "Landlord details",
          current: changing.map((field) => `${field.label}: ${shown(field.held)}`).join("; "),
          incoming: changing.map((field) => `${field.label}: ${shown(field.incoming)}`).join("; "),
          effect:
            "Applying updates these on the landlord's own record, which affects every property they own, not only this one. Anything the file leaves blank is kept.",
          applicable: true,
        });
      }
    }
  } else if (landlordDiffers || fileEmail !== "") {
    /*
      One side has no email, so nothing establishes these are the same person — and a name will not. Reported, and
      **never applied**: editing the landlord this property happens to be attached to, on the strength of a
      spreadsheet cell, is how one landlord's details end up on another's record.
    */
    conflicts.push({
      key: "landlord_other",
      status: "review",
      field: "Landlord details",
      current: `${existing.landlordName}, ${shown(existing.landlordEmail)}, ${shown(existing.landlordPhone)}`,
      incoming: `${record.landlord.name}, ${shown(record.landlord.email)}, ${shown(record.landlord.phone)}`,
      effect:
        "There is no email on one side of this, so an import cannot tell whether it is the same landlord. Nothing on their record is changed — open the landlord and update them there.",
      applicable: false,
    });
  } else {
    equal.push("landlord");
  }

  if (!same(record.property.street, existing.street)) {
    conflicts.push({
      key: "street",
      status: "review",
      field: "Street",
      current: existing.street,
      incoming: record.property.street,
      effect:
        "An import will not change where an engineer is sent. If the address is wrong, correct it on the property.",
      applicable: false,
    });
  }

  const incomingTenant = record.tenancy;
  const hasIncomingTenant = Boolean(incomingTenant?.name || incomingTenant?.email || incomingTenant?.phone);
  const hasCurrentTenant = Boolean(existing.tenantName || existing.tenantEmail || existing.tenantPhone);
  const lastTenant = last.tenant ?? {};
  const jobsNote =
    openJobs > 0
      ? ` This property has ${openJobs} open job${openJobs === 1 ? "" : "s"}: they stay with the booking already made and are not moved, but anything not yet sent follows the new details, so check them first. Access arrangements are not changed.`
      : "";

  if (hasIncomingTenant && hasCurrentTenant) {
    const nameOutcome = classifyField(existing.tenantName, incomingTenant?.name, lastTenant.name);
    if (nameOutcome !== "same") {
      /* A different name is a different person: the tenancy is replaced and the old one is kept. */
      if (nameOutcome === "stale") {
        stale.push("Tenant: this file is older than the change of tenant made here, so it was left alone.");
      } else {
        conflicts.push({
          key: "tenant_replace",
          status: nameOutcome,
          field: "Tenant",
          current: `${shown(existing.tenantName)}, ${shown(existing.tenantEmail)}`,
          incoming: `${shown(incomingTenant?.name)}, ${shown(incomingTenant?.email)}`,
          effect: `Applying ends the current tenancy today and records a new one. The old tenancy is kept, so last year's jobs still say who was actually contacted.${jobsNote}`,
          applicable: true,
          affectsOpenJobs: openJobs > 0,
        });
      }
    } else {
      /* The same person with different contact details: a correction, not a new tenancy. */
      const emailOutcome = classifyField(existing.tenantEmail, incomingTenant?.email, lastTenant.email);
      const phoneOutcome = classifyField(existing.tenantPhone, incomingTenant?.phone, lastTenant.phone, samePhoneNumber);
      const outcomes = [emailOutcome, phoneOutcome].filter((outcome): outcome is ChangeStatus => outcome !== "same");
      if (outcomes.length === 0) equal.push("tenant");
      else if (worst(outcomes) === "stale") {
        stale.push("Tenant contact details: this file is older than your own edits, so they were left alone.");
      } else {
        conflicts.push({
          key: "tenant_contact",
          status: worst(outcomes),
          field: "Tenant contact details",
          current: `${shown(existing.tenantEmail)}, ${shown(existing.tenantPhone)}`,
          incoming: `${shown(incomingTenant?.email)}, ${shown(incomingTenant?.phone)}`,
          effect: `Applying corrects this tenant's email or phone; the tenancy and its history are unchanged. A blank cell keeps what is held.${jobsNote}`,
          applicable: true,
          affectsOpenJobs: openJobs > 0,
        });
      }
    }
  } else if (hasIncomingTenant && !hasCurrentTenant) {
    conflicts.push({
      key: "tenant_new",
      status: "safe",
      field: "Tenant",
      current: "None recorded",
      incoming: `${shown(incomingTenant?.name)}, ${shown(incomingTenant?.email)}`,
      effect: "Applying records a tenancy on a property currently held as empty.",
      applicable: true,
    });
  } else if (!hasIncomingTenant) {
    /*
      A blank tenant column is deliberately **not** a conflict. It means "this spreadsheet does not say", not "this
      property is empty" — reading an omission as an instruction to end somebody's tenancy is exactly the kind of
      silent destruction this review step exists to prevent.
    */
  }

  const incomingDue = record.compliance?.dueDate ?? null;
  if (incomingDue && !same(incomingDue, existing.dueDate)) {
    const lastDue = last.certificate?.dueDate;
    if (existing.dueDate && existing.dueDateAuthoritative) {
      conflicts.push({
        key: "certificate",
        status: "review",
        field: "Certificate expiry",
        current: formatParsedDate(existing.dueDate),
        incoming: formatParsedDate(incomingDue),
        effect:
          "The date held here comes from a certificate or a job BSCJ recorded. An import never replaces it; if it is wrong, ask BSCJ.",
        applicable: false,
      });
    } else {
      const outcome = classifyField(existing.dueDate, incomingDue, lastDue);
      if (outcome === "stale") {
        stale.push("Certificate expiry: this file is older than the date recorded here, so it was left alone.");
      } else if (outcome !== "same") {
        conflicts.push({
          key: "certificate",
          status: outcome,
          field: "Certificate expiry",
          current: existing.dueDate ? formatParsedDate(existing.dueDate) : "Not known",
          incoming: formatParsedDate(incomingDue),
          effect:
            "Applying supersedes the current compliance position and records this one. The old position is kept, so the property's history stays readable.",
          applicable: true,
        });
      }
    }
  } else if (incomingDue) {
    equal.push("certificate");
  }

  return { conflicts, stale, equal };
}

/**
 * Builds the plan.
 *
 * `existing` is a snapshot taken a moment ago, not a lock. Two agents
 * importing at once could both be told "create" for one address — which is why
 * the write path checks again and the database's unique index refuses the
 * loser. The preview is for the person, not for correctness.
 */
export function buildImportPlan(input: {
  rows: { line: number; values: RowValues }[];
  existing: Map<string, ExistingProperty>;
  /** Landlord emails the agency already holds, lower-cased. */
  existingLandlordEmails: Set<string>;
  /**
   * Landlords the agency already holds, by normalised name.
   *
   * Only consulted when the profile says this agency's names are reliable, and
   * even then an ambiguous name holds the row rather than picking.
   */
  landlordsByName?: Map<string, NameMatch>;
  /** BSCJ's reading of this agency's export. Defaults to the cautious one. */
  profile?: ImportProfile;
  /** What this agency's source has described before, by the agency's own reference and by property. */
  links?: { byRef: Map<string, LinkInfo>; byProperty: Map<string, LinkInfo> };
  /** The properties those links point at, for rows matched by reference. */
  existingById?: Map<string, ExistingProperty>;
}): ImportPlan {
  const profile = input.profile ?? DEFAULT_PROFILE;
  const counts = { ...EMPTY_COUNTS };
  const rows: PlannedRow[] = [];
  /** First occurrence of each address key in this file. */
  const seen = new Map<string, number>();
  /** First line each of the agency's own references appears on. */
  const seenRefs = new Map<string, number>();
  /**
    Distinct references per address. Two different references on one address are two units — flats — and which is
    which cannot be told from the address, so every such row waits for a person rather than being merged.
  */
  const refsAtAddress = new Map<string, Set<string>>();
  for (const { values } of input.rows) {
    const probe = parseImportRow(values, profile);
    if (!probe.ok || !probe.record.externalRef) continue;
    const set = refsAtAddress.get(probe.record.key) ?? new Set<string>();
    set.add(probe.record.externalRef);
    refsAtAddress.set(probe.record.key, set);
  }
  const links = input.links ?? { byRef: new Map<string, LinkInfo>(), byProperty: new Map<string, LinkInfo>() };
  const held = (reasons: string[], line: number, record: ImportRecord, address: string, extra: Partial<PlannedRow> = {}) => {
    counts.needs_review += 1;
    rows.push({
      line,
      action: "needs_review",
      record,
      address,
      reviewReasons: reasons,
      externalRef: record.externalRef ?? undefined,
      ...extra,
    });
  };

  for (const { line, values } of input.rows) {
    const parsed = parseImportRow(values, profile);
    /* A combined address column has no separate parts in `values`; once it parses, the row is shown by what it was read as. */
    const address = parsed.ok
      ? [parsed.record.property.houseOrName, parsed.record.property.street, parsed.record.property.town, parsed.record.property.postcode]
          .map((part) => (part ?? "").trim())
          .filter(Boolean)
          .join(", ")
      : addressOf(values);

    if (!parsed.ok) {
      counts.error += 1;
      rows.push({ line, action: "error", errors: parsed.errors, address });
      continue;
    }

    const { record } = parsed;
    const dueDateLong = record.compliance
      ? formatParsedDate(record.compliance.dueDate)
      : undefined;
    const tenancyStartedLong = record.tenancy?.startedOn
      ? formatParsedDate(record.tenancy.startedOn)
      : undefined;

    const ref = record.externalRef;
    if (ref) {
      const sharing = refsAtAddress.get(record.key);
      if (sharing && sharing.size > 1) {
        held(
          [
            `Reference ${ref} shares this address with ${[...sharing].filter((other) => other !== ref).map((other) => `reference ${other}`).join(", ")}. If these are separate flats, put the flat number in the address column so each is its own property; they are not merged and not imported until then.`,
          ],
          line,
          record,
          address,
        );
        continue;
      }
      const earlier = seenRefs.get(ref);
      if (earlier !== undefined && seen.get(record.key) === undefined) {
        held([`Reference ${ref} is also on line ${earlier} with a different address. Which is right? Correct the file and upload again.`], line, record, address);
        continue;
      }
      if (earlier === undefined) seenRefs.set(ref, line);
    }

    const firstSeenAt = seen.get(record.key);
    if (firstSeenAt !== undefined) {
      counts.duplicate_in_file += 1;
      rows.push({
        line,
        action: "duplicate_in_file",
        record,
        address,
        duplicateOfLine: firstSeenAt,
        dueDateLong,
        tenancyStartedLong,
      });
      continue;
    }
    seen.set(record.key, line);

    let existing = input.existing.get(record.key);
    let matchedBy: "reference" | "address" = "address";
    if (ref) {
      const link = links.byRef.get(ref);
      if (link) {
        const linked = input.existingById?.get(link.propertyId) ?? (existing?.id === link.propertyId ? existing : undefined);
        if (!linked) {
          held([`Reference ${ref} was linked to a property that can no longer be found. Nothing is changed.`], line, record, address);
          continue;
        }
        if (existing && existing.id !== linked.id) {
          held(
            [
              `Reference ${ref} belongs to ${linked.houseOrName}, ${linked.street}, ${linked.postcode} in your portfolio, but this row's address is ${existing.houseOrName}, ${existing.street}, ${existing.postcode}, which is a different property. Nothing is changed; check the reference.`,
            ],
            line,
            record,
            address,
            { existingPropertyId: linked.id },
          );
          continue;
        }
        if (!existing) {
          held(
            [
              `Reference ${ref} belongs to ${linked.houseOrName}, ${linked.street}, ${linked.postcode}, but this row gives a different address. An import never changes an address; if the address was corrected, correct it on the property.`,
            ],
            line,
            record,
            address,
            { existingPropertyId: linked.id },
          );
          continue;
        }
        existing = linked;
        matchedBy = "reference";
      } else if (existing) {
        const other = links.byProperty.get(existing.id);
        if (other?.externalRef && other.externalRef !== ref) {
          held(
            [`This address is already linked to reference ${other.externalRef}, but the file now says ${ref}. Nothing is changed; check which is right.`],
            line,
            record,
            address,
            { existingPropertyId: existing.id },
          );
          continue;
        }
      }
    }

    if (!existing) {
      /*
        **A landlord with no email address**, and what this agency's profile says
        to do about it.

        Until migration `0008` the question was academic: `customer.email` was
        `NOT NULL`, so such a row could not be recorded however anybody had
        configured it. Now it can, so the setting decides — and each of the three
        answers is genuinely different.
      */
      let landlordMatch: NameMatch["outcome"] | undefined;
      let suggestedLandlordId: string | undefined;
      let suggestedLandlordName: string | undefined;
      const landlordContactMissing = !record.landlord.email;

      if (landlordContactMissing && profile.landlordMatch === "reject_row") {
        /*
          **Hold the row.** This is what the option has always been labelled as
          doing, and for a while it was not doing it: the policy was consulted
          only on the way into the name-matching branch, so a contactless row
          under `reject_row` fell straight through and was created. An agency
          configured for "do not import it" was importing it.

          Held, not failed. Nothing is written, the column to fill in is named,
          and the rest of the file still goes in.
        */
        counts.error += 1;
        rows.push({
          line,
          action: "error",
          address,
          landlordContactMissing: true,
          errors: [
            {
              column: "landlord_email",
              message:
                "This landlord has no email address, and your agency's import settings say to hold such rows rather than record them. Add the address to this row and upload again, or ask BSCJ to change the setting.",
            },
          ],
        });
        continue;
      }

      if (landlordContactMissing && profile.landlordMatch === "match_existing_by_name") {
        /*
          A unique matching name is **evidence, not identity**. Two landlords can
          share a name and the second may simply not be on file yet, so the match
          is offered as a suggestion and the row is held until somebody chooses.
          Silently attaching a property to whichever J. Smith came first puts it —
          and eventually an invoice — in front of the wrong person, and nothing
          downstream would notice. An ambiguous name is held outright: there is
          nothing sensible to suggest. A name that matches nothing is not an
          error; a new landlord is created from it, with no contact, which is
          exactly what the file says.
        */
        /*
          The same normalisation `matchLandlordsByName` keyed the map with.
          Inlined rather than imported: `lookup.ts` is `server-only` and reaches
          the database, and this module is deliberately pure.
        */
        const found = input.landlordsByName?.get(
          record.landlord.name.replace(/\s+/g, " ").trim().toLowerCase(),
        );
        landlordMatch = found?.outcome ?? "none";
        if (found?.outcome === "one") {
          suggestedLandlordId = found.id;
          suggestedLandlordName = found.name;
        }

        if (landlordMatch === "ambiguous") {
          counts.error += 1;
          rows.push({
            line,
            action: "error",
            address,
            landlordContactMissing: true,
            errors: [
              {
                column: "landlord_name",
                message: `More than one landlord of this name is already on file, and this row has no email to tell them apart. Add an email to the row so we know which one it is.`,
              },
            ],
          });
          continue;
        }
      }

      counts.create += 1;
      rows.push({
        line,
        action: "create",
        record,
        address,
        /*
          Only a real address can identify an existing landlord. A blank is the
          absence of a contact, so a contactless row is never reported as
          "already on file" — that claim would be about whichever landlord was
          created first, not about this one.
        */
        landlordExisting: record.landlord.email
          ? input.existingLandlordEmails.has(record.landlord.email.toLowerCase())
          : false,
        landlordMatch,
        suggestedLandlordId,
        suggestedLandlordName,
        landlordChoiceRequired: suggestedLandlordId ? true : undefined,
        landlordContactMissing: landlordContactMissing || undefined,
        dueDateLong,
        tenancyStartedLong,
        externalRef: ref ?? undefined,
      });
      continue;
    }

    const last = links.byProperty.get(existing.id)?.lastValues ?? {};
    const { conflicts, stale, equal } = conflictsBetween(record, existing, last);
    if (conflicts.length === 0) {
      counts.unchanged += 1;
      rows.push({
        line,
        action: "unchanged",
        record,
        address,
        existingPropertyId: existing.id,
        dueDateLong,
        tenancyStartedLong,
        equalGroups: equal,
        staleNotes: stale.length ? stale : undefined,
        externalRef: ref ?? undefined,
        matchedBy,
      });
      continue;
    }

    counts.conflict += 1;
    const applicable = conflicts.filter((conflict) => conflict.applicable);
    rows.push({
      line,
      action: "conflict",
      record,
      address,
      existingPropertyId: existing.id,
      conflicts,
      conflictsApplicable: applicable.length > 0,
      /*
        Approved together only when nothing in the row needs a person: every difference can be applied, every one is
        a plain change to what the last import put there, and none touches a property with open work.
      */
      bulkSafe:
        applicable.length === conflicts.length &&
        conflicts.every((conflict) => conflict.status === "safe" && !conflict.affectsOpenJobs),
      applyKeys: applicable.map((conflict) => conflict.key),
      equalGroups: equal,
      staleNotes: stale.length ? stale : undefined,
      observed: fingerprintOf(existing),
      dueDateLong,
      tenancyStartedLong,
      externalRef: ref ?? undefined,
      matchedBy,
    });
  }

  /*
    What would be written **as proposed**, which is creations only. Every
    conflict defaults to `skip`, so the headline number never includes a change
    the agent has not explicitly asked for.
  */
  return { rows, counts, wouldWrite: counts.create };
}
