# Stage B plan — isolated real-email acceptance (Stripe sandbox, controlled recipients)

Prepared 23 October 2026. **Nothing here has been created, deployed or sent.** Stage B proves *delivery* (queuing is
already proven). It never touches the pilot, live Stripe, the real calendar or real customers. Live payment activation
is Stage C and is separate.

## THE ONE APPROVAL STILL NEEDED (revised 18 November 2026, after the agency-details, phone-invoice and scheduling work) — nothing is created until you say yes to this exact text

Reply with this sentence, edited if anything is wrong: *"Approved: create the five Stage B resources listed in STAGE_B_PLAN.md, with at most 12 delivered emails and 24 send attempts, all to tegjotsingh@hotmail.com; I accept possible small usage charges on my existing Vercel, Neon, Resend and Stripe accounts, up to a ceiling of £5 in total, and I have set the spend limits listed there; delete everything at the end."* (Change the ceiling if you prefer. It is a **stop-and-delete threshold**, not a guarantee; see "What can and cannot be capped".)

**Resources (all new, all deleted at the end)**

| Resource | Why it is needed |
| --- | --- |
| Neon project `bscj-stage-b` | An empty database filled only with fictional data, so nothing real or from the pilot can be touched; takes all 18 migrations |
| Vercel project `bscj-stage-b` + Blob store | The deployed build (email links, webhooks and the 15-minute cron only run on a deployed production build) and somewhere to keep issued PDFs |
| Resend key `stage-b-acceptance` (sending only) | Real delivery to the one inbox; revoked at the end |
| Stripe sandbox webhook destination | Real sandbox payment, receipt and reminder suppression |
| Git branch `stage-b-acceptance` | What the Stage B project deploys; you push it, the pilot branch is not moved |

**Costs: "no new subscription" is not the same as "no additional usage charges".** Nothing here needs a new plan or seat, and I expect no new fixed fee. Usage charges are still possible on the plans you already have: Vercel usage beyond the Pro credit, Neon compute and storage if the account is on a paid plan, Resend only beyond its quota. For a database and site used for a few hours with a dozen emails, I expect **pennies, not pounds** — but I cannot see your plans or usage, so that is an expectation, not a fact. Stripe sandbox: I could not verify from official pages whether any charge applies. Nothing recurring remains after cleanup.

**Account information that must be checked before anything is created (you, in each console; none is a secret)**
1. Vercel: your plan, how much of the monthly credit is already used, and whether **Spend Management** is on for the team with a budget and the "pause projects at the limit" option.
2. Neon: whether the account is on Free or a paid plan (a paid plan meters compute and storage); and for the new project, scale-to-zero left on and the autoscaling maximum at the smallest size.
3. Resend: Free or Pro, and the current daily and monthly quota.
4. Stripe: that the sandbox's webhook-destination count is below its limit.

**What can and cannot be capped (no £0 hard cap is promised)**
- *Enforced in code, tested:* at most **24 provider send attempts** and **12 accepted deliveries** (`BSCJ_EMAIL_MAX_SEND_ATTEMPTS=24`, `BSCJ_EMAIL_MAX_DELIVERED=12`; counted from the database before each attempt, so they hold across restarts and instances; unreadable values fail closed to zero; over budget, a message stays queued and nothing is attempted); and **one permitted recipient** (below).
- *Enforced by the provider, if the plan is a free one:* Resend's own quota; Neon Free's own limits. A paid plan has no such stop.
- *Soft only:* Vercel Spend Management (a team-wide budget with an optional pause; it reacts to usage that has already happened, and is not per project) and Neon paid-plan usage. I cannot enforce these from code. The protection is a tiny footprint, a same-day run, and the ceiling above as a stop-and-delete rule: if any console shows more than £2 of new usage, I stop and delete.
- **Deleting a resource stops future use. It does not erase charges already incurred**, and a usage line may appear on the next invoice after deletion.

