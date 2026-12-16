# B2B website repositioning: assessment, preview and release checklist

15 December 2026. Branch `v2-compliance-platform`. **Nothing has been deployed, no DNS changed, no live data touched.** The separate BSCJ acquisition repository was not opened.

## 1. Architecture assessment

One Next.js application serves everything. Public pages sit in `src/app/(site)`; the private areas are `/portal` (agency), `/engineer`, `/admin` (office), `/schedule` (tenants) and `/pay`. Postgres (Drizzle, migrations 0001 to 0021) is the operational record; Google Calendar is availability only; Resend sends email; Stripe handles payments, all switched off by default.

| Area | Implemented | Demonstrated | Live-verified |
| --- | --- | --- | --- |
| Public V1 site and self-booking | Yes | Yes | Yes (pilot) |
| Agency portal (portfolio, import, renewals, jobs, invoices) | Yes | Locally, fictional data | Pilot accounts only |
| Engineer portal (phone certificate record) | Yes | Locally | One pilot submission |
| Admin portal (allocation, certificate review/release, invoices, billing) | Yes | Locally | Partly on the pilot |
| Tenant self-scheduling | Yes | Locally | First journey seen 21 Sep |
| Email delivery, sandbox payment, calendar/Redis holds, SMS | Built | **Stubs only** | **No** (Stage B proposed, not run) |
| Online card payment, monthly invoice emailing | Built or partly built | Stub / sandbox | **No**; launch workflow is manual PDF |

Authentication: Auth.js credentials, scrypt hashes, role in the database. `middleware.ts` is only a cookie-presence gate; **every private page and action re-checks a verified session, role and organisation**. Agency data is scoped by organisation in the data layer (integration tests cover rival-agency refusal). Accounts are opened by BSCJ and each user sets a password from an emailed link; `/account/forgot` handles recovery; there is no open registration.

## 2. What changed in this branch

A single switch, `BSCJ_AGENCY_PAGE=1`, publishes the B2B site. **With it absent the public site is exactly the existing private-customer site** (checked: homepage unchanged, seven sitemap URLs, new routes answer 404). It is read at build time, so the homepage, navigation and pages always agree; turning it on is the variable plus a redeploy.

When on:

- B2B homepage with the line "Your entire property portfolio. One gas safety solution."
- `/letting-agents` (existing URL, now the estate-agency page, indexable and in the sitemap), `/portfolio-management`, `/how-it-works`, `/gas-safety-and-boiler-servicing`, `/landlords-and-homeowners`, `/about` (B2B version), `/commercial-enquiries`, `/request-a-demo`, `/agency-login`.
- Header: Agency login and Request a demo always visible; mobile menu keeps "Book a certificate" for individuals. `/book`, `/gas-safety-certificate-wolverhampton`, `/contact`, `/privacy`, `/terms` and all URLs are unchanged, so organic booking and SEO are preserved.
- Real portal screenshots (`public/demo/`) from the demonstration environment, each captioned "Demonstration data", fictional agency.
- Entity wording (revised): BSCJ Gas & Heating is the service brand; BSCJ SOLUTIONS LTD operates the platform and customer relationship. No other business is named publicly, and no registration or insurance is attributed to BSCJ SOLUTIONS LTD. Delivery line: "We coordinate your gas safety inspections and boiler servicing, with work carried out by Gas Safe registered engineers."
- No testimonials, customers, portfolio sizes, savings or agency prices. Not-yet-available items (online payment, monthly invoicing, self-registration, automatic tenant reminders) are listed on `/portfolio-management`.
- Demonstration request is a prefilled `mailto:` plus phone and WhatsApp. No form, so no new data collection, backend or privacy surface.

Revised 15 December: the public marketing guard test is restored without exceptions. **Flag for you:** `/terms` and `/privacy` still do not name the provider; if contract wording ever needs the actual provider identified, that is a separate, deliberate change. Engineer profiles, certificates and internal records are untouched.

