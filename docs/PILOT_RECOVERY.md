# Pilot recovery: go back or go forward

**22 December 2026. Prepared for a decision. Nothing here has been run against the pilot.**

The pilot (`bscj-v2-pilot.vercel.app`) has been serving a build that expects 22 database
changes from a database that has 16. This has been so since **16 December 2026, 02:32 UTC**, when
the wrong branch was pushed (`f010415`). The previous build was `f3d7c74`. The public website is
a different project and is not affected.

## The decision

| | A. Go back to `f3d7c74` | B. Restore point, then migrate forward |
| --- | --- | --- |
| What changes | Which build is served. The database is not touched. | The database gains `0016` to `0021`; the build stays or is replaced by a newer one. |
| How quickly the mismatch ends | At once | After a restore point, the migration and its checks |
| Main risk | Low. The schema is exactly the one that build was written for. | More steps, on the only copy of the pilot's records |
| Undo | Promote `f010415` again (returns the fault) | Old build on the new schema works (tested below); a database restore loses anything written since |
| You also get | The office, portal and queue as they were before 16 December | Everything built since: vacant properties, monthly billing, repeat imports, phone certificate form |

**Recommendation: A first, then B later as a planned release.** A ends the fault without touching
data and needs one decision. B is a release of six weeks of work and deserves its own day. The
choice is the owner's and has not been made.

## Recovery notes: what is known (checked 22 December, about 18:40 UTC)

If a booking on the pilot's `/book` cannot be written to the database, the appointment still goes in the
calendar, the customer is still confirmed, and a note is left in the pilot's Redis for 7 days.

- **The 7 days start when that note is written**, moments after that booking, not at the deployment. So
  23 December, 02:32 UTC is only the **earliest possible** expiry. **No actual expiry time is verified.**
- **Whether any note exists is not verified.** The pilot's Redis cannot be read from this machine. The store
  this machine is set up for holds no notes, but it is recorded as a different one.
- **No sign of one.** The pilot's public availability shows every slot on every open day free from
  23 December to 21 January. A booking made since 16 December would have to be for 16 to 22 December, or
  have been removed from the calendar.
- **To settle it (owner, looking only):** Upstash, database `bscj-v2-pilot`, Data Browser, search
  `booking-unpersisted:*`. None found: nothing is at risk. If there are any, note the number and the time left,
  change nothing, and approve one step: removing the expiry (`PERSIST`) from those keys. They hold customer
  details, so they must be deleted once the jobs are recorded.

**Calendar.** The pilot is recorded as having its own calendar, seen by the owner on 21 September
(`docs/PILOT_RUNBOOK.md`). The pilot job's calendar entry is not in the calendar this machine is set up for,
which fits. **Neither proves today's setting**, which only Vercel shows. Matching availability on the two
sites proves nothing: both diaries are empty for the period.

## What the mismatch does

Reproduced on a disposable database by `test/integration/pilot-recovery.test.ts`:

1. **Nobody can sign in**, the office included, and sessions already open stop working. Loading a
   user reads two columns the database does not have.
2. **A website booking is not recorded** and nothing is half-written: no customer, property or job.
3. **Job messages use up their attempts and are not sent.** Each run of the worker spends one of
   five attempts, then fails to load the job. On the 15-minute schedule that takes about 75 minutes.
   **Neither A nor B sends those messages by itself afterwards.**
4. **They cannot be retried** until the schema matches.

**Failed sign-in does not prove that nothing was written.** These need no sign-in: `/book` and slot holds
(calendar, email, Redis), the 15-minute job (billing upkeep, then messages), tenants' appointment links and
the payment webhook (off unless payment keys are set).

**What the pilot database shows** (read-only, counts and times only, 22 December 18:39 UTC): 16 changes applied;
1 job, 1 draft invoice, no certificates. No creation or update time is later than 26 October. Four
messages, all sent, **none waiting**. This cannot show deletions, a change that did not update its time, or
anything held in Redis, the calendar or email.