**How the recipient restriction and the send budget are enforced**
- Every email, whatever its kind and whether first send or retry, passes the one transport function (`deliver` in `src/lib/email/send.ts`). With `BSCJ_EMAIL_ALLOWED_RECIPIENTS=tegjotsingh@hotmail.com` (exact match; unset allows all, set-but-empty allows none), any other recipient is refused before any request is made and is not retried. Unit, wiring and outbox integration tests cover it. B7 re-proves it on the deployment.
- The attempt and delivery budgets sit in the outbox's claim step (`src/lib/notifications/outbox.ts` with `src/lib/email/send-budget.ts`), before an attempt is spent. Tests: unit (`send-budget.test.ts`) and four integration cases in `outbox-recovery.test.ts` (spent budget stops attempts without failing the row; raising it releases the row; zero and unreadable values attempt nothing; unset behaves as before).
- Data: the database holds only fictional records, and the fixture seed refuses unless the inbox is the only allowlist entry. Provider: the sending-only key is revoked afterwards.

**Calendar dependency.** Not needed for the email, invoice and payment journeys below, and the Stage B project sets no Google or Redis variable. A tenant's invitation email is delivered, but its link opens the "cannot load available times" error state there, so **Stage B does not prove scheduling**. Scheduling acceptance is a separate arrangement (see `B2B_COMPLETION.md`, "Scheduling acceptance"); a real calendar is not connected in this approval.

**Acceptance journeys (exact; every email goes to the one inbox)**

| # | Journey | Emails |
| --- | --- | --- |
| B1 | Landlord-paid invoice A (agency on the default) issued from the office, queued to the payer, delivered | 1 |
| B8 | Agency-paid invoice B: office saves the agency's billing details once, sets "invoice this agency itself", agency books a job, office raises the invoice (draft already carries the saved address), issues it, queues it to the payer record; the delivered PDF names the agency and its address | 1 |
| B2 | A's pay link opens the right sandbox Checkout, card-only, right number and amount | 0 |
| B3 | One verified sandbox payment on A produces exactly one receipt | 1 |
| B4 | Unpaid agency-paid B receives its reminder | 1 |
| B5 | Paid A and held C get no reminder; B does | 0 |
| B6 | The pay form works on the deployed build with and without JavaScript | 0 |
| B7 | A message to a non-listed address is refused with no provider request, not retried | 0 |
| B9 | An agency invitation to the inbox is delivered; the link sets a password (chosen privately by you) and signs in | 1 |
| B10 | A password reset from the sign-in page is delivered and works | 1 |
| B11 | A tenant scheduling invitation (job booked by the agency for a tenant whose email is the inbox) is delivered; its link is opened and the missing-calendar state is observed, not counted as scheduling | 1 |
| B12 | A fictional certificate PDF (the existing TEST-NOT-VALID document) is uploaded, reviewed, released and emailed to the chosen recipient | 1 |

Expected: **8 delivered**, 4 spare for a re-run, 12 maximum; 24 attempts allow retries and the one refused B7 attempt. Completing the fixture jobs directly in the database is fixture setup for the invoice tests and is not evidence that completion, assignment or scheduling work.

**Isolation.** Stage B has its own empty database, project, Blob store, key and webhook. The pilot's database, project, Preview variables, branch, customers and the real booking are never touched; no live Stripe, Google, Redis or `BSCJ_PILOT*` value is set; live payments are off.

**Cleanup (same day) and what remains afterwards.** Delete the Vercel project and Blob store, the Neon project, the Stripe webhook destination and the git branch; revoke the Resend key; confirm in each console that nothing remains. Remaining afterwards: any usage already billed, Resend's sent-message log for 12 emails at most, and Stripe sandbox event history. No resource, subscription or key.