## 3. Portal access: recommendation

Keep the portal at `/portal` on the existing domain for now. One origin means one session cookie, the existing origin validation and email links already work, and the middleware gate already covers it. A `portal.` subdomain is worth doing later (cleaner separation, cookie scoping, easier WAF rules), but it needs DNS, `BSCJ_APP_ORIGIN`, cookie domain and email-link changes, and a re-test of sign-in and set-password flows. It is not a launch blocker.

- Agencies: "Agency login" in the header and `/agency-login` lead to `/portal/login`, which is `noindex`.
- Engineers and office staff use `/admin/login`. It is deliberately **not linked** from the public site; staff bookmark it. This avoids advertising a privileged entry point.
- No localhost, test credentials or demo data are exposed. The demo banner only appears when `BSCJ_DISPOSABLE_DB=1`.

## 4. Preview

```bash
BSCJ_AGENCY_PAGE=1 npm run build && BSCJ_AGENCY_PAGE=1 npx next start -p 3055
```

Open http://localhost:3055. For a shareable preview, set `BSCJ_AGENCY_PAGE=1` on a Vercel **Preview** environment only (not Production) and deploy a branch preview. Do that only when you approve it.

## 5. First-pass checklist (superseded by sections 6 to 10 below; kept for history)

**Website**
- [ ] You review the preview and approve wording.
- [ ] Solicitor review of terms (open since August).
- [ ] Confirm what BSCJ may say about Gas Safe, insurance and ICO registration for the company (none are confirmed for BSCJ SOLUTIONS LTD; the site makes no such claim).
- [ ] Set `BSCJ_AGENCY_PAGE=1` on Production and redeploy.
- [ ] Submit the updated sitemap to Search Console; check redirects and canonicals.

**V2 portal, before onboarding a real agency**
- [ ] Neon restore point; apply migrations through 0021 with `npm run db:release-check` then `db:migrate` (`docs/RELEASE_HANDOVER.md`).
- [ ] Confirm Vercel environment variables, origin (`BSCJ_APP_ORIGIN`) and deployed commit.
- [ ] Stage B acceptance: real email delivery to a controlled inbox, calendar and Redis against test resources. Stub success is **not** evidence of delivery.
- [ ] Live payment stays off (`BSCJ_PAYMENTS_ENABLED` unset) until a company account and Stage C are approved; sandbox success is not live payment.
- [ ] Single-job payment terms (not supplied) and company bank account.
- [ ] Agency pricing agreed per agency; configured in BSCJ, not published.
- [ ] Create admin and engineer accounts; configure each agency's import profile from its real export; open the agency account and test password set and recovery.
- [ ] Owner decisions still open: CP12 renewal policy, landlord address required or not, phone-only tenants, two appliance-policy questions.

**Not decided by this work:** deployment, DNS, migration of live data, sending any email or text.

Wording note: portal functionality is described as "Available to demonstrate" (shown locally with fictional data). There is no evidence of real customer use on the marketing pages, and none is claimed.


---

# Release route (second pass, 15 December 2026)

Nothing deployed, migrated, paid for or sent. Evidence is the existing release documents plus local runs.

## 6. Can the marketing pages be published on their own?

**Yes, but not by the publication flag alone, and not by simply merging.** What the repository shows:

