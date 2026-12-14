# Stage B plan — isolated real-email acceptance (Stripe sandbox, controlled recipients)

Prepared 23 October 2026. **Nothing here has been created, deployed or sent.** Stage B proves *delivery* (queuing is
already proven). It never touches the pilot, live Stripe, the real calendar or real customers. Live payment activation
is Stage C and is separate.

## REVISED 13 DECEMBER 2026 — the current acceptance proposal (supersedes the approval text below where they differ)

Updated for the code at the current HEAD and migrations 0016–0021. **Nothing is created, deployed, paid for or sent.** Email is
unchanged: only `tegjotsingh@hotmail.com`, at most **24 provider requests and 12 accepted sends**. Text messages are a *separate,
second* approval, below; the email test inbox is not permission to send a text.

**A. Email, sandbox payment, monthly billing and portfolio updates (resources as in the table below: Neon `bscj-stage-b`, Vercel
`bscj-stage-b` + Blob, Resend key, Stripe sandbox webhook; no push, deployed by command line).** Migrations applied: all 22.

Added journeys, all fictional data, **no email** (so the 12-send budget is unchanged):

| # | Journey | Proves |
| --- | --- | --- |
| B18 | Portfolio: upload a fictional export, confirm the column meanings and a source name, import; upload the identical file again | Nothing duplicated, nothing repeated, mapping remembered, on the deployed build |
| B19 | A second export: one phone corrected, one tenant replaced, one new property, one row missing, one blank cell; approve the safe changes together | Old/new values, history page, missing row leaves the property alone, blank keeps the value |
| B20 | Edit a landlord by hand, then upload the older export | The newer manual edit survives |
| B21 | Try to void an invoice that has a recorded payment (UI, and the same request made directly) | Refused; nothing changes; payment history intact |
| B22 | Run `npm run db:release-check` against Stage B after migrating | The check works on real Neon |
Existing: B1–B12 (email, sandbox payment, reminders, invitations, certificate) and B13–B17 (monthly billing, **by manual PDF**).

**Monthly agency invoices are NOT emailed by the app.** The launch workflow is: the office issues the monthly invoice, downloads the
PDF, and **sends it by hand** (from the office mailbox), or the agency downloads it from its portal. The app does not record a hand send; the office page shows "Sent by the app: no". Payment is recorded by hand. No automated
monthly emailing is built.

**B. Real Calendar and Redis (a separate, later, smallest set; not part of A).** One dedicated empty Google test calendar and a new
service account limited to that calendar; one free Upstash Redis database; one occupied and one vacant booking taken through book,
move and cancel, checking the calendar entries and the 30-minute holds; then delete the calendar, the service account's key and the Redis database. The evidence so far
for these is from *simulated* providers and says nothing about the live ones.

**C. Text messages (proposal; needs its own approval, the exact number, and Twilio steps first).**
- Setup the owner does: a Twilio account; confirm in its console whether the account (trial or paid) may use the alphanumeric sender
  "BSCJ" for UK and whether UK sender-ID registration is needed; enter the account SID and token in the Stage B project only.
- Verified costs (Twilio UK SMS page, "current as of November 2026"): **$0.056 per segment** outbound (USD; GBP not stated), $0.001 on a message that
  fails, sender-ID lease free, no monthly fee stated for a sender ID. The messages are plain ASCII and at most two segments, so at most **$0.112 per message**.
