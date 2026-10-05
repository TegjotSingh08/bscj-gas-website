# Release handover

Written 5 October 2026 against the branch head recorded in
`docs/SESSION_CHECKPOINT.md`. **Nothing here has been pushed, deployed or
applied to any live database by the author.** Every step below is for the owner.

## 1. What to review, and against what

The branch tracks `origin/v2-compliance-platform`. **Derive the range from the
upstream, not from an old baseline:**

```bash
git fetch origin
git log --oneline origin/v2-compliance-platform..HEAD   # the unpushed work
git diff --stat origin/v2-compliance-platform..HEAD
```

At the time of writing that is 39 commits, 80 files, with **no change under
`drizzle/`** (no migration). Whether the *deployed* pilot is at the upstream tip
is the owner's to confirm from the hosting dashboard (the deployment's commit
SHA); the older `da189bb` named in `docs/acceptance/README.md` is history, and
`origin/v2-compliance-platform` already contains it. If the deployed SHA is
older than the upstream tip, review `git log <deployed-sha>..HEAD` as well —
that range may include migrations (`git diff --name-only <deployed-sha>..HEAD -- drizzle`).

## 2. Migrations and configuration

- **Migrations: none in this range.** Migration state is owner-reported as
  14 of 14 applied through `0013`; confirm with `npm run db:status` against the
  pilot before deploying (read-only).
- **Configuration: no new variables.** `BSCJ_STUB_PROVIDERS` is a disposable
  browser-session switch only; it must never be set on the pilot or any live
  environment (the harness refuses production, and the stub itself refuses to
  load under `NODE_ENV=production`).
- Dependency added earlier in this work: `saxes` (XLSX parsing). `npm ci`
  installs it from the lockfile.

## 3. Deployment order

1. Review the range above.
2. `npm ci && npm test && npm run typecheck && npm run lint && npm run build`
   locally (all green at the time of writing).
3. Confirm the target is the **pilot**, and `npm run db:status` shows 14 of 14.
4. Push (this deploys).
5. Run the smoke check below. **Do not run `docs/DEMO_SCRIPT.md` on the pilot.**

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
