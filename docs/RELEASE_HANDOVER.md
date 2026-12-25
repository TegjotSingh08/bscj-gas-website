# Release handover

> **22 December 2026: read this first.** The pilot has been serving `f010415` on a 16-change database since
> 16 December 2026, so statements below that the deployed pilot is `f3d7c74` are out of date. The choice
> between going back and going forward is in `docs/PILOT_RECOVERY.md`. Current position of everything:
> `docs/SESSION_HANDOVER_2026-12-22.md`.

Written 5 October 2026 against the branch head recorded in
`docs/SESSION_CHECKPOINT.md`. **Nothing here has been pushed, deployed or
applied to any live database by the author.** Every step below is for the owner.

## 0a. Release of vacant-property access and the phone certificate editor (26 October 2026) — PROPOSAL, nothing executed

Scope (updated 13 December 2026, adds `0020_portfolio_import_links` and `0021_tenant_mobile_messaging`): migrations `0016_vacant_property_access`, `0017_invoice_payer_per_agency`,
`0018_monthly_agency_billing` and `0019_invoice_address_correction`, and the application range `f3d7c74..HEAD`. Payments,
automatic invoicing and reminders stay **off** (Stage A state unchanged; set nothing). Stage B
(real-email acceptance) and Stage C remain separate and pending.

**Also in this range (added 29 November 2026; owner to be aware before approving).**
- **Public legal identity changes on release:** the site, structured data and emails name BSCJ SOLUTIONS LTD (17513104,
  London registered office); the Gas Safe register number and business-level "registered" claims are removed in favour of
  "a Gas Safe registered engineer"; structured data no longer publishes an address. The terms version becomes
  `2026-11-29` and the privacy page's date changes. Confirm questions O4 (registration and insurance) first.
- **Invoices** are issued in the branded layout from then on. No invoice has been issued on the pilot, so none is
  redrawn. The layout itself needs no migration: its version lives inside the existing issuer snapshot.
- **Configuration step, after the build is live, before the first real invoice (owner, Admin → Business details):**
  trading name `BSCJ SOLUTIONS LTD`; other trading name `BSCJ Gas & Heating`; legal entity `BSCJ SOLUTIONS LTD`;
  company number `17513104`; address `Suite Ra01, 195–197 Wood Street` / `London` / `United Kingdom`; postcode `E17 3NU`;
  telephone and email as you want them printed; services line `Gas Safety Certificates (CP12)  |  Annual Boiler Service`;
  leave Gas Safe registration, tagline and qualifications empty unless confirmed; footer wording of your choice (required);
  payment terms and days to pay **only once confirmed** (issuing stays blocked until then); "how to pay" as below.
- **VAT (owner confirmed 30 November).** BSCJ SOLUTIONS LTD is not VAT registered. There is nothing to type: *Business
  details* shows "Not registered" when no `business.vat` setting exists, and no screen writes one. If it shows
  "Registered", stop and correct the stored setting before issuing. Do not describe prices as zero-rated.
- **Monthly agency billing is in this release** (added 1 December, `MONTHLY_AGENCY_BILLING.md`). Every agency starts
  on one invoice per job, so nothing changes until the office switches one on the agency page (which needs the agency
  to be the invoiced party and its agreement to 14-day terms). Do **not** enter 14 days as the *Billing* agency
  category terms: monthly invoices carry their own, and that category also covers landlord-paid jobs. *Billing →
  automatic invoicing* stays off. Before the first monthly invoice: payment instructions on *Business details*, the
  agency's billing address, and a read of the draft preview. Raise no invoice between migrating and the new build
  going live. After the release, send each monthly PDF yourself or tell the agency it is in the portal.
- **Invoice dates (11 December):** every invoice date follows the London calendar, and the printed issue date is recorded at issue.
  Nothing issued earlier is redrawn. The pilot has issued none.
- **Open appliance questions** at release: Q1 (N/A for safety devices and ventilation) and Q3 (checks that cannot be
  assessed on an uninspected appliance). Current acceptance of N/A is not a confirmed permission.
