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