**Your steps, in one batch (never paste a secret into chat; enter each in the provider's own screen or in the git-ignored `.env.stageb`)**
1. Check the four account items above and set Vercel Spend Management and Neon's smallest autoscaling.
2. Create the Neon project `bscj-stage-b` (empty). Put its two connection strings in `.env.stageb`.
3. Create the Vercel project `bscj-stage-b` (Production branch `stage-b-acceptance`), attach a Blob store, and set the variables listed in "Exact commit and environment variable names" plus `BSCJ_EMAIL_MAX_SEND_ATTEMPTS=24` and `BSCJ_EMAIL_MAX_DELIVERED=12`.
4. Create the Resend key `stage-b-acceptance` (sending only) and the Stripe sandbox webhook destination; paste each secret only into Vercel.
5. Confirm the pilot project's Preview environment has no database or email variable, then push `stage-b-acceptance`.
6. Run `admin:create` for the Stage B admin yourself (password entered privately).
I then do the migration, fixture and acceptance, with you signing in where a password is needed.

## Concrete approval proposal (5 November 2026) — SUPERSEDED by the revised approval above; NOTHING CREATED OR SENT; this is not approval

**Recorded:** the sole test recipient is `tegjotsingh@hotmail.com` (owner-selected). It would be the only entry in `BSCJ_EMAIL_ALLOWED_RECIPIENTS` and the only deliverable address in the fixture. Scope and spend below still need explicit approval; a generic "yes" is not approval.

**Create (all new, all deleted at the end):** Neon project `bscj-stage-b` (empty database, 18 migrations through `0017`); Vercel project `bscj-stage-b` (Production branch `stage-b-acceptance`) with one Blob store; Resend API key `stage-b-acceptance` (sending only); one Stripe sandbox webhook destination; git branch `stage-b-acceptance` from current HEAD, pushed by the owner.
**Reuse (no new resource):** the existing Vercel team, Resend account and verified `bscj-solutions.com`, the Stripe sandbox and its card-only payment-method configuration. Nothing from the pilot (no connection string, no data, no Preview-environment variable) is reused.

**What the run proves:** B1 invoice email delivered; B2 its link opens the correct sandbox Checkout; B3 one verified payment produces exactly one delivered receipt; B4 an unpaid invoice gets its reminder; B5 payment or a hold suppresses reminders; B6 the pay form works on the deployed build with and without JavaScript; B7 a non-listed recipient is refused with no provider request; **B8 an agency-paid invoice** (payer is the fictional agency, frozen payer and billing address on the attached PDF) is delivered alongside a landlord-default one; **B9** an agency invitation, **B10** a password reset, **B11** a tenant scheduling invitation and **B12** a certificate email are each delivered once.

**Email budget (all to the one inbox):** at most **12 delivered messages** (2 invoice emails, 1 receipt, 1 reminder, 1 invitation, 1 reset, 1 tenant invitation, 1 certificate, and 4 spare for a re-run of a failed step) and at most **24 provider send attempts including retries**. B7 sends nothing. If either number would be exceeded the run stops and reports. Resend's free-plan limits (below) are far above this.

**Isolation:** empty Stage B database filled only by the fictional fixture; the pilot Vercel project and database are never touched; the recipient guard refuses any other address before a request leaves; Google, Redis, live-Stripe and `BSCJ_PILOT*` variables are not set; staff and agency log-in addresses stay `@example.invalid`.

**Cleanup (same day as acceptance):** delete the Vercel project and Blob store, the Neon project, the Stripe webhook destination and the `stage-b-acceptance` branch; revoke the Resend key; confirm in each console that nothing remains.

**Costs and limits — verified from official pages on 5 November 2026 (search snippets; confirm in each console before creating anything):**
- Vercel: Pro is [$20/month including one deploying seat and $20 of usage credit](https://vercel.com/docs/plans/pro-plan); Blob has no fixed allowance on Pro and is usage-priced ($0.023/GB storage, $0.40 per million simple operations, $5.00 per million advanced operations) per [Vercel pricing](https://vercel.com/docs/pricing); [cron jobs are included in all plans](https://vercel.com/docs/cron-jobs/usage-and-pricing), each run billed as a function invocation, up to 100 per project at once-per-minute minimum. A second project adds no seat fee; its usage draws on the same credit.
- Neon: the [pricing page](https://neon.com/pricing) and [Free-plan FAQ](https://neon.com/faqs/free-plan-limits-and-quotas) list Free as $0 with 100 projects, 100 CU-hours and 1 GB per project; an older [blog post](https://neon.com/blog/10x-projects-on-free-plan) says 10 projects, so confirm the current figures. Paid usage is $0.106 per CU-hour and $0.35 per GB-month.
- Resend: [Free is 3,000 emails/month, 100/day](https://resend.com/docs/knowledge-base/account-quotas-and-limits) with 3 verified domains; [Pro is $20/month](https://resend.com/pricing).
- Stripe: a sandbox exists in [Stripe's docs](https://docs.stripe.com/webhooks) with a 16-destination webhook cap (per-mode not stated); **I could not verify from official pages whether any sandbox charge applies**, and I will not assume none.
- **Cannot verify from here:** which plan the Neon account is on, how much of the Vercel credit is already used, whether the Resend account is on Free or Pro, any account-specific allowance. Expected new fixed fee: none; this is an expectation, not a verified fact.

## Update 4 November 2026 — minimum proposal (still nothing created)

- **Branch from current HEAD** (it contains the recipient guard); the Stage B database therefore takes **18** migrations (through `0017`), not 16 or 17.
  The fixture seed creates only fictional data and needs no access rows.
- **Minimum set, five resources:** Neon project `bscj-stage-b` (empty); Vercel project `bscj-stage-b` (Production branch `stage-b-acceptance`) with a Blob
  store; a sending-only Resend key `stage-b-acceptance`; a Stripe **sandbox** webhook destination; branch `stage-b-acceptance` pushed by the owner.
  Nothing from the pilot is reused or copied; no Google, Redis or live-Stripe variable is set.
- **Costs: not verified from here.** Prices on the vendors' pages change and were not fetched. To confirm before creating anything: the Vercel team's
  billing page (a second project on the existing Pro team and usage of a 15-minute cron), Neon's plan limits (project count; a second project may be free
  or metered), the Blob quota on the plan, Resend's current free-tier limits (about ten messages are sent), and Stripe sandbox (no charge). Expectation: no
  new fixed fee; delete the Neon project, Vercel project and Blob store, revoke the Resend key and remove the webhook destination at teardown.
- **Recipient restriction:** one approved inbox only; `BSCJ_EMAIL_ALLOWED_RECIPIENTS` set to exactly that address (exact match, unset blocks nothing, set-but-empty
  blocks everyone); the fixture seed refuses unless it is the only allowlist entry. B7 proves a non-listed address is refused with no provider request.
- **Configuration names (values private):** as listed below under "Exact commit and environment variable names".
- **Still needed from the owner, together:** the recipient inbox and explicit authorisation to create the five resources.

## What Stage B must prove (acceptance)

| # | Claim | Evidence |
| --- | --- | --- |
| B1 | An invoice email reaches the controlled inbox | Message in the inbox + Resend delivered event + `outbound_email.state = sent` |
| B2 | Its pay link opens the intended sandbox Checkout, card-only | Checkout session bound to `pmc_1UTBjk…`, `payment_method_types: ["card"]`, correct invoice number and £ |
| B3 | A verified payment produces **one delivered** BSCJ receipt | One Stripe-delivered `checkout.session.completed` → one `payment` row → one `invoice-receipt` row `sent` → one email in the inbox |
| B4 | An unpaid fictional invoice receives its configured reminder | `invoice-reminder` row `sent`, one email |
| B5 | Payment or a hold suppresses reminders | Same sweep: paid invoice A and held invoice C get **no** reminder row; unpaid B does |
| B6 | Pay button works on the deployed build with and without JavaScript | Native form POST and normal click both reach Stripe (the `no-referrer` defect was fixed in `f3d7c74`) |
| B7 | The recipient guard holds | A message to a non-listed address is refused with `recipient_not_allowed`, no provider request, not retried |
| B8–B12 | Agency-paid invoice; agency invitation; password reset; tenant invitation (missing-calendar state noted); certificate email | See the journey table in the revised approval above |

## Targets (all new; nothing shared with the pilot)

| Piece | Stage B resource | Notes |
| --- | --- | --- |
| Code | Branch **`stage-b-acceptance`**, created from the commit that contains the recipient guard; the owner pushes it (GitHub Desktop) | The pilot's production branch (`v2-compliance-platform`) is **not** moved, so the pilot is not redeployed. |
| Hosting | New Vercel project `bscj-stage-b`, same repo, **Production branch = `stage-b-acceptance`** | Cron runs only on a project's *production* deployment, so it must be its own project (`vercel.json` already has `*/15 * * * *`; needs Pro, which the account has). Use its production alias `bscj-stage-b.vercel.app` (public), because Stripe and cron cannot pass Vercel's deployment protection. |
| Database | New **empty** Neon project `bscj-stage-b` — **not** a branch of the pilot (a branch would copy pilot customers) | Migrated with the sealed loader: `BSCJ_PILOT=1 BSCJ_PILOT_ENV_FILE=.env.stageb`. |
| Documents | New Vercel Blob store attached to the Stage B project | Issued-invoice PDFs need a store; the local store refuses in production. |
| Email | Existing Resend account and verified `bscj-solutions.com`; a **new sending-only API key** `stage-b-acceptance`; sender `BSCJ Stage B <stage-b@bscj-solutions.com>` | Subject lines identical to production; the sender name makes the origin obvious. |
| Stripe | Existing **sandbox** only; a new webhook destination for the Stage B URL; existing card-only configuration `pmc_1UTBjkHs00eddlWaZfp7Oj09` | Test key only; the live-key refusal is untouched. |
| Recipient | **One** approved inbox, supplied by the owner | Single address keeps the guard exact. |

**Expected cost: no new fixed fee**, to be confirmed on each billing page before creating anything. Vercel: a second project on the
existing Pro team (usage, not a seat; 15-minute cron and a few requests are negligible). Neon: a second project is free on the Free
plan if the account's project limit allows, otherwise metered at trivial volume. Blob: within the plan's included quota. Resend: the
free tier covers far more than the ~10 messages Stage B sends. Stripe sandbox: free. Delete the Neon project, Blob store and Vercel
project when Stage B is accepted.

## How recipients are restricted — three independent layers

1. **Technical guard (new, `src/lib/email/recipient-guard.ts`):** when `BSCJ_EMAIL_ALLOWED_RECIPIENTS` is set, the single transport
   function every message passes through refuses any recipient not on the list *before any request to Resend*, and the outbox marks it
   `failed: recipient_not_allowed` at once (no retries). It covers invitations, invoices, receipts, reminders, password resets and
   internal alerts, first send or queued retry. Exact addresses only (no wildcard, no domain); set-but-empty blocks everyone; unset (the
   pilot) is unchanged. Tests: unit, `deliver` wiring, and an outbox integration test.
2. **Data:** the Stage B database is empty and filled only by the fixture below, with `BSCJ_FIXTURE_RECIPIENT` as the only deliverable
   customer/agency address; the seed refuses unless that address is the *only* allowlist entry, the target host is named explicitly, and
   it is not the pilot endpoint (read from `.env.pilot`). Staff and agency log-in addresses stay `@example.invalid`.
3. **Provider:** the Resend key is a separate, sending-only key for this project; revoke it when finished.

B7 is proved on the deployment by queuing a message to a non-listed fictional address (the admin "Email the invoice" form on an invoice
whose payer address is `@example.invalid`) and observing `recipient_not_allowed` with **no** Resend request in Resend's log.

## Unrelated providers stay off

Variables **not set** in the Stage B project: `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_CALENDAR_ID` (no calendar
reads or writes), `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (rate limiting falls back to in-memory), `BSCJ_STUB_PROVIDERS`,
`BSCJ_STRIPE_TEST_ACCEPTANCE`, `BSCJ_PILOT*`, `BOOKING_NOTIFICATION_EMAIL` (or, if wanted, the approved address). No booking, tenant
scheduling or calendar flow is exercised; jobs come from the fixture.

## Exact commit and environment variable names (Stage B project, Production; values entered privately in Vercel)

Commit: the head of `stage-b-acceptance` — **the commit that adds the recipient guard and this plan** (stated exactly in the setup
message; Stage B is not deployed from `f3d7c74`, which lacks the guard).

Set: `DATABASE_URL`, `DATABASE_URL_UNPOOLED` (Stage B Neon), `AUTH_SECRET`, `SCHEDULING_TOKEN_SECRET`, `CRON_SECRET`, `BSCJ_APP_ORIGIN`
(`https://bscj-stage-b.vercel.app`), `RESEND_API_KEY`, `BOOKING_EMAIL_FROM`, `BOOKING_EMAIL_REPLY_TO`, `BSCJ_EMAIL_ALLOWED_RECIPIENTS`
(exactly the approved address), `BSCJ_EMAIL_MAX_SEND_ATTEMPTS` (24), `BSCJ_EMAIL_MAX_DELIVERED` (12), `BLOB_READ_WRITE_TOKEN` (injected when the Blob store is attached), `BSCJ_PAYMENTS_ENABLED=1`,
`STRIPE_SECRET_KEY` (**test** key), `STRIPE_WEBHOOK_SECRET` (from the Stage B destination), `STRIPE_PAYMENT_METHOD_CONFIGURATION`
(`pmc_1UTBjkHs00eddlWaZfp7Oj09`, not a secret), `BSCJ_PAYMENT_LINK_SECRET` (32+ random characters). `.env.stageb` (git-ignored, for
the sealed migrate/seed/admin commands) holds `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `BSCJ_PILOT_ENDPOINT`.

## Webhooks and scheduled work, without touching the pilot

- **Webhook:** Stripe Dashboard (sandbox) → Developers → Webhooks → add destination `https://bscj-stage-b.vercel.app/api/webhooks/stripe`,
  the nine events listed in `docs/PAYMENTS_SETUP.md` §4. Real Stripe deliveries, not replays.
- **Scheduled processing:** the 15-minute Vercel cron on the Stage B production deployment (billing maintenance, then outbox drain);
  acceptance steps allow up to 15 minutes per sweep. If the owner prefers speed, `GET /api/cron/outbox` with `Authorization: Bearer
  $CRON_SECRET` drains immediately; the secret stays private to the owner.
- The pilot has no webhook destination and no payment variables, so nothing here can reach it.

## Sequence

1. **Owner (approvals + private setup):** approve the resources and recipient; create Neon project, Vercel project (+ Blob), Resend key,
   Stripe destination; set the variables above; push `stage-b-acceptance`. Before pushing, confirm the **pilot** Vercel project's
   *Preview* environment has no `DATABASE_URL`/`RESEND_API_KEY` (a new branch can create a Preview deployment on the pilot project).
2. **Me:** with `.env.stageb`, `BSCJ_PILOT=1 BSCJ_PILOT_ENV_FILE=.env.stageb npm run db:status`, then `db:migrate` (16 migrations), then
   the fixture (`BSCJ_ALLOW_FIXTURE_SEED=1 BSCJ_FIXTURE_RECIPIENT=… BSCJ_EMAIL_ALLOWED_RECIPIENTS=… BSCJ_STAGE_B_DATABASE_HOST=…`),
   after the owner creates the admin (`admin:create`, password entered privately).
3. **Owner signs in as admin** in the browser pane (I never ask for passwords): Business details (fictional), Billing → reminders only
   (offsets `0`, due days `0`; automatic invoicing stays **off**); raise and issue three invoices from the three completed fixture jobs
   (A, B, C); place a hold on C's job. Queue the invoice email for A and B to the payer.
4. **Acceptance:** B1–B7 as in the table; one sweep must produce a reminder for B only.
5. **Teardown:** delete the Stage B Vercel project, Neon project and Blob store; revoke the Resend key; remove the Stripe destination.

## What I need from you to proceed

1. The **one approved recipient address** (not a secret; it appears in the allowlist and the fixture).
2. Approval to create the five resources above (expected no new fixed fee; confirm on their billing pages).
3. Approval to create branch `stage-b-acceptance` locally for you to push, and your answer on the pilot Preview-environment check.
4. Private setup only: connection strings, `RESEND_API_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `CRON_SECRET`, `AUTH_SECRET`,
   `SCHEDULING_TOKEN_SECRET`, `BSCJ_PAYMENT_LINK_SECRET` go into Vercel/`.env.stageb` yourself, never into chat.
