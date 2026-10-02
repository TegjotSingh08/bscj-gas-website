/**
 * The certificate details BSCJ holds for one engineer.
 *
 * ---
 *
 * **What this is, and what it is not.**
 *
 * A gas safety record's *Company / Installer* block names who carried out the
 * inspection: the engineer, the business they work under, that business's
 * address and telephone, its Gas Safe registration, and the engineer's own ID
 * card number. Until now the application filled that block from the **global
 * business identity** — the same row an invoice draws on — and from
 * `app_user.name`. That works for exactly one engineer working under exactly
 * one trading name, and silently produces a wrong certificate for anybody
 * else.
 *
 * So this is per-engineer, and it is **certificate detail, not identity**.
 * The account, the email, the role, the password and the suspension flag stay
 * in `app_user` and are untouched. There is no second login, no second idea of
 * who somebody is, and nothing here grants or withholds access to anything —
 * a profile is a set of strings that get printed on a document.
 *
 * It is also **not** the business identity. BSCJ's own name, address, VAT
 * position and invoice footer are global settings and stay global: an
 * engineer trading under a different company on their certificates does not
 * change who invoices the landlord, what the website says, or whose branding
 * the portal carries.
 *
 * ---
 *
 * **Everything is a string, deliberately.**
 *
 * A telephone number, a Gas Safe registration and an ID card number are
 * identifiers that happen to be written with digits. `07512851193` is not the
 * number 7,512,851,193, and a leading zero removed by a numeric type is a
 * wrong phone number on a legal document. Nothing here parses, pads,
 * reformats or validates the *shape* of an identifier — BSCJ types what is on
 * the card.
 *
 * **The two Gas Safe numbers are different things and are kept apart.**
 * `gasSafeNumber` is the **business's** registration, the one on the sheet's
 * *Gas Safe Reg* line. `idCardNumber` is the **individual engineer's** licence
 * card number, on the *ID Card No.* line. One identifies a company, the other
 * identifies a person; they are not interchangeable and conflating them would
 * put the wrong one on every certificate.
 *
 * Pure and dependency-free, so the whole shape is testable without a request,
 * a session or a database.
 */

export type EngineerCertificateProfile = {
  /**
   * The engineer's name as it is printed on the certificate.
   *
   * Separate from `app_user.name` on purpose: the account name is whatever
   * BSCJ types into a staff list, and the printed name is a statement on a
   * compliance document. They are usually the same and are allowed to differ.
   * When this is empty the account name is used, so the box is never blank
   * for want of a profile.
   */
  printName: string | null;
  /** The business the engineer carries out the work under. */
  companyName: string | null;
  addressLines: string[];
  postcode: string | null;
  phone: string | null;
  /** The **business's** Gas Safe registration. Not the engineer's card. */
  gasSafeNumber: string | null;
  /** The **engineer's** Gas Safe ID card number. Not the registration. */
  idCardNumber: string | null;
};

export const EMPTY_ENGINEER_CERTIFICATE_PROFILE: EngineerCertificateProfile = {
  printName: null,
  companyName: null,
  addressLines: [],
  postcode: null,
  phone: null,
  gasSafeNumber: null,
  idCardNumber: null,
};

/**
 * How long each value may be.
 *
 * Generous for the real thing and nowhere near enough to be useful as
 * storage. A value over the limit is **refused** rather than truncated: this
 * is typed by an administrator into a form, so saying "that is too long" is
 * better than silently storing half a postcode.
 */
export const PROFILE_LIMITS = {
  printName: 120,
  companyName: 160,
  addressLine: 120,
  addressLines: 6,
  postcode: 16,
  phone: 40,
  gasSafeNumber: 40,
  idCardNumber: 40,
} as const;

/** Trims; a field of spaces is not a value. */
function clean(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/**
 * Whatever was stored or submitted, as a profile.
 *
 * Over-long values are **kept but flagged** by `validateProfile`; this
 * function's job is shape, not judgement, so a row written before a limit
 * changed still reads as the profile it is rather than as nothing.
 */
export function parseEngineerCertificateProfile(
  input: unknown,
): EngineerCertificateProfile {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ...EMPTY_ENGINEER_CERTIFICATE_PROFILE, addressLines: [] };
  }

  const raw = input as Record<string, unknown>;

  const addressLines = Array.isArray(raw.addressLines)
    ? raw.addressLines
        .map((line) => clean(line))
        .filter((line): line is string => line !== null)
    : [];

  return {
    printName: clean(raw.printName),
    companyName: clean(raw.companyName),
    addressLines,
    postcode: clean(raw.postcode),
    phone: clean(raw.phone),
    gasSafeNumber: clean(raw.gasSafeNumber),
    idCardNumber: clean(raw.idCardNumber),
  };
}