- There are **two Vercel projects**: the V1 site (production branch `main`, the domain) and the V2 pilot at `bscj-v2-pilot.vercel.app` (production branch `v2-compliance-platform`, its own Neon database). `docs/V2_CURRENT_STATE.md` says V2 is not on the live site and `main` is untouched. The B2B pages exist **only on the V2 branch**, so `main` cannot show them without taking this branch's code, including the November legal-identity change.
- `BSCJ_AGENCY_PAGE` publishes marketing pages only. `/portal`, `/admin`, `/engineer`, `/schedule`, `/account`, `/pay` and the webhook and cron APIs are in the same build wherever it is deployed. I tested a build with no database: those login and tenant pages render (nothing private is reachable, but they are not "inaccessible"), and Agency login would lead to a form that cannot sign anyone in.
- **Fix made locally:** `BSCJ_MARKETING_ONLY=1` (set at build, like the publication flag) rewrites every private path to a 404. Tested in a real build: `/portal`, `/admin`, `/engineer`, `/schedule`, `/account`, `/pay`, cron, webhook and auth routes all 404; `/`, `/book`, `/api/availability` and `/agency-login` stay 200. `/api/portal/*` still returns a bare 401 from the existing middleware, which discloses nothing. Absent by default, so the pilot and local development are unchanged. Unit tests cover it.
- **Agency login destination:** `BSCJ_PORTAL_URL` (bare https origin only; anything else is ignored) sends the button and "forgotten password" link to the host that actually runs the portal. On a marketing-only build with no portal URL the page says access is by arrangement (phone and email) instead of linking to a 404. On a full deployment it stays the relative `/portal/login`. Tested.
- **B2C booking** should not need a database (read from code, not exercised end to end here): the booking route treats "no database" as a handled state (`not_configured`) and still completes the calendar booking and confirmation email. It needs the V1 variables (Google Calendar, Redis, Resend, Postcodes) and nothing V2.
- **Contact details:** every demo, enquiry and header link uses `business.ts` (07494 949648, `tel:+447494949648`, `wa.me/447494949648`, `hello@bscj-solutions.com`). Checked in the built HTML. No message was sent. The demo screenshots are static images; no demo environment is linked or exposed.

**Shortest safe route:** a Vercel project whose production branch is this branch (or `main` after merging it) with `BSCJ_AGENCY_PAGE=1`, `BSCJ_MARKETING_ONLY=1`, the V1 booking variables, and **no** `DATABASE_URL`, `AUTH_SECRET`, Stripe or Blob variables. Then the deployment contains no path to V2 data even if a rewrite were mistaken. `vercel.json` schedules `/api/cron/outbox` every 15 minutes; on this build it 404s harmlessly, but remove or ignore the cron on that project.

## 7. Blockers: publishing the public marketing website

| # | Blocker | Next action | Who |
| --- | --- | --- | --- |
| M1 | Which Vercel project and branch serve the domain today is not readable from the repository (handover docs say never deployed as of August) | Tell me, or check Vercel: project name, production branch, whether the domain is attached | **You** |
| M2 | Choose the route in section 6 (merge to `main` into the V1 project, or point a project at this branch) | Pick one; I can prepare the merge locally without pushing | **You decide**, then me |
| M3 | Environment variables on that project: the V1 booking set, `BSCJ_AGENCY_PAGE=1`, `BSCJ_MARKETING_ONLY=1`, optionally `BSCJ_PORTAL_URL`; no database or secrets for V2 | I can list exact names from `.env.example`; setting them is yours | **You** |
| M4 | The release also changes the public legal identity (BSCJ SOLUTIONS LTD, no Gas Safe number, terms version `2026-11-29`). Basis: your 29 November decision; the handover asks you to confirm O4 (registration and insurance) first | Confirm what may be said about registration and insurance for the company. The B2B pages claim neither; the old V1 About page says "fully insured" and is not shown in B2B mode, but is unverified | **You** |
| M5 | Terms and privacy review. **Recommendation, not a code requirement:** the terms were written from primary sources but never reviewed by a solicitor (`CONSUMER_RIGHTS.md` §12). Basis: consumer-contract exposure on the B2C booking | Your call whether to launch before review | **You** |
| M6 | Post-deploy smoke test of B2C booking (real calendar entry, confirmation email) and of the 404s above | I can write the checklist; the booking involves a real calendar and email, so you run or approve it | You |
| M7 | Domain and DNS | Not touched; only on your instruction | **You** |

