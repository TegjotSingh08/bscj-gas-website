/**
 * Whether this office and the public website are really working from one diary.
 *
 * Two things have to be the same: the calendar, and the store that holds a time
 * while somebody fills in the form. If either differs, one site can offer a time
 * the other has already given away.
 *
 * This office cannot look inside the website, so it is told what the website uses
 * and compares that with what it is using itself. **Not told is a problem too**, so
 * a forgotten setting keeps things closed. Neither value is a secret, and neither
 * is ever printed: the messages say what is wrong, not what was found.
 */
const host = (value: string | undefined): string | null => {
  const text = value?.trim();
  if (!text) return null;
  try {
    return new URL(text.includes("://") ? text : `https://${text}`).host.toLowerCase();
  } catch {
    return null;
  }
};

export function sharedDiaryProblems(env: NodeJS.ProcessEnv = process.env): string[] {
  const problems: string[] = [];
  const website = env.BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID?.trim();
  if (!website) problems.push("The website's calendar has not been named (BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID).");
  else if (website !== env.GOOGLE_CALENDAR_ID?.trim()) problems.push("The website keeps a different calendar from this office.");

  const store = host(env.BSCJ_WEBSITE_HOLD_STORE);
  if (!store) problems.push("The website's store of held times has not been named (BSCJ_WEBSITE_HOLD_STORE).");
  else if (store !== host(env.UPSTASH_REDIS_REST_URL)) problems.push("The website keeps held times in a different store from this office.");
  return problems;
}
