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

## Time limit: 23 December 2026, 02:32 UTC

When a booking made on the pilot's own `/book` page cannot be written to the database, the
appointment still goes in the calendar and the customer is still confirmed. The only automatic way
back is a note in Redis that **expires after 7 days** (`PENDING_TTL_SECONDS`,
`src/lib/jobs/booking-recovery.ts`). Notes left on 16 December start expiring on 23 December.

- It matters **only if somebody booked on the pilot address** since 16 December. That is not known.
  Printed cards and the public site go to a different project, so it is unlikely.
- After expiry nothing is lost from the calendar, but the job has to be re-entered by hand.
- To find out: look in the pilot's Google Calendar for BSCJ bookings created since 16 December.

## What the mismatch does

Reproduced on a disposable database by `test/integration/pilot-recovery.test.ts`:

1. **Nobody can sign in**, the office included, and sessions already open stop working. Loading a
   user reads two columns the database does not have.
2. **A website booking is not recorded** and nothing is half-written: no customer, property or job.
3. **Job messages use up their attempts and are not sent.** Each run of the worker spends one of
   five attempts, then fails to load the job. On the 15-minute schedule that takes about 75 minutes.
   **Neither A nor B sends those messages by itself afterwards.**
4. **They cannot be retried** until the schema matches.

**This limits what can have been written since 16 December.** With sign-in failing, no office, agency
or engineer change can have been saved by that build. What is left is attempt counts on queued
messages, and calendar entries and Redis notes from any booking on the pilot's `/book`. That is why
going back is low risk. It is inferred from the code and a local reproduction, **not seen on the
pilot**; step 3 below confirms the build first.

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
| Does the old build work on the new schema? | Yes. `f3d7c74`'s own integration tests (17 of its 21 files) were run on all 22 changes. Everything passed except two checks that assert the old count of 16 changes. The migration, journey and onboarding files were not part of this run |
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

## A. Go back

**Approval needed:** changing the pilot's Production deployment.

1. Vercel, `bscj-v2-pilot`, Deployments: find the Ready Production deployment of `f3d7c74`
   (22 October 2026). If it is no longer there, **stop**: a rebuild of that commit is a new deployment
   and needs its own approval.
2. Use **Instant Rollback** to it. Vercel then stops promoting new pushes automatically until that is
   undone, which is wanted here.
3. Checks, looking only:
   - `/admin/login` and `/portal/login` load; sign in as the office; **Jobs**, one job, **Invoices** and
     **Agencies** open without an error.
   - `BSCJ_PILOT=1 npm run db:status`, **run from a checkout of `f3d7c74`**: 16 applied, "Up to date".
   - Run the stranded-message query above.
   - **Reconciliation** in the office lists "Bookings not recorded here". Looking is safe. Running the
     reconciliation writes the missing jobs, so do that as a separate, deliberate step, before the
     notes expire.
4. **Stop and put it back** if sign-in fails or Jobs shows an error. The fault is then something else.

The worker starts sending again as soon as A completes, so any job message with attempts left **will go
out on the next run**. Read the waiting list first if that matters.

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
That combination is tested. Restore the database only if records are wrong, because it discards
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