**After either route, check for stranded messages** (read-only):

```sql
select id, kind, state, attempts, last_error, created_at from outbound_email
where state = 'pending' and attempts >= 5 order by created_at;
```

If there are none, nothing more is needed. If there are some: a build containing commit `2d785e3`
marks them failed on its next run, and the office can then press **Try sending it again** on each, under Reconciliation. Under
`f3d7c74` they stay invisible to the worker, so contact those people directly or wait for B. Decide
one at a time: a message queued before 16 December may no longer be true.

## What was tested locally

| Question | Result |
| --- | --- |
| Does the upgrade from 16 to 22 apply only the six, and leave existing rows alone? | Yes. `migration-upgrade.test.ts`, seeded database staged at 16, using the real `db:migrate` command |
| Does each of the six have a working reversal? | Yes, same file. They remove data: see below |
| Does the old build work on the new schema? | Partly shown. `f3d7c74`'s own integration tests (17 of its 21 files) were run on all 22 changes. Everything passed except two checks that assert the old count of 16 changes. The migration, journey and onboarding files were not part of this run |
| Does a restore point bring everything back? | Yes, every row of every table matched by checksum. A booking taken after the restore point was gone, as expected |

**Limits.** A small fictional database on local PostgreSQL 18, not Neon, with no traffic. The local
restore used a database copy; a Neon branch restore has not been rehearsed. Not run against the
pilot: whether its worker runs, who has used it, and what is in it are all unknown.

## The six changes

All only add. None deletes or rewrites an existing row.

| | Adds | Watch for |
| --- | --- | --- |
| `0016` | `job_access`, three columns on `property`, two types, one job status | The new status **can never be removed** from the type. The old build does not know it, so do not create vacant-property work until you are sure you will not go back |
| `0017` | Who an agency's invoices go to | Every agency stays on "landlord" |
| `0018` | `invoice_job`, billing cycle, invoice revision | The one that writes: one row per job already on a live invoice. **An invoice raised or voided by the old build after this runs is not covered**; `db:release-check` finds and repairs it |
| `0019` | Invoice address correction on `job` | Nothing |
| `0020` | `property_import_link`, a source on imports | Nothing |
| `0021` | Message channel on tenancies and messages | Everyone stays on email |

They take brief locks on `job`, `property`, `tenancy`, `invoice`, `agent_organisation`,
`portfolio_import` and `outbound_email`. The constraints on `invoice`, `tenancy` and
`agent_organisation` and the index on `outbound_email` read the whole table. At pilot size this
should take seconds; it has not been timed on the pilot.

**The reversal files are not a safe way back.** They drop the new columns and tables with whatever is
in them. Restore the database branch instead.

## Before either route

1. The owner chooses A or B, in writing, on the day.
2. Nobody uses the pilot until the checks pass.
3. Vercel, project `bscj-v2-pilot`: confirm Production is still `f010415`. If it is anything else, stop.
4. Take the restore point, even for A. Neon, pilot project, Branches, create a branch from the primary
   at the current time, named `pre-recovery-<date>`. Open it and compare the number of rows in `job`,
   `invoice`, `certificate` and `outbound_email` with the primary. **It is not a restore point until
   those match.** `pre-stage-a-2026-10-22` is too old to use.

## A. Go back: exact plan, awaiting approval

| | |
| --- | --- |
| Vercel project | `bscj-v2-pilot` (not `bscj-gas-website`) |
| Now | `f010415`, `bscj-v2-pilot-efmfcboz3-tegjotsingh08.vercel.app`, 16 December 02:32 UTC |
| Target | `f3d7c7463a02f0f69faa9714a560025d2e30215e`, `bscj-v2-pilot-mncj25j9b-tegjotsingh08.vercel.app`, 22 October 03:24 UTC |

From GitHub's deployment record. The target still exists and is the Production deployment immediately before
the current one, so every Vercel plan can roll back to it. The Vercel dashboard itself was not seen.