Nothing else blocks publication: tests, lint, typecheck and both build modes pass, and the wording is approved.

## 8. Blockers: accepting real agencies and processing their jobs through V2

| # | Blocker | Basis | Next action | Who |
| --- | --- | --- | --- | --- |
| V1 | Migrations: the pilot database had 14 applied when last recorded (5 to 23 October; you may have applied more since) (through `0013`); `0014` to `0021` are outstanding, additive only | Mandatory: new code fails on an unmigrated database | Neon restore point, `db:release-check`, then `db:migrate` per `RELEASE_HANDOVER.md` | **You** (live database) |
| V2 | Pilot environment variables: `DATABASE_URL`, `AUTH_SECRET`, `ACCESS_SECRET_KEY`, `BSCJ_APP_ORIGIN`, email, and none of the payment variables | Mandatory: credentials and import envelopes fail closed without them | Read them in Vercel and tell me which are missing | **You** |
| V3 | Real email acceptance (Stage B) has not been run | Mandatory for onboarding: invitations, password setting and certificate emails all depend on delivery; stub success is not evidence | Section 9 | **You approve**; I run |
| V4 | Business details typed into Admin: names, company number, address, how to pay (temporary account, exact holder name preserved, not described as company-owned) | Mandatory before the first invoice | Enter from `private/payment-details.local.md`; read a draft preview | **You** |
| V5 | Single-job payment terms not supplied | Per-job invoice issue stays blocked without them. Does **not** block an agency on monthly billing (14 days from issue) | Give the wording and days, or put every first agency on monthly billing | **You** |
| V6 | Agency pricing not agreed | Mandatory per agency: tiering exists and holds no figures | Agree prices; I configure | **You** |
| V7 | First agency's identity and real export unconfirmed | Needed to configure its import profile | Name the agency and send an export | **You** |
| V8 | Admin and engineer accounts, engineer certificate profile | Mandatory | `npm run admin:create` run by you; profile entered in Admin | **You** |
| V9 | Live tenant scheduling against the real calendar and Redis (V2 paths only simulated; V1 booking was verified live in August) | Needed if tenants or the office book appointments | Stage B part B, smallest set (section 9) | **You approve**; I run |
| V10 | Engineer's answers on two appliance questions (Q1, Q3) | **Internal recommendation:** the built default stands and works; the basis is that these are fields on a legal gas safety record, so the engineer should confirm them before real records | Engineer answers | **You / engineer** |
| V11 | ICO data-protection registration for the company (not confirmed) | **Not asserted as mandatory by me.** V2 holds tenant and landlord personal data, and most UK organisations that process personal data must register and pay a fee unless exempt; please confirm your position | Check with the ICO self-assessment | **You** |

Not blockers: online card payment (off by design; invoices say how to pay; live payment is Stage C), SMS (off by default), monthly invoice emailing (manual PDF is the workflow), VAT (not registered, nothing to configure), a portal subdomain (recommended later, not needed).

## 9. Stage B: what actually happened

- **Completed, on a disposable database with fictional data:** one Stripe **test-mode** card payment through the app on 22 October 2026 (`docs/acceptance/stripe-sandbox-2026-10-22-card-only-final.md`): one checkout session, one webhook processed, invoice `BSCJ-001000` marked paid. The receipt email was **queued, not delivered**.
- **Not done:** no Stage B resources (Neon project, Vercel project, Resend key, webhook destination) are recorded as created, no real email was sent, no approval of `STAGE_B_PLAN.md` is recorded (`SESSION_CHECKPOINT.md`: "waiting on recipient and authorisation"). The sandbox payment says nothing about live payment or inbox delivery. Calendar and Redis for V2 paths, SMS and the pilot's own database remain unverified.
- **Smallest next run (needs your approval, nothing assumed granted):** Stage B part A reduced to email only: one controlled recipient inbox you name, a throwaway Neon database, the existing 12-send cap, journeys B1 to B12 (invitation, password set, reset, certificate and invoice email). Then part B only if tenants will self-schedule: one empty test calendar and one free Redis database, one occupied and one vacant booking.

