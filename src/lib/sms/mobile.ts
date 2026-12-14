/**
 * UK mobile numbers, validated before anything is queued for them.
 *
 * Text messages go to **mobiles only**: 07xxx xxxxxx, +447xxx xxxxxx or 00447xxx xxxxxx. A landline, a number that is
 * too short or long, or one that is not British is rejected, never "corrected". The stored form is E.164
 * (+447xxxxxxxxx), the only form the provider accepts.
 */
export function normaliseUkMobile(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const compact = raw.replace(/[\s().-]/g, "");
  let national: string;
  if (/^\+447\d{9}$/.test(compact)) national = compact.slice(3);
  else if (/^00447\d{9}$/.test(compact)) national = compact.slice(4);
  else if (/^447\d{9}$/.test(compact)) national = compact.slice(2);
  else if (/^07\d{9}$/.test(compact)) national = compact.slice(1);
  else return null;
  // 070 is personal numbering and 076 pagers: neither is a mobile a tenant can be texted on.
  if (national.startsWith("70") || national.startsWith("76")) return null;
  return `+44${national}`;
}

/** The last four digits only, for any place a number is shown or recorded. */
export function maskMobile(e164: string): string {
  return `+44 •••• ••• ${e164.slice(-3)}`;
}
