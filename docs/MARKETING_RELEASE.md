# Marketing-only release (branch `release/marketing-only`)

Built from `origin/main` (`ea3ccdd`, which matches the live site as observed) plus the B2B public site and the public legal-identity change. **It contains no portal, admin, engineer, tenant, payment, database or webhook code**, so there is nothing V2 to hide. Not pushed, not deployed.

## What is in it (about 20 files, mostly new B2B ones)
- B2B pages and components (`src/app/{letting-agents,portfolio-management,how-it-works,gas-safety-and-boiler-servicing,landlords-and-homeowners,request-a-demo,commercial-enquiries,agency-login}`, `src/components/b2b`, four demonstration screenshots in `public/demo`), published only with `BSCJ_AGENCY_PAGE=1` **at build time**. Without it every B2B route is 404 and the homepage is the existing one.
- Header, footer, homepage, About and sitemap switch on the same flag.
- Legal identity (owner decision 29 November 2026): `business.ts` (BSCJ SOLUTIONS LTD, 17513104, London registered office, no Gas Safe number), structured data (no address, no credential), contact, terms, booking page and confirmation-email wording ("a Gas Safe registered engineer"), `TERMS_VERSION` 2026-11-29. These are the same small diffs already on the V2 branch.
- Does **not** include the unpushed local `main` commit `6bd7c91` "Extend booking hours and enforce daily limit": it changes live booking behaviour (hours to 22:00, daily limit) and is a separate owner decision. A variant including it is the local branch `release/marketing-only-on-main-plus-6bd7c91`.

## Not in it
Everything V2: no `/portal`, `/admin`, `/engineer`, `/schedule`, `/account`, `/pay`, no database client, no cron, no `vercel.json`.

## Environment variables (names only)
| Name | Purpose | Needed |
| --- | --- | --- |
| `BSCJ_AGENCY_PAGE=1` | publishes the B2B pages (build time) | for the B2B site |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_CALENDAR_ID` | availability and appointments (service account) | B2C booking |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | 30-minute holds, daily limit, rate limits, postcode cache | B2C booking |
| `RESEND_API_KEY`, `BOOKING_EMAIL_FROM`, `BOOKING_EMAIL_REPLY_TO` | confirmation email | B2C booking |
| `BOOKING_NOTIFICATION_EMAIL` | owner notification of each booking | B2C booking |
| `BSCJ_PORTAL_URL` | where Agency login leads | **leave unset**: page says access is by arrangement |

None of the existing B2C secrets can be removed. No database, auth, Stripe, Blob or cron variables belong on this project.

## Evidence (no live provider contacted)
- 794 unit tests, lint and typecheck clean, both build modes compile.
- `node test/support/marketing-only-check.mjs` (15 checks): availability for each product, postcode (covered, outside area, unknown, malformed), validation failures create no event and no email, a booking without a hold is refused, hold then book returns a reference, the fake calendar got one 45-minute event at the chosen time, the fake mailbox got one customer confirmation (price, reference, address, cancellation wording) and no stray recipient, a repeat submission creates nothing new, the slot is no longer offered, and no other host was contacted. Google Calendar, Redis, Resend and Postcodes.io are in-process fixtures. **This is not live-provider acceptance.**
- Flag off: B2B routes 404, homepage unchanged, 7 sitemap URLs. Flag on: 14.


## Terms (owner decision, 16 December 2026)
- BSCJ SOLUTIONS LTD (17513104) is the contracting business for **new** bookings. Payment, cancellation, liability and the 14-day right are unchanged: a line-by-line comparison of the rendered live and new `/terms` shows only the date, company name and number, registered office, the removed Gas Safe number and the cancellation-form address changed.
- **The version is the effective date.** `TERMS_VERSION` in `src/lib/booking/terms.ts` is `2026-12-16`, the day this was prepared. It must equal the day the release goes live: if publication is on another day, change that one constant (the page, archive banner, booking flow, calendar note and email all read it), rebuild, and re-run the tests. A test refuses a version earlier than the preparation date or not later than the one it replaced.
- **Existing bookings are untouched.** The accepted version is written into each booking's calendar event ("Terms accepted: vX") and confirmation email when the booking is made. Nothing here reads or rewrites those, and no data is migrated. A customer holding the old page open when the release goes live is asked to refresh and accept the new version; the old one is refused for new bookings.
- **Previous terms stay readable** at `/terms/2026-08-31`, linked from the current terms. Its text matches the live page word for word (checked) apart from a banner saying it is superseded; it is `noindex`, carries the historical company details hard-coded, and is not in the sitemap. It still reads prices and service wording from the shared constants, so if a price ever changes it would need freezing.

## Rollback target (verified from the GitHub deployment records written by the Vercel integration)
- Project `bscj-gas-website`, latest **Production** deployment: commit `ea3ccdd` ("Fix booking calendar month boundary"), deployment `6191698404`, successful, 31 August 2026 23:51 UTC, `bscj-gas-website-18a7a0b1p-tegjotsingh08.vercel.app` (behind Vercel login, so not publicly comparable).
- Live behaviour matches it (20:00 hours, "Gas Safe Register No", terms `2026-08-31`).
- **Limit of this evidence:** GitHub records only git-integration deployments. A command-line `vercel --prod`, a dashboard promotion or a rollback would not appear. **Confirmed by owner from Vercel screenshots (16 December 2026):** Current Production is Ready, branch `main`, commit `ea3ccdd`.
- Rollback: Vercel, Deployments, that deployment, Promote to Production (needs the deployment to be retained). Or revert the release commit on `main`. No database is involved, so nothing else has to be undone.

## B2C configuration preserved
- Environment variables live in the Vercel project and are not touched by a code deploy. Between `origin/main` and this branch the set of variable names the code reads differs only by `BSCJ_AGENCY_PAGE` and the optional `BSCJ_PORTAL_URL`. `lib/google`, `lib/kv`, `app/api`, availability, slots, booking config, `package.json`, the lockfile and `next.config.ts` are identical to `origin/main`. There is no `vercel.json`, so no cron or build override changes.
- Only addition needed in Vercel: `BSCJ_AGENCY_PAGE=1` (Production). Leave `BSCJ_PORTAL_URL` unset.

## Vercel configuration confirmed (owner screenshots, 16 December 2026)
- `www.bscj-solutions.com` points to Production; `bscj-solutions.com` has a 308 redirect to `www`. Vercel shows a DNS recommendation: **leave DNS unchanged.**
- Project variables (names and scopes): Google service account email, private key and calendar ID, Upstash URL and token, Resend key, booking sender and reply-to are all **Production and Preview**. `BOOKING_NOTIFICATION_EMAIL` has separate Production and Preview entries. No V2 secrets and no `BSCJ_AGENCY_PAGE` in the project list. Shared variables not inspected (only matters if one is linked to the project, which would also appear in the project list).
- **Preview uses the real Google calendar, Upstash and Resend.** No booking submission, slot hold (selecting a slot creates one), cancellation or email on Preview without approval. Preview checks are limited to loading pages and reading availability. This overrides the "walk the journey" step in the QR checklist above: do not select a slot on Preview.
- Remaining configuration (none done): add `BSCJ_AGENCY_PAGE=1` scoped to Preview and branch `release/marketing-only` before the push, so other Preview builds are unaffected. It is read at build time, so adding it later needs a rebuild. Production gets it only at a separately approved release, again before that build.

## Compatibility requirement: printed QR code opens `/book` (owner, 16 December 2026)
Business cards carry a QR code to `https://www.bscj-solutions.com/book`. It must keep working unchanged. This is a compatibility rule inside this release, not a new booking system.