## 10. Recommendation and what I need from you

1. **Publish the marketing site first and separately.** Use the marketing-only build in section 6. It carries no V2 data path, keeps B2C booking, and gives you a credible link for the agency emails. Needs M1 to M3; M4 confirmed first.
2. **Keep V2 on the pilot** until V1 to V11 are done; demonstrate from the demo environment (`docs/DEMO_PACK.md`), which is local and never exposed.
3. Agency login on the public site: until a portal host exists, leave `BSCJ_PORTAL_URL` unset so the page says access is by arrangement. Do not point it at the `vercel.app` pilot address: invitations and cookies are tied to that origin and it is not a business-branded host.

**Decisions and access needed:** (a) M1 facts and the M2 route; (b) your confirmation on registration and insurance wording (M4) and whether to wait for the terms review (M5); (c) permission for me to prepare the merge locally (no push); (d) later, for V3: the one test inbox and approval to create Stage B resources; (e) V5 payment terms and V11 ICO position.

---

# Marketing-only release preparation (third pass, 16 December 2026)

**This section supersedes sections 6 to 10 where they differ.** Nothing was pushed, deployed, migrated, paid for or sent. The only live systems touched were two read-only checks: public GET requests to the two public hostnames, and a read-only transaction against the pilot database (counts only, rolled back, no values printed).

## 11. Verified facts versus assumptions

| Fact | Status | Evidence |
| --- | --- | --- |
| `www.bscj-solutions.com` is live on Vercel and serves **V1**: terms version `2026-08-31` naming Supreme Gas Ltd, "Gas Safe Register No" visible, opening hours "10:00 – 20:00", and `/portal/login`, `/admin/login`, `/schedule`, `/letting-agents` all 404 | **Verified** (public GET, 16 Dec) | This corrects section 6 and `PROJECT_HANDOFF.md`, which said the domain was not pointed anywhere |
| The live site matches `origin/main` (`ea3ccdd`), not local `main` (`6bd7c91`, hours 22:00, unpushed) | **Inferred** from the visible hours and wording | Which exact commit Vercel built is not readable here |
| `bscj-v2-pilot.vercel.app` serves an older V2 build (terms `2026-08-31`) with `/portal/login`, `/admin/login` and `/schedule` reachable | **Verified** (public GET) | |
| GitHub heads: `main` = `ea3ccdd`, `v2-compliance-platform` = `f3d7c74` | **Verified** (`git ls-remote`) | |
| Which Vercel project and production branch serve each hostname | **Not verifiable here** (no Vercel CLI, no `.vercel` link). Documented by the owner in `STAGE_A_RELEASE_PLAN.md`: pilot project's production branch is `v2-compliance-platform`, `main` is the separate V1 site | Exact check: Vercel dashboard, Domains tab for each project |
| Pilot migrations: **16 of 22 applied** (`0000` to `0015`); `0016` to `0021` not applied | **Verified** (`BSCJ_PILOT=1 npm run db:status`, read-only; endpoint matched the pinned pilot). The earlier "14" was the 23 October state before `0014` and `0015` were applied; "16" is the 13 December handover's expectation and is now confirmed | Nothing was migrated |

## 12. Existing accounts and configuration (counts only, read-only)

