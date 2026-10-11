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