**Rules:** `/book` keeps its path, needs no sign-in, never redirects to the B2B homepage, agency login or demo page, and the private landlord/homeowner booking journey is unchanged. "Book a certificate" stays visible on the homepage and in desktop and mobile navigation.

**Changes made for it:** the B2B header gained a desktop "Book a certificate" link (the mobile menu already had one) and the B2B homepage hero gained a "Book a certificate" button. `app/book`, the booking APIs and `next.config.ts` are unchanged from `origin/main` (one trust-wording line on the page aside). There is no `redirects()` entry for `/book`.

**Today's live behaviour (read-only GETs, 16 December 2026), the baseline to match after release:**
- `https://www.bscj-solutions.com/book` returns 200, no redirect.
- `https://bscj-solutions.com/book` and `http://www.bscj-solutions.com/book` return 308 to `https://www.bscj-solutions.com/book`.
- `https://www.bscj-solutions.com/book/` returns 308 to `/book`.
These domain redirects are set in Vercel, not in code, so a code deploy does not touch them.

**Checked locally on this branch (B2B flag on, no live provider):** `/book` and `/book?src=qr` return 200 with no redirect; `/book/` returns 308 to `/book`; the page is `index, follow` with canonical `/book`; homepage and About carry `/book` links; the desktop link is hidden below the large breakpoint and the mobile menu link is visible at 375px. The fixture-backed driver (`node test/support/marketing-only-check.mjs`, 15 of 15) covers the booking journey itself: availability, postcode, validation, hold, booking, one calendar event, one customer email, repeat submission, no outbound host. This is fake-provider evidence only. The page showed its availability-unavailable notice in the local run because no Google credentials are set; that is expected without them.

**Checklist for the Preview deployment, if approved:**
1. Open `<preview>/book` directly on a phone-sized screen: loads, no sign-in, no redirect.
2. Open `/book?src=qr` and `/book/`: land on the booking page.
3. Homepage: "Book a certificate" button visible; desktop header link visible; mobile menu entry visible.
4. Walk the journey up to the final confirmation step (service, date, postcode, details, terms) without submitting.

**Checklist after release, if approved:**
1. Repeat the live baseline above (four URLs) and compare.
2. Scan the printed QR code (or open its exact URL) on a phone on mobile data: lands on `/book`, availability loads.
3. A real test booking and cancellation remain a separate approval; none is made or implied here.

## Recorded for later: next separate booking fix
Local `main` commit `6bd7c91` (booking hours to 22:00, daily cap 8 to 10, cap counts customer bookings only instead of every busy diary entry, which also fixes the school-run entries using up capacity) is **not in this release**. It needs its own live acceptance because it reads the real calendar's events list.