- **Present on the pilot:** 1 admin, 2 engineers, 1 agency owner (all with passwords set), 1 agency, 1 engineer certificate profile. **Nothing to create or reset; nothing was touched.** Whose profile it is was not read.
- **Genuinely missing:** `business_setting` is **empty**, so no business details, payment instructions or terms are configured. The first invoice is blocked until they are entered. This is the V4 item below.
- **Not readable from here (Vercel):** which environment variables exist. Names only, for you to compare: `DATABASE_URL`, `AUTH_SECRET`, `ACCESS_SECRET_KEY`, `BSCJ_APP_ORIGIN`, `SCHEDULING_TOKEN_SECRET`, `RESEND_API_KEY`, `BOOKING_EMAIL_FROM`, `CRON_SECRET`, the Google and Upstash set, and a document store. No secret was read or rotated.
- **Pilot origin:** the runbook says invitation and reset links use `BSCJ_APP_ORIGIN`, configured to the pilot's own `vercel.app` host. A provider default domain is therefore not an authentication failure by itself; what has to be true is that an invitation link opens on the host the user will actually sign in on. That is owner-reported, not verified: open one real link and read its host (`PILOT_RUNBOOK.md` section 2B.4).

## 13. B2C booking in the marketing-only build

`node test/support/marketing-only-check.mjs` starts the real application and drives the real routes with Google Calendar, Redis, Resend and Postcodes.io replaced by in-process fixtures; any other outbound host is refused and recorded. All data is fictional and every address ends `.invalid`. 15 checks pass, on **both** the V2 branch in marketing-only mode and the release branch:

availability for all three products; unknown product refused; postcode covered, outside area, unknown and malformed; nine validation failures (terms, email, phone, postcode, name, address confirmation, honeypot, appliance count, slot, and the 14-day early-performance rule) each refused with **no calendar event and no email**; a booking without a valid hold refused; hold then book returns a reference; the fake calendar holds exactly one 45-minute event at the chosen time; the fake mailbox holds exactly one customer confirmation showing £45, the reference, the address and cancellation wording, with no stray recipient; browser-supplied price and duration ignored; a repeat submission creates nothing new; the booked slot is no longer offered; no other host contacted. A database URL was deliberately set to an unreachable host and never contacted.

**This is evidence about the code and the calls it makes. It is not live-provider acceptance.** Still needed once deployed: one real booking against the real calendar and email (see M6).

## 14. Marketing-only boundary

Static route inventory of the V2 branch (every `route.ts`, page and `"use server"` file, mapped to its URL): the only route handlers outside the blocked prefixes are the five B2C APIs (`/api/book`, `/api/availability`, `/api/hold`, `/api/hold/release`, `/api/address/postcode`); all 17 server-action files live under blocked prefixes. Gaps found and fixed on the V2 branch: `/portal`, `/admin` and `/engineer` redirected to a sign-in page before the rewrite (now a direct 404 from the middleware under the switch), and the one database connection point now returns "no database" under the switch even if `DATABASE_URL` is set, so the B2C booking route cannot reach V2 data. Tested live: 28 private GET paths and 16 POST targets (server actions, auth, webhooks, cron) all refused; public pages and booking APIs 200.

## 15. Release route: use a separate branch from `origin/main`

Building from the V2 branch would work (section 6) but ships the whole V2 codebase, and the B2C booking code there has diverged substantially from what is live (about 2,000 lines in `lib/booking`, `lib/google`, `lib/kv`, `api/book`), with V2 persistence added. A release from `origin/main` is smaller and keeps the live B2C code unchanged.

**Local branch `release/marketing-only`** (worktree `../bscj-release-marketing`, one commit `303030f` on `origin/main`, 34 files): the B2B pages and screenshots, the header, footer, homepage, About and sitemap switches, and the small legal-identity change you decided on 29 November (BSCJ SOLUTIONS LTD, company number, London registered office, no Gas Safe number, "a Gas Safe registered engineer", terms `2026-11-29`). No portal, admin, engineer, tenant, payment, database or cron code. 794 tests, lint, typecheck and both build modes pass; flag off leaves the homepage and 7-URL sitemap unchanged, flag on publishes 14. Details and variable names are in `docs/MARKETING_RELEASE.md` on that branch.

**Not included by default:** local `main` commit `6bd7c91` (booking hours to 22:00, daily limit), unpushed and not live. It is a separate decision; a variant including it exists as the local branch `release/marketing-only-on-main-plus-6bd7c91`.

