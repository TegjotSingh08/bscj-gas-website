# Stage A release plan — deploy with payments, automatic invoicing and reminders disabled

Prepared 22 October 2026 from `34d63f6` on `v2-compliance-platform`. **Nothing here has been executed against
the pilot.** Preflight was read-only. Stage B (real-email acceptance) and Stage C (live payments) are separate.

## What was verified (read-only)

| Fact | Evidence |
| --- | --- |
| Branch / tree | `v2-compliance-platform`, clean; `origin/v2-compliance-platform` is `f2a1eb3`; **61 unpublished commits, 0 behind** (a fast-forward push). |
| Code since the last full gates | None: only docs changed after `20ca303` (unit 2536, integration 465/465, typecheck, lint, build). |
| Pilot database | `BSCJ_PILOT=1 npm run db:status` (sealed loader): target `ep-winter-sound-zaw8tbye…/neondb`, endpoint **matches** `BSCJ_PILOT_ENDPOINT`; **16 on disk, 14 applied; `0014` and `0015` NOT APPLIED**; 26 tables, 22 enums; invoice sequence unused. A different Neon endpoint is in `.env.local` (development) and was not touched. |
| Pilot data shape (counts only, `READ ONLY` transaction) | 1 draft invoice, 1 completed job, **no `business_setting` rows at all**; none of the new tables/columns/`document.returned_*` exist. |
| Deployed pilot | `https://bscj-v2-pilot.vercel.app` (Vercel project whose Production branch is `v2-compliance-platform`; `main` is the separate V1 site). It serves `/`, `/admin/login`, `/schedule` (200) and **404s `/pay/*` and `/api/webhooks/stripe`**, i.e. pre-payments code, consistent with 14 applied. **The exact deployed SHA is not readable from outside** — owner reads it in Vercel. |
| Upgrade path | `test/integration/migration-upgrade.test.ts` stages the pilot's state (14 applied) and runs `db:migrate`: applies exactly `0014` and `0015`, leaves earlier rows alone, repeat is a no-op. Passed in the 465. |

## What will change

- **Database (additive only):** `0014` — three nullable columns + one FK + one CHECK on `document` (no row read or
  rewritten). `0015` — five new tables (`payment_attempt`, `payment`, `provider_event`, `billing_hold`,
  `billing_attention`) and one nullable column `invoice.paid_via`. No default is written to any existing row.
- **Application (61 commits):** the V2 work since the deployed commit, including office appointment controls, return of
  a certificate for correction, the payment/billing code (inert while off), the card-only configuration check, and the
  pay-button referrer fix. Read `git log origin/v2-compliance-platform..HEAD` and `git diff --stat` before approving.

## How everything stays disabled

- **Payment collection:** ready only if `BSCJ_PAYMENTS_ENABLED=1` **and** `STRIPE_SECRET_KEY` (test), `STRIPE_WEBHOOK_SECRET`,
  `BSCJ_PAYMENT_LINK_SECRET` and `STRIPE_PAYMENT_METHOD_CONFIGURATION` are all present and valid; live keys are refused in
  code. **Stage A sets none of them.** Owner check (cannot be read from here): in Vercel → the pilot project → Settings →
  Environment Variables, confirm **none** of `BSCJ_PAYMENTS_ENABLED`, `STRIPE_*`, `BSCJ_PAYMENT_LINK_SECRET`,
  `BSCJ_STUB_PROVIDERS`, `BSCJ_STRIPE_TEST_ACCEPTANCE` exists for Production *or* Preview. Even a stray
  `BSCJ_PAYMENTS_ENABLED=1` alone leaves payment not ready (the others are missing).
- **Automatic invoicing and reminders:** off unless a saved setting says otherwise — and the pilot has **no saved
  settings**, so nothing can override the default. In code: invoicing needs `enabled` *and* `enabledSince`; reminders need
  offsets *and* `remindersSince`; an unreadable setting means off. The 15-minute cron (`/api/cron/outbox`) runs billing
  maintenance first, which with these defaults and no payment configuration does nothing (it reads the new tables, which
  is why migration must come first). **Do not open Admin → Billing and save anything in Stage A.**
- **Not changed:** Stripe settings, Vercel environment, the real £90 booking, the unreleased TEST certificate.

## Compatibility while the old application runs against the migrated schema

Safe. Both migrations only add nullable columns and new tables; the old build names none of them, selects explicit
columns (no raw `SELECT *`/`RETURNING *` anywhere in `src`), and its inserts into `document`/`invoice` leave the new
columns null, which satisfies the new CHECK. `0014`'s `ADD CONSTRAINT`s take a brief lock on `document` (a small table).
The **reverse order is not safe**: new code against an unmigrated database fails on `document.returned_at`. So migrate
first, then push.

## Backup / restore point (owner, Neon console — nothing created yet)

1. Neon Console → the pilot project (endpoint `ep-winter-sound-zaw8tbye`) → **Branches** → **Create branch** from the
   primary branch at the current time; name it `pre-stage-a-2026-10-22`. A branch is a copy-on-write restore point; it may
   count against the plan's branch/storage limits — check the plan page first, and delete it after the release is accepted.
2. Alternatively confirm the project's point-in-time-restore window covers the next day. Either gives a recovery that is
   better than any down file.
3. Optional rehearsal on that branch (point a throwaway `.env.pilot`-style file at it) — not required: the exact upgrade
   is covered by the integration test above.

## Sequence (after approval)

1. Owner: create the Neon branch; read the **currently deployed SHA** from Vercel and the environment-variable check above.
2. `git fetch origin && git status -sb` — still 61 ahead, 0 behind, clean.
3. `BSCJ_PILOT=1 npm run db:status` — expect 14 applied, `0014`/`0015` NOT APPLIED, endpoint matches. **Stop on any difference.**
4. `BSCJ_PILOT=1 npm run db:migrate` — checks the journal, applies the two migrations, silent on success.
5. `BSCJ_PILOT=1 npm run db:status` — expect 16 applied, 26+5 = **31 tables**, "Up to date".
6. `git push origin v2-compliance-platform` (no force; this deploys the pilot). Wait for the Vercel build to go Ready.
7. Smoke (read-only): `docs/RELEASE_HANDOVER.md` §4 plus the Stage A additions in §0 — webhook `POST` → 503, `/`,
   `/admin/login`, `/schedule` → 200, admin `/admin/billing` shows payments not configured and automation off, the
   specimen job still shows *1 waiting for review* (**look, do not click Release**). Do not issue, email or mark anything.

## Rollback (forward recovery first)

- Failure *before* step 6: nothing is deployed; the migrations are additive and harmless to the running build. Stop and
  investigate; do not run a down file.
- Failure *after* step 6: **Instant Rollback to the previous Vercel deployment** (the old build works on the migrated
  schema). Leave the schema as is and fix forward.
- Down files (`drizzle/down/0015…`, `0014…`) are a last resort, only after row counts for **all five 0015 tables and
  `invoice.paid_via`** and an export — they drop invoicing holds and billing-attention items as well as payment history.
  Prefer a restore from the Neon branch/PITR.

## Genuine blockers / owner inputs

None in the code or database. Needed from the owner: the Neon restore point, the Vercel deployed-SHA and environment-variable
check, and your approval of this specific release. Receipts: queuing is proven, delivery is not (no email provider in the
sandbox) — that is Stage B.