- **Payment destination (owner decision, 29 November).** Temporarily the previously supplied account. Type the three
  lines from `~/Projects/bscj-gas-website/private/payment-details.local.md` (on the owner's Mac, not in git) into *Business details → How to
  pay*, exactly: the account holder name must not be changed to BSCJ SOLUTIONS LTD, and the account is not to be
  described as company-owned or verified. Leave the per-category payment instructions on *Billing* empty, or they
  override this. Check the numbers against the bank app and read a draft preview before the first issue.
  **When the company Starling account exists,** replace the same three lines. Each invoice keeps the details frozen
  at its issue (tested), so unpaid invoices already sent still ask for the old account: keep it open until they are
  settled, or void and reissue them. No new deployment is needed to change it.
- **Appliance rules change on release (29 November).** See `B2B_COMPLETION.md` "Appliance rules". Unsubmitted drafts
  on the pilot will need any newly required answers before submission; submitted and released records are not
  rewritten. Engineers should reload any open record page after the deployment.
- **Not changed:** the engineer's certificate profile; certificates and invoices already issued.
- `BSCJ_EMAIL_MAX_SEND_ATTEMPTS` and `BSCJ_EMAIL_MAX_ACCEPTED` stay unset on the pilot.

**Range.** Deployed pilot is `f3d7c74` (= `origin/v2-compliance-platform`). Local branch is ahead by
the commits listed by `git log --oneline f3d7c74..HEAD`: records of Stage A (`3c845a8`, `cb41feb`,
`8ecbd21`), Stage B preparation (`dc2fa94`: recipient allowlist, inert while the variable is unset),
the agency renewals view (`8b7fd5e`), vacant access (`8f2259c`), the phone editor (`1d4fa83`) and the
follow-up fixes in the final commit. **Exactly six migrations are in the range: `0016`–`0021`** (0021 adds tenant text-message columns, additive and defaulted; 0020 adds `property_import_link`, `portfolio_import.source` and the agency's remembered mapping; additive, with a down file) (0017 adds one defaulted column
`agent_organisation.invoice_payer`; 0018 adds two defaulted columns, the table `invoice_job` with a backfill from
existing invoices, one index and two checks; 0019 adds one nullable column `job.invoice_address_correction`; all additive with down files). Re-derive before pushing:
`git diff --name-only f3d7c74..HEAD -- drizzle`.

**Migrations 0018 and 0019.** Old build on the migrated schema: safe, it names none of the new objects. New build on the
unmigrated schema: **not safe**. The backfill writes only to the new table. These records mention one unissued draft on
the pilot, which would receive one row there; confirm by looking. Once a monthly invoice exists, do
not roll back to a build without `0018` support or run its down file.

**Migration 0016 against the deployed schema (16 applied).** Additive only: two new enums, one new
table (`job_access`), three nullable-or-defaulted columns on `property`
(`occupancy_status NOT NULL DEFAULT 'unconfirmed'`, two nullable), and one new value on
`job_lifecycle_status` (`awaiting_scheduling`, placed before `scheduled`). No row is read or
rewritten; every existing property reads `unconfirmed`. Rehearsed in the integration suite on a database
staged to exactly 16 applied with real rows (only `0016` applies, no job row changes, the previous
build's insert still works) and 14→17 from the older baseline. No code orders or compares
`lifecycle_status`, so the enum position matters to nothing.

- **Old build on the migrated schema: safe.** It names none of the new objects. The new lifecycle
  value only ever appears on a row created by the *new* build.
- **New build on the unmigrated schema: not safe** (it selects `property.occupancy_status`). Migrate first.
- **`ALTER TYPE … ADD VALUE` runs inside the migration transaction.** Allowed on Postgres 12+, provided
  nothing in the same transaction uses the value (nothing does). Confirm the Neon project's Postgres
  version is 12 or later in the console before starting.
- **When new access jobs may begin:** only after the new build is live *and* the post-deploy checks pass.
  Until then nobody can create one (the old UI has no access section). **Do not create the first access
  job until you are content not to roll the application back**, see Rollback.

**Configuration (names only).** No new variable is *required*. `ACCESS_SECRET_KEY` is optional; unset,
the key-safe seal uses `AUTH_SECRET`. Decide now and do not change it later: changing it, or rotating
`AUTH_SECRET` while it is unset, makes stored key-safes unreadable (they are reported unreadable and
asked for again, never guessed). Recommendation: set `ACCESS_SECRET_KEY` (32+ random bytes) in the
Vercel Production environment **before** the first key-safe is saved, so a later `AUTH_SECRET` rotation
cannot wipe them. If neither is usable a key-safe is refused and nothing is stored. Unchanged and still
unset: `BSCJ_PAYMENTS_ENABLED`, every `STRIPE_*`, `BSCJ_PAYMENT_LINK_SECRET`, `BSCJ_STUB_PROVIDERS`,
`BSCJ_STRIPE_TEST_ACCEPTANCE`, `BSCJ_EMAIL_ALLOWED_RECIPIENTS` (until Stage B).

**Backup.** The Neon branch `pre-stage-a-2026-10-22` predates `0014`/`0015` and everything recorded on
the pilot since: **it is not a current restore point.** Before migrating, in the Neon console create a
new branch from the primary now (for example `pre-0016-2026-10-26`) or confirm the
point-in-time-restore window covers the release. Keep the old branch if the plan allows; delete neither
until the release is accepted.

**Sequence (after approval; owner or on request, one step at a time).**
1. Neon: new branch as above; confirm Postgres version; Vercel: set `ACCESS_SECRET_KEY` (Production) or
   consciously decide to leave it unset; confirm the payment/Stripe variables above are still absent.
2. `git fetch origin && git status -sb`: ahead only, clean; derive the range and the migration list again.
3. `BSCJ_PILOT=1 npm run db:status`: expect 16 applied, `0016`–`0021` NOT APPLIED, endpoint matches. Stop on any difference.
4. `BSCJ_PILOT=1 npm run db:migrate`, then `db:status`: expect 22 applied, 34 tables, "Up to date"; every agency reads `invoice_payer = 'landlord'` and `billing_cycle = 'per_job'` (nothing changes until the office sets one). **Then at once: `BSCJ_PILOT=1 npm run db:release-check -- --since <time you started step 4>`** (no invoicing or voiding in the office until step 6; see the section on the window below).
5. `git push origin v2-compliance-platform` (no force); wait for the Vercel build to be Ready.
6. `BSCJ_PILOT=1 npm run db:release-check` again (exit 0), then smoke (read-only; see below). Only then may an agency be told the feature exists.

**Private `ACCESS_SECRET_KEY` setup (owner; I do not generate, see or set it).** Decision made: a dedicated key, set before the first
key-safe record. The pilot has no `job_access` table until `0016` is applied, so no sealed record exists that this could orphan.
1. Vercel → pilot project → Settings → Environment Variables → search `ACCESS_SECRET_KEY`. **If it already exists for Production, stop and tell me; never overwrite.**
2. In a Terminal: `openssl rand -base64 32 | pbcopy` (copies without displaying; any string of 16+ characters is accepted, this gives about 44).
3. Add `ACCESS_SECRET_KEY`, scope **Production only**, paste, save, then clear the clipboard (copy any other text). Store the value only in the team password manager.
4. It reaches the application on the *next deployment*, so this happens before the release push. Never rotate it casually; rotation makes stored key-safes unreadable.
5. Do not set it in Preview or Development, and do not put it in `.env.pilot`, chat or a commit.

**Fresh restore point (owner, Neon console).** Pilot project → Branches → Create branch from the primary at the current time, named `pre-0016-<date>`;
confirm the project's Postgres version is 12+. The branch is copy-on-write and may count towards plan limits: check the plan page first
(a cost/limit uncertainty I cannot verify from here). Keep it and `pre-stage-a-2026-10-22` until the release is accepted. It is the better recovery than any down file.

**Post-deploy checks (nothing written).** `/`, `/admin/login`, `/schedule` → 200; webhook `POST` → 503;
admin Jobs → view *Access arranged* loads and is empty; admin `/admin/billing` still "payments not
configured", automation off (do not save); the specimen job still "1 waiting for review" (look, do not
Release); a property page in the agency portal shows "Is anyone living here?" (do not save). **Do not open
the phone editor on the real booking:** opening it on a job with no draft saves an empty draft
revision. Use a disposable job. From a signed-in browser, response headers: `X-Frame-Options: DENY` on
ordinary pages and `SAMEORIGIN` only on `/engineer/certificate…`.

**Rollback limits.** Before any access job exists: Instant Rollback to the previous Vercel deployment is
safe (old build + migrated schema). The enum value cannot be dropped (the down file says so) and the
down file removes `job_access`; a restore from the Neon branch is the better recovery. **After the first
access job exists, prefer fixing forward:** a job in `awaiting_scheduling` is unknown to the previous
build (its status label and queues have no such value; untested), and rolling back also loses the key-safe
details if the down file is run. If a rollback is unavoidable, first book those jobs through the office
so they leave `awaiting_scheduling`.

## 0. Controlled release plan (22 October 2026) — supersedes §2 and §3 where they differ

**Correction.** An earlier summary said to "set the live Stripe keys". **That is wrong for this
build.** `paymentsConfig` (`src/lib/payments/config.ts`) returns *not ready* for any `sk_live_…` /
`rk_live_…` key whatever else is set, and refuses anything that is not `sk_test_`/`rk_test_`
(and a webhook secret that is not `whsec_…`). Live collection needs a **reviewed code change** that
removes that refusal and its tests; no variable can turn it on. Nothing below does that.

The release is three separate stages. Do not merge them.

### Stage A — deploy with payment collection disabled

- **Migrations outstanding on the pilot: two**, `0014_document_returned_for_correction` and
  `0015_payments_and_billing_automation` (journal: 16 migrations, newest `0015`, `when`
  1791100000000). `npm run db:status` before: 16 on disk, 14 applied, `0014…` and `0015…` NOT
  APPLIED, "2 migration(s) outstanding"; after `npm run db:migrate`: 16 applied, "Up to date".
  (§2's "one migration" and §3's "15 on disk / 1 outstanding" are out of date.)
- **Order:** review range → run the gates → `db:status` (read-only) → optional Neon branch rehearsal
  → `npm run db:migrate` → `db:status` → push → smoke check. Migrate **before** the push: the new
  build names the new tables and columns; the old build ignores them.
- **Payments stay off by simply not setting anything.** `BSCJ_PAYMENTS_ENABLED` unset (or not `1`)
  means: no pay link anywhere, `/pay/<anything>` says online payment is not available, Checkout
  cannot start, invoice emails and PDFs are unchanged (paid "by the printed details"), and
  `/api/webhooks/stripe` answers `503`. **Do not create a Stripe webhook destination for the pilot.**
- **Defaults after migration:** `0015` adds five tables and one nullable column (`invoice.paid_via`)
  and rewrites nothing. Automatic invoicing is **off** for every category and has no terms until set
  in Admin → Billing; no reminder is scheduled; nothing is pre-filled. Do not switch automation on
  during this stage.
- **Variables for this stage:** none new. Leave `BSCJ_PAYMENTS_ENABLED`, `STRIPE_SECRET_KEY`,
  `STRIPE_WEBHOOK_SECRET`, `STRIPE_PAYMENT_METHOD_CONFIGURATION`, `BSCJ_PAYMENT_LINK_SECRET` unset. `BSCJ_STUB_PROVIDERS` and
  `BSCJ_STRIPE_TEST_ACCEPTANCE` are disposable-session switches and must never be set on the pilot.
- **Extra smoke checks (read-only, in addition to §4):** a bare `POST` to `/api/webhooks/stripe` answers
  **`503`** with the new build and payments off (the *old* build answers `404` — this is what proves the
  new build is live); `/pay/<anything>` answers `404` both before and after (payments off, no token can
  verify), so it proves nothing about the build; signed in as an administrator, `/admin/billing` renders
  and says online payment is not configured, with automatic invoicing off for both categories. The invoice
  list and the one existing draft are unchanged. Do not issue, email or mark anything.
- **Rollback: prefer forward recovery.** The previous build ignores the new tables and columns, so
  the safe first move is always to **redeploy the previous application and leave the schema as it is**,
  then fix forward. Do not hand-run a down file as a routine step.
- **Do not assume the new tables are empty just because collection is disabled.** Migration `0015`
  creates, and its down file drops, **five tables and one column**, and only some of that is payment
  history:
  - `payment`, `payment_attempt`, `provider_event` — card payments, Checkout attempts and stored Stripe
    events (empty until collection is ever enabled);
  - `billing_hold` — **also per-job holds that an administrator can place on automatic invoicing, and
    invoice-level holds**; usable with payments off;
  - `billing_attention` — **the attention list for invoicing problems** (jobs that could not be
    invoiced, etc.), written by automatic invoicing and by recovery, including when no card was ever
    taken;
  - `invoice.paid_via` — records which invoices were settled by card rather than by hand.
  Dropping them also discards the audit trail those rows give; invoices, PDFs, certificates and jobs
  are untouched, and the money itself stays in Stripe. `drizzle/down/0015_…down.sql` therefore needs
  its pre-checks (row counts for all five tables and `paid_via`) and an export first; if any holds or
  attention items exist, recreate or resolve them deliberately afterwards.
  `drizzle/down/0014_…down.sql` discards which documents were returned for correction and why.
  Order if both are ever needed: application first, then 0015, then 0014. **A Neon branch or
  point-in-time restore taken before migrating is the better recovery than a down file** once any real
  data exists, and it should be taken before `db:migrate`.

### Stage B — isolated real-email acceptance (controlled recipients; still no live money)

A **separate** deployment with its own **empty** database (not a branch of the pilot), no Google
Calendar credentials, Resend on a test/sandbox sender, and every customer record an address the owner
controls (`docs/PAYMENTS_SETUP.md` Plan B). It may use a **test** Stripe key and a webhook destination
created for *that* deployment's URL, with `BSCJ_PAYMENTS_ENABLED=1`, `STRIPE_SECRET_KEY` (test),
`STRIPE_WEBHOOK_SECRET`, `STRIPE_PAYMENT_METHOD_CONFIGURATION` (card-only, `docs/PAYMENTS_SETUP.md`),
`BSCJ_PAYMENT_LINK_SECRET`, `BSCJ_APP_ORIGIN`, `CRON_SECRET` and the document store. It proves: invoice email with pay link arriving, BSCJ receipt arriving, reminders, and the
absence of a Stripe receipt (Stripe Dashboard → customer email settings; owner check). It does not
make the pilot payable and says nothing about live Stripe.

**Payment-button 500 — resolved (22 October 2026).** *Cause (reproduced on a local production build):*
the pay pages sent `Referrer-Policy: no-referrer`; under that policy a browser sends `Origin: null` on a
native form POST (a tap before the page's JavaScript is ready, or JavaScript off), and Next's
server-action origin check refused it (`x-forwarded-host … does not match origin header … null`) with a
blank "Internal Server Error". Hydrated clicks use `fetch` and were unaffected, which is why the earlier
walk never failed. *Fix:* the pay layout now uses `same-origin` — still no referrer to Stripe or any other
site (verified: `document.referrer` was empty on Stripe's page) — and the native POST carries its real
origin. *Verified on a rebuilt production build:* native form POST → redirected to Stripe; normal JS click →
redirected to Stripe; before the fix the same native POST gave the 500. Regression guard:
`src/app/pay/layout.test.ts`. The earlier dev-server reproduction was the same cause. Post-deployment
(Stage B): repeat both submissions once on the isolated deployment.

### Stage C — live Stripe activation: separate, explicit, later

Only on the owner's written go-ahead, after `docs/PAYMENTS_SETUP.md` §7: incorporated company details
on *Business details*; the VAT position re-confirmed (not registered as at 30 November 2026), and bank
details, payment terms and invoice wording supplied by BSCJ; Stripe business verification completed by the company; separate live key,
live webhook destination and live signing secret; a **reviewed commit** removing the live-key refusal;
then one small real payment, refunded and reconciled by hand. **None of that is started or implied by
this release.**

## 1. What to review, and against what

The branch tracks `origin/v2-compliance-platform`. **Derive the range from the
upstream, not from an old baseline:**

```bash
git fetch origin
git log --oneline origin/v2-compliance-platform..HEAD   # the unpushed work
git diff --stat origin/v2-compliance-platform..HEAD
```

At the time of writing that is 49 commits, with **one new migration**,
`0014_document_returned_for_correction` (see §2). Nothing else under `drizzle/`
changed. Whether the *deployed* pilot is at the upstream tip
is the owner's to confirm from the hosting dashboard (the deployment's commit
SHA); the older `da189bb` named in `docs/acceptance/README.md` is history, and
`origin/v2-compliance-platform` already contains it. If the deployed SHA is
older than the upstream tip, review `git log <deployed-sha>..HEAD` as well —
that range may include migrations (`git diff --name-only <deployed-sha>..HEAD -- drizzle`).

## 2. Migrations and configuration

> **Updated 12 October 2026: there are now two unapplied migrations — `0014` and
> `0015`.** Against the pilot at 14 applied, `npm run db:status` prints
> `Migrations on disk : 16`, `Migrations applied : 14`, `0014…` and `0015…`
> `NOT APPLIED`, and "2 migration(s) outstanding"; after `npm run db:migrate`,
> 16 applied and "Up to date". `0015` (payments and billing automation) is
> additive: five new tables and one nullable column, documented in
> `docs/PAYMENTS_AND_BILLING.md`. New *optional* configuration for online payment
> is in `.env.example` and `docs/PAYMENTS_SETUP.md`; without it nothing changes.
> Table counts after both: 31 tables, 22 enums (26 before).

- **One migration: `0014_document_returned_for_correction`.** Three **nullable**
  columns on `document` (`returned_at`, `returned_by`, `return_reason`), one
  foreign key and one check that keeps a return's time and reason together. No
  table, no default, no existing row read or rewritten; every existing document
  reads as "not returned". Files: `drizzle/0014_document_returned_for_correction.sql`,
  the reversal in `drizzle/down/`, journal entry `when` = `1791000000000`
  (strictly after 0013's `1790900000000`; `npm run db:journal` checks it).
- **Apply it before the push.** The new build selects `document.returned_at`; the
  old build never looks at it, so migrating first is safe in both directions and
  pushing first is not.
- **Why no `certificate_return` table.** A document is returned at most once and
  every fact is about that row, and whether a return is *open* is derivable
  (a returned document with no later certificate document for the job). A second
  table would hold the same facts twice.
- **Tested upgrade.** `test/integration/migration-upgrade.test.ts` stages a
  database as the pilot is (14 applied, documents and a submitted draft present),
  runs the owner's `npm run db:migrate`, and checks one migration applied, no
  earlier row rewritten, a repeat run is a no-op, the check constraint refuses a
  return without its reason, and the down file removes only the three columns.
- Migration state is owner-reported as 14 applied (through `0013`). Against this
  branch that reads 15 on disk, 14 applied, only 0014 outstanding; confirm with
  `npm run db:status` before and after (read-only). (`db:status` uses the Neon
  driver, so its output was derived from the script, not run on the disposable
  database.)
- **Configuration: no new variables.** `BSCJ_STUB_PROVIDERS` is a disposable
  browser-session switch only; it must never be set on the pilot or any live
  environment (the harness refuses production, and the stub itself refuses to
  load under `NODE_ENV=production`).
- Dependency added earlier in this work: `saxes` (XLSX parsing). `npm ci`
  installs it from the lockfile.

## 3. Deployment order

1. Review the range above, including `drizzle/0014_document_returned_for_correction.sql`.
2. `npm ci && npm test && npm run typecheck && npm run lint && npm run build &&
   npm run test:integration` locally (all green at the time of writing).
3. `npm run db:status` against the **pilot** (read-only). With 0014 on disk and
   not applied it prints `Migrations on disk : 15` and `Migrations applied : 14`,
   lists `0014_document_returned_for_correction  NOT APPLIED` (all earlier ones
   `applied`) and ends `1 migration(s) outstanding. Next: npm run db:migrate`;
   26 tables, 22 enums. **It is not "14 of 14"** — that was true before 0014 was
   added to the repository. Confirm the target really is the pilot.
4. Optional, recommended: branch the Neon database and run step 5 on the branch
   first (`drizzle/README.md`).
5. `npm run db:migrate` against the pilot. It checks the journal first and prints
   a one-line "Journal : 15 migrations, ordered, newest 0014…". It is silent on
   success otherwise, so run `npm run db:status` again: expect `Migrations on disk : 15`,
   `Migrations applied : 15`, every entry `applied`, 26 tables, 22 enums and
   `Up to date. Nothing to apply.`
6. Push (this deploys).
7. Run the read-only smoke check below. **Do not run `docs/DEMO_SCRIPT.md` on
   the pilot**, and do not press Return or Release on the specimen.
8. Walk `docs/FUNCTIONAL_ACCEPTANCE.md` §B in the disposable environment (can be
   done before step 3).

**Rolling back.** Application first (redeploy the previous build — it ignores the
new columns), then, only if you must, `drizzle/down/0014_…down.sql` by hand
(read its header: it discards which documents were returned and why, nothing else).

## 4. Post-deployment smoke check — read-only

Do **not** upload, release, send or invoice anything. In particular the pilot's
pending specimen `TEST-NOT-VALID-ACCEPTANCE-02OCT2026` must stay unreleased.

- The deployment's commit SHA equals the pushed head.
- `/admin/login`, `/portal/login`, `/schedule` and `/` load. A wrong reference
  at `/schedule` gives the generic "could not find an appointment" message.
- Sign in as an administrator: `/admin/jobs` lists jobs; open the specimen's job
  and confirm it still shows *1 waiting for review* — **look, do not click
  Release or Open-then-Release**. `/admin/reconcile` and `/admin/due` render.
- Sign in as a pilot agency user: `/portal/portfolio` renders; open a property
  and confirm the tenant section shows **Correct this tenant's details** and
  **Change tenant (someone new has moved in)** (do not save either).
- `/portal/portfolio/import` shows the upload form first, with the guide
  collapsed below it (do not upload).
- `/admin/organisations/<agency>` shows "How their spreadsheet is read".
- The specimen's job now also shows **Something is wrong — send it back to the
  engineer** under the document; **look, do not press it**. A job already in
  progress shows no appointment controls.

Anything that needs a write — the full journey, release, invoice, delivery —
belongs in the disposable environment: `BSCJ_STUB_PROVIDERS=1 npm run
browser:session`, then `docs/DEMO_SCRIPT.md`. "Accepted by the email provider"
in that environment means the **stub** accepted it; it is not evidence of real
inbox delivery.

## 5. Behaviour change to know about

Replacing a tenant no longer moves any job. Work already booked stays with the
tenant it was raised for; its messages wait (named `tenant_replaced`), the old
tenant's self-service door closes, and the agency gives each job over
deliberately from the job page. An import that changes a property's tenant is a
replacement for the same reason (the import preview already says it ends the
current tenancy). To correct the *same* person's email, use **Correct this
tenant's details** on the property.

## 6. Behaviour changes in this range (6 October)

- **The office can arrange and cancel appointments** from the admin job page
  (book, move, cancel the appointment, cancel the job). Same availability, hold,
  daily cap and deadline rules as a tenant. Moving an allocated job takes the
  engineer off it. Nothing is sent about a cancellation unless the office ticks the cancellation email. Refused for work under
  way, finished work, a replaced tenant (until the agency gives the job over), and
  cancelling with a live invoice.
- **A submitted record is no longer editable by the engineer** (stale tab, second
  device) until the office **returns it for correction**. A draft that the old
  behaviour had left "un-submitted with its document still pending" now reads as
  submitted; the office can return it.
- **Return for correction** (pending documents only): original kept, draft
  reopened with signatures cleared, fresh signing and admin review required,
  return and release serialised on the job row.


## The window between migrate and deploy (replaces the earlier "ten minutes and tell the office" note)

**What is actually at risk.** After `db:migrate` and before the new build takes traffic, the **old build** (`f3d7c74`) is still
serving and still writing, and the schema is the new one. Evidence, all reproducible: `test/integration/release-transition.test.ts`
runs the old build's column lists against the fully migrated schema, and `migration-upgrade.test.ts` stages 16 applied → 22.

- **Nothing the old build writes is rejected.** Every migration in 0016–0021 is additive: new columns are nullable or defaulted
  (`tenancy.message_channel` 'email', `invoice.revision` 0, `agent_organisation.invoice_payer` 'landlord' and `billing_cycle`
  'per_job', `property.occupancy_status` 'unconfirmed', `outbound_email.channel` 'email'), new tables are unreferenced, new
  check constraints are satisfied by those defaults, and the one new enum value (`awaiting_scheduling`) is never written by the old build.
- **The only background write path is the 15-minute outbox cron** (`/api/cron/outbox`, the only entry in `vercel.json`). The
  old worker sends email rows exactly as before; no new-build row kinds exist yet, and no tenancy is on `sms` until someone sets it.
- **What the old build can leave behind that the new build treats as wrong** (found by `npm run db:release-check`):
  1. **A live invoice for a job with no `invoice_job` claim.** The old build raises invoices but knows nothing of claims. Until repaired, a
     *monthly* invoice could include that job again. (The per-job unique index on `primary_job_id` still stops a second per-job invoice.)
     Repair is migration 0018's own idempotent backfill: `npm run db:release-check -- --repair-claims`.
  2. **An invoice voided despite a payment.** The old build has no paid-void guard. Reported, never auto-repaired: a person decides.
  3. **Anything written in the window at all:** counts of invoices, jobs, properties and tenancies since a timestamp (`--since`) to eyeball.
  Properties, tenancies, jobs and bookings written by the old build are valid under the new schema as they are.

**The smallest workable prevention, in order of strength:**
1. **Do not use the office portal for invoicing or voiding between the two steps** (migrate → deploy Ready). Bookings, certificates
   and email by the old build are safe. This is the only human rule, and it covers the only two incompatible write paths; the check
   below makes a breach visible rather than relying on memory.
2. Run `BSCJ_PILOT=1 npm run db:release-check` **immediately after migrating and again after the new build is Ready**. Exit status 1 means something
   needs a person. Zero means nothing incompatible was left. (The check is read-only unless `--repair-claims` is given.)
3. **Do not set any agency to monthly billing, and do not set `SMS_ENABLED`, until the second check is clean.** Both are off by default; the
   check prints how many agencies are monthly.
4. Not recommended: a code-level maintenance switch. It would be new code on the old build's side of the window, which does not exist yet; the
   migrate → promote gap (one command, then waiting for Vercel's Ready) is minutes, and the check detects what a switch would prevent.

**Rollback limits (stated plainly).** Reversing the *application* alone (promoting `f3d7c74` again) is safe **until** the new build has created
data the old build cannot read: a job in `awaiting_scheduling`, a vacant-property record or key-safe data, a monthly invoice, import links, or a
tenancy on text messages. After any of those exist, the old build would show an unknown lifecycle status or ignore the new records; do not roll the application back without reading them. Reversing a
*migration* uses `drizzle/down/*.down.sql` in reverse order and loses what each file's header names (0021: tenants' channel choices and text delivery
statuses; 0020: import links; 0018: monthly-claim rows; 0016: vacant-access records); restore from the pre-release Neon branch if in doubt. A
Neon restore branch taken before migrating is the only complete rollback of data and is **not** undoable by the application. Nothing in this section has been run.