**Needs your decision on the terms change:** the live terms (`2026-08-31`) name Supreme Gas Ltd as the contracting business. The release replaces them with the `2026-11-29` text naming BSCJ SOLUTIONS LTD, and customers booking from then on accept that version. It has not had a solicitor's review (M5).

## 16. Settled decisions held

Public marketing uses BSCJ's identity and does not name Supreme Gas Ltd (guard test restored and extended; B2B files must not contain the name, a register number or a credential). VAT not registered. Temporary payment account approved, holder name preserved, not entered anywhere. Monthly agency terms 14 days after issue. Single-job terms unresolved. Agency login destination left unset (page says access is by arrangement).

## 17. Remaining marketing-release blockers

1. **Your approval to publish** and your choice between pushing `release/marketing-only` to `main` (replaces the live V1 build) or a separate Vercel project.
2. **Terms change** (section 15): confirm you want `2026-11-29` live, and whether to wait for the solicitor review.
3. **`BSCJ_AGENCY_PAGE=1` on the production project**, then a rebuild. The existing B2C variables stay as they are.
4. **Post-deploy smoke test** with one real booking and its cancellation (needs your go-ahead: it touches the real calendar and sends a real email).
5. Decide whether `6bd7c91` ships now or later.

## 18. V2 acceptance list, in priority order (separate from the above)

1. Apply migrations `0016` to `0021` to the pilot (Neon restore point first, `db:release-check`, then `db:migrate`): mandatory, new code fails without them.
2. Enter Business details in Admin (nothing is configured): names, company number, address, how to pay (temporary account, exact holder name), footer wording. Issuing stays blocked until then.
3. Confirm Vercel variables on the pilot (names in section 12) and that an invitation link opens on the pilot host.
4. Stage B email acceptance: one named inbox, throwaway database, existing 12-send cap. Without it nothing proves invitations and certificate emails arrive.
5. Single-job payment terms, or onboard the first agency on monthly billing (14 days from issue).
6. Agency pricing agreed, first agency named, its real export obtained, import profile configured.
7. Live tenant and office scheduling against the real calendar and Redis (Stage B part B).
8. Engineer's two appliance answers (internal recommendation: a gas safety record is a legal document).
9. ICO position (not asserted as mandatory by me).
10. Later: portal host decision, online card payment (Stage C), SMS.

---

# Release decisions recorded (16 December 2026)

Approved: release from `origin/main` via `release/marketing-only`; BSCJ SOLUTIONS LTD as contracting business for new bookings; identity changes and removal of the misattributed Gas Safe number; payment, cancellation and liability wording unchanged. `6bd7c91` stays out and is the **next separate booking fix** (needs its own live calendar acceptance). Terms re-stamping, the archived previous terms, the rollback target (`ea3ccdd`, from GitHub deployment records) and B2C configuration preservation are recorded in `docs/MARKETING_RELEASE.md` on `release/marketing-only`. Not authorised yet: deployment, DNS, V2 migration, real test booking.

Found while checking deployments: the GitHub deployment records show the V1 Vercel project (`bscj-gas-website`) also built the V2 branch as **Preview** deployments (to 22 October). They are behind Vercel login from outside, but check that project's Preview environment variables carry no database or V2 secrets, and that pushing `release/marketing-only` will create only a Preview there.

## Compatibility: printed QR code to `/book` (16 December 2026)
Business cards open `https://www.bscj-solutions.com/book`. `/book` must keep its path, need no sign-in and never redirect to B2B pages; the private-customer journey is unchanged. The B2B header now has a desktop "Book a certificate" link and the homepage hero a matching button (mobile menu already had one). Full requirement, live baseline and pre/post-release checks are in `docs/MARKETING_RELEASE.md` on `release/marketing-only`. Fixture-backed driver still 15/15. No booking was made and no message sent.