/** Whether a profile holds anything at all. */
export function isProfileEmpty(profile: EngineerCertificateProfile): boolean {
  return (
    profile.printName === null &&
    profile.companyName === null &&
    profile.addressLines.length === 0 &&
    profile.postcode === null &&
    profile.phone === null &&
    profile.gasSafeNumber === null &&
    profile.idCardNumber === null
  );
}

/**
 * What is wrong with a profile an administrator is trying to save.
 *
 * An empty profile is **valid**. Nothing here requires a field, because the
 * honest state of a new engineer is "we do not know their card number yet",
 * and refusing to save until every box is full would mean holding none of it.
 * What the engineer then sees is a visibly missing field with a reason, which
 * is the truth.
 */
export function validateProfile(
  profile: EngineerCertificateProfile,
): readonly string[] {
  const problems: string[] = [];

  const tooLong = (
    value: string | null,
    limit: number,
    label: string,
  ): void => {
    if (value !== null && value.length > limit) {
      problems.push(`${label} is longer than ${limit} characters.`);
    }
  };

  tooLong(profile.printName, PROFILE_LIMITS.printName, "Print name");
  tooLong(profile.companyName, PROFILE_LIMITS.companyName, "Company");
  tooLong(profile.postcode, PROFILE_LIMITS.postcode, "Postcode");
  tooLong(profile.phone, PROFILE_LIMITS.phone, "Telephone");
  tooLong(
    profile.gasSafeNumber,
    PROFILE_LIMITS.gasSafeNumber,
    "Gas Safe registration",
  );
  tooLong(profile.idCardNumber, PROFILE_LIMITS.idCardNumber, "ID card number");

  if (profile.addressLines.length > PROFILE_LIMITS.addressLines) {
    problems.push(
      `The address is more than ${PROFILE_LIMITS.addressLines} lines.`,
    );
  }
  if (profile.addressLines.some((line) => line.length > PROFILE_LIMITS.addressLine)) {
    problems.push(
      `An address line is longer than ${PROFILE_LIMITS.addressLine} characters.`,
    );
  }

  return problems;
}

/** Which certificate box each profile field fills, for a person to read. */
export const PROFILE_FIELD_LABELS: Record<string, string> = {
  printName: "Engineer name (printed on the certificate)",
  companyName: "Company",
  addressLines: "Company address",
  postcode: "Company postcode",
  phone: "Company telephone",
  gasSafeNumber: "Gas Safe registration (the business)",
  idCardNumber: "Gas Safe ID card number (the engineer)",
};

export type ProfileGap = { id: string; label: string; reason: string };

/**
 * What this engineer's certificate block is still missing.
 *
 * **Missing stays missing, and says why.** A gap here is not filled from the
 * global business identity, from another engineer, or from anything that
 * looks plausible — it is reported, with the one thing an engineer can
 * actually act on: who to ask. Printing somebody else's registration number
 * on a gas safety record is not a smaller problem than printing none.
 */
export function describeProfileGaps(
  profile: EngineerCertificateProfile,
): ProfileGap[] {
  const gaps: ProfileGap[] = [];

  const ask = "Ask the office to add it to your certificate profile.";

  const check = (id: string, present: boolean, reason = ask) => {
    if (!present) {
      gaps.push({ id, label: PROFILE_FIELD_LABELS[id] ?? id, reason });
    }
  };

  check("companyName", profile.companyName !== null);
  check("addressLines", profile.addressLines.length > 0);
  check("postcode", profile.postcode !== null);
  check("phone", profile.phone !== null);
  check("gasSafeNumber", profile.gasSafeNumber !== null);
  check("idCardNumber", profile.idCardNumber !== null);

  return gaps;
}

/**
 * The installer block this profile supplies, in the generator's own shape.
 *
 * Returns only what it holds. An absent value is **omitted rather than sent
 * as an empty string**, for the reason the prefill module already documents:
 * an empty string is an instruction to clear a box, an omission leaves what
 * is there.
 *
 * `printName` falls back to the account name so the *Engineer* line is filled
 * even before anybody writes a profile — that line has always been filled
 * from the account and nothing here takes it away.
 *
 * **Nothing else falls back.** The company, address, postcode, telephone,
 * registration and card number come from the profile or not at all.
 */
export function installerFieldsFromProfile(input: {
  profile: EngineerCertificateProfile;
  accountName: string | null;
}): Record<string, string> {
  const fields: Record<string, string> = {};
  const set = (key: string, value: string | null) => {
    if (value !== null) fields[key] = value;
  };

  set("instEngineer", input.profile.printName ?? clean(input.accountName));
  set("instCompany", input.profile.companyName);
  set(
    "instAddress",
    input.profile.addressLines.length > 0
      ? input.profile.addressLines.join("\n")
      : null,
  );
  set("instPostcode", input.profile.postcode);
  set("instTel", input.profile.phone);
  set("instGasSafeReg", input.profile.gasSafeNumber);
  set("instIdCard", input.profile.idCardNumber);

  return fields;
}