- Proposed test budget: **at most 4 accepted texts and 6 provider requests**, all to **one number the owner confirms** (placeholder: "the owner's mobile — to be
  supplied"; none is on record and none will be assumed). Worst case 6 × $0.112 ≈ **$0.67**.
- *Enforced by the application, tested:* `SMS_ALLOWED_RECIPIENTS` = that one number; `SMS_DAILY_SEND_LIMIT=4` (counts texts that may have left, including
  ones whose outcome is unknown); a missing limit sends nothing. *Only monitored:* the Twilio balance and usage in its console, before and after. Twilio's own
  account-level controls, if any, are not verified.
- Cases: S1 invitation text with the secure link opens the scheduling page; S2 confirmation text for a booked time; S3 the delivered status arrives and shows on the job's
  Messages list; S4 a tenant with no permission, a landline, and "we contact them" each send nothing and say why; S5 a callback with a bad signature is refused. S1–S3 are the only sends (2 accepted).
- Replies: not possible (one-way sender). The text says so and gives the office number.
- Cleanup: remove the Twilio variables from Stage B, delete the Stage B project; the Twilio account itself stays the owner's decision.

**Who does what.** *Only the owner:* every sign-in; entering every secret (Neon strings, Resend key, Stripe webhook secret, Twilio SID/token) in
the console or the git-ignored `.env.stageb`, never in chat; creating the Neon, Resend, Stripe and Twilio items; the admin password; the phone
check (the text arrives), the inbox check (the emails arrive), and confirming the test number. *I can do after approval:* create the Vercel project and Blob store, deploy by CLI, run
migrations and the fixture against Stage B only, run and record every journey, run the release check, record usage figures the owner reads
out, and delete what I created. **Evidence retained:** the journey table with pass/fail, provider log excerpts without addresses or numbers, delivery statuses, the release-check output, usage figures, and the deletion confirmations.

## THE ONE APPROVAL STILL NEEDED (revised 29 November 2026) — nothing is created until you say yes to this exact text

Reply with this sentence, edited if anything is wrong: *"Approved: create the Stage B resources in STAGE_B_PLAN.md (Neon project, Vercel project with Blob store, Resend sending key, Stripe sandbox webhook), at most 24 email send attempts and 12 accepted sends, all to tegjotsingh@hotmail.com; stop and delete if any console shows more than £2 of new usage, with £5 as the figure at which I want to be told at once, understanding that these are checks and not guaranteed ceilings."*

**Resources (new, deleted the same day)**

| Resource | Why |
| --- | --- |
| Neon project `bscj-stage-b` | Empty database for fictional data only; takes all 22 migrations (0000–0021) |
| Vercel project `bscj-stage-b` + Blob store | Email links, webhooks and the 15-minute cron need a deployed production build; the store holds issued PDFs |
| Resend key `stage-b-acceptance` (sending only) | Real sending; revoked afterwards |
| Stripe **sandbox** webhook destination | Sandbox payment, receipt and reminder suppression |

**No git push is needed.** The build is deployed from this computer with the Vercel command line into the new project only.
That replaces the earlier branch push, so the pilot project never builds anything and **nothing in the pilot's
configuration has to change**. (The concrete risk with a pushed branch was this: if the pilot project builds previews for
new branches *and* its Preview scope holds the pilot database or email variables, a preview of the new code could reach
them. I have not seen those settings; deploying by command line avoids the question.)

**Costs: "no new subscription" is not "no extra charges".** No new plan or seat is intended. Usage charges are possible on
existing accounts (Vercel usage beyond the plan's credit, Neon on a paid plan, Resend beyond its quota). For a few hours of
use I expect pennies; I cannot see the plans or current usage, so that is an expectation. Stripe sandbox charges: none
found, not verified.

**What is enforced, what is only watched**
- *Enforced by the application, tested:* one permitted recipient; at most **24 requests to the email provider** and **12
  accepted sends** (`BSCJ_EMAIL_MAX_SEND_ATTEMPTS=24`, `BSCJ_EMAIL_MAX_ACCEPTED=12`), reserved atomically in the database
  before each request, so concurrent workers cannot exceed them.
- *Enforced by a provider only if the account is on a free plan:* its own quotas. A paid plan has no such stop.
- *Watched, not capped:* money. £2 of new usage is the stop-and-delete threshold and £5 the tell-me-at-once threshold,
  read from each console before, during and after. **Neither is a ceiling.** Usage reporting can lag by hours, Vercel Spend
  Management (if you enable it) is team-wide and acts after usage has happened, and charges **can exceed** both figures.
- Deleting resources stops future use. It does not remove charges already incurred, which may appear on a later invoice.

**Check before creating anything (you, in each console; no secrets)**: Vercel plan, credit used and whether Spend
Management is on; Neon plan, with scale-to-zero and the smallest autoscaling for the new project; Resend plan and quota;
Stripe sandbox webhook-destination count.

**Accepted is not delivered.** The application counts an *accepted send* when the provider's API answers success. For each
journey I also record the provider's delivery event from its log, and **you confirm receipt in your inbox**. The three are
reported separately.

**How counting treats trouble**
- A definite provider refusal (4xx) spends an attempt and releases the accepted-send place.
- A timeout, lost connection, 5xx or unreadable answer is **uncertain**: it keeps holding an accepted-send place, because
  the message may have gone.
- A process that dies mid-send leaves its place held. Retries are new requests and are counted.
- A recipient that is not permitted makes no request and spends nothing.
- When a limit is used up, the message is marked failed with that reason at once: no repeated retries, and nothing goes
  out later unless a person presses retry after raising the limit. A counter that cannot be read refuses to send.
- Limits are off unless set (the pilot sets none); a value that cannot be read counts as zero.
- Every email kind (booking confirmation and alert, invitations, password reset, tenant, certificate, invoice, receipt,
  reminder) goes through the one function that applies both rules; tests call each of them.

**Real Google Calendar and Redis are still unverified.** The application workflow, occupied and vacant, was verified on
18 November with **simulated** Google, Redis and email providers; that evidence stands for the application's logic and
says nothing about the live integrations. Stage B sets no Google or Redis variable, so it proves no scheduling. The
smallest test before claiming production readiness is a separate, later approval: a dedicated empty test calendar, a new
service account limited to free/busy and events, one free Redis database, and one occupied and one vacant booking run
through book, move and cancel, checking the calendar entries and the 30-minute holds, then deleting all of it.

**Acceptance journeys (exact; every email goes to the one inbox)**

| # | Journey | Accepted sends |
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

Expected: **8 accepted sends**, 4 spare for a re-run, 12 maximum, within at most 24 requests to the provider (the refused B7 message makes no request). Completing the fixture jobs directly in the database is fixture setup for the invoice tests and is not evidence that completion, assignment or scheduling work.

**Isolation.** Own database, project, store, key and webhook. No pilot database, project, variables or customers; no
real booking; no live Stripe, Google, Redis or `BSCJ_PILOT*` value; live payments off.

**Cleanup (same day).** Delete the Vercel project and Blob store, the Neon project and the webhook destination; revoke the
Resend key; confirm in each console. Remaining afterwards: usage already billed, Resend's log of at most 24 requests, and
Stripe sandbox event history.

**Who does what**
- *Only you (one batch; never paste a secret into chat):* the four account checks; sign in to Vercel on this computer
  (`vercel login`); create the Neon project and put its two connection strings in the git-ignored `.env.stageb`; create the
  Resend key, the Stripe sandbox webhook and enter every secret in the Vercel project's settings or `.env.stageb`; create
  the Stage B admin password (`admin:create`); sign in when a journey needs a password; confirm what arrives in your inbox.
- *I can do after approval:* create the Vercel project and Blob store and deploy by command line (using your signed-in
  session), run the migration and fixture against the Stage B database only, run the journeys, record the evidence and the
  usage figures you read out, and delete what I created. Creating the Neon, Resend and Stripe items stays with you.

## Monthly agency invoices in Stage B (added 11 December 2026) — proposal only; not part of the approval text above

None of this is approved or created. It adds journeys to the same fictional, isolated deployment and **uses no email**: monthly
invoices are never sent by the app, so the email budget above is unchanged.

| # | Journey (fictional agency, jobs completed in a finished month) | Proves | Emails |
| --- | --- | --- | --- |
| B13 | Switch the agency to monthly, prepare the draft, correct one address, take one job off, tick the review, issue | The workflow on the deployed build, including the database guards on real Neon | 0 |
| B14 | The agency signs in at phone width and downloads the PDF; another agency is refused; the office page shows "Agency portal: downloaded" and "Sent by the app: no" | PDF retrieval through the deployed document store (Vercel Blob), agency isolation, honest status | 0 |
| B15 | With payments on (test mode) open a hand-made `/pay/<token>` for the monthly invoice | Card payment refused with no request to Stripe | 0 |
| B16 | A month of 205 jobs: prepare (200), issue, open the page and the PDF, prepare the remaining 5 | Time and page weight on the deployed platform | 0 |
| B17 | Void a monthly invoice, prepare a replacement | Jobs released, history kept | 0 |

**Still unverified after Stage B even if every journey passes:** Google Calendar and Upstash Redis (not set in Stage B), live
Stripe, real tenant journeys, email for monthly invoices (not built), the pilot's own database (never touched), and
anything on the pilot's deployment. **Unverified today, before Stage B:** Neon's batch semantics under real concurrency
(the guards are tested on embedded PostgreSQL with two connections), Vercel Blob reads for a 150 KB to 1 MB PDF, Resend
delivery, the Stripe sandbox (tests use a provider double that follows the documented contract), and the deployed build as a whole.

## Historical notes below (October and 5 November 2026) — superseded where they differ from the section above (budget variable names, branch push, "delivered" counts); nothing here is approval

**Recorded:** the sole test recipient is `tegjotsingh@hotmail.com` (owner-selected). It would be the only entry in `BSCJ_EMAIL_ALLOWED_RECIPIENTS` and the only deliverable address in the fixture. Scope and spend below still need explicit approval; a generic "yes" is not approval.

**Create (all new, all deleted at the end):** Neon project `bscj-stage-b` (empty database, 20 migrations through `0019`); Vercel project `bscj-stage-b` (Production branch `stage-b-acceptance`) with one Blob store; Resend API key `stage-b-acceptance` (sending only); one Stripe sandbox webhook destination; git branch `stage-b-acceptance` from current HEAD, pushed by the owner.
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

- **Branch from current HEAD** (it contains the recipient guard); the Stage B database therefore takes **20** migrations (through `0019`).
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
(exactly the approved address), `BSCJ_EMAIL_MAX_SEND_ATTEMPTS` (24), `BSCJ_EMAIL_MAX_ACCEPTED` (12), `BLOB_READ_WRITE_TOKEN` (injected when the Blob store is attached), `BSCJ_PAYMENTS_ENABLED=1`,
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
