# Release handover

Written 5 October 2026 against the branch head recorded in
`docs/SESSION_CHECKPOINT.md`. **Nothing here has been pushed, deployed or
applied to any live database by the author.** Every step below is for the owner.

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
on *Business details*; VAT status, bank details/payment terms and invoice wording supplied by BSCJ
(none is assumed here); Stripe business verification completed by the company; separate live key,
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
  engineer off it. Nothing is sent about a cancellation. Refused for work under
  way, finished work, a replaced tenant (until the agency gives the job over), and
  cancelling with a live invoice.
- **A submitted record is no longer editable by the engineer** (stale tab, second
  device) until the office **returns it for correction**. A draft that the old
  behaviour had left "un-submitted with its document still pending" now reads as
  submitted; the office can return it.
- **Return for correction** (pending documents only): original kept, draft
  reopened with signatures cleared, fresh signing and admin review required,
  return and release serialised on the job row.