**What it does not do.** It changes which build is served. It does not undo database changes (none were made),
data, calendar entries, emails or Redis notes. It uses the settings stored with the October build.
**It contains none of this branch's fixes:** not the stranded-message fix (`2d785e3`), `noindex`, the
landlord-address wording, the invoice "Due:" line or the certificate banner.

**Before:** (1) written approval on the day; (2) the Redis check above; (3) Vercel shows the two deployments
in the table, otherwise stop; (4) the restore point; (5) `db:status` still shows 16; (6) note whether Cron Jobs
is enabled, as the rollback keeps that setting.

**Messages.** None are waiting, so none should be sent. Count again just before: anything waiting with
attempts left goes out within 15 minutes. One already at five attempts stays stuck under this build.

**Do it:** project overview, **Instant Rollback**, choose the target, check project and commit, **Confirm Rollback**.
Later pushes then stop going live by themselves until a deployment is promoted.

**Success, looking only:** `/admin/login` loads and the owner signs in; Jobs, the one job, Invoices and Agencies
open; `/book` shows dates (choose nothing); `BSCJ_PILOT=1 npm run db:status` from a checkout of `f3d7c74` says
16 applied, "Up to date"; the message count is unchanged after 20 minutes. Do not press Run on Reconciliation:
it writes, and needs its own approval.

**If it fails:** record the error. Production tile, **Manage**, promote `efmfcboz3`: this brings back the
sign-in fault and lets new pushes go live again. Do not migrate or restore the database in response.

## B. Go forward

**Approval needed, separately:** (1) changing the pilot database; (2) deploying the chosen build.

Run from a clean checkout of the commit to be deployed: `<release commit>`.

1. Restore point taken and compared, as above. PostgreSQL version 12 or later (Neon console).
2. Decide `ACCESS_SECRET_KEY` first: `docs/RELEASE_HANDOVER.md`, "Private `ACCESS_SECRET_KEY` setup".
3. `BSCJ_PILOT=1 npm run db:status`. Expect 16 applied, `0016` to `0021` not applied, and the
   confirmed endpoint `<pilot endpoint>`. **Any difference: stop.**
4. Note the time, `<start>`. Then `BSCJ_PILOT=1 npm run db:migrate`.
5. `BSCJ_PILOT=1 npm run db:status`. Expect 22 applied, 34 tables, "Up to date".
6. `BSCJ_PILOT=1 npm run db:release-check -- --since <start>`. Expect "Nothing left behind."
7. Deploy `<release commit>` if it is not `f010415`. Prefer one that contains `2d785e3`.
8. The checks in A step 3, plus **Post-deploy checks** in `docs/RELEASE_HANDOVER.md`.

**Stop if** step 4 reports an error (the six run in one transaction, so expect 16 still applied:
confirm with `db:status` and change nothing else), or step 5 or 6 differs from what is expected.

**If the new build misbehaves after step 7:** put `f3d7c74` back as in A and leave the database at 22.
That combination is only partly tested (see above). Restore the database only if records are wrong, because it discards
everything written since the restore point. If vacant-property work or a monthly invoice already
exists, do not go back: fix forward.

## After either route: still not proved

These need the real services and separate permission: an agency, office and engineer signing in; one
real calendar appointment made and cancelled; one real email received; a certificate and an invoice
produced and opened; a backup restored in Neon. See `docs/READINESS_MATRIX.md`.

## Search engines

The pilot's public pages can be indexed today. `next.config.ts` on this branch adds
`X-Robots-Tag: noindex` for the exact host `bscj-v2-pilot.vercel.app` and nothing else, so it needs no
setting and cannot affect `www.bscj-solutions.com`. It takes effect when a build containing it is
deployed to the pilot; route A does not include it. It asks search engines not to list the pages. It
does not stop anybody opening them: for that, use Vercel's Deployment Protection, which would also
block tenants' booking links and is an owner decision.
