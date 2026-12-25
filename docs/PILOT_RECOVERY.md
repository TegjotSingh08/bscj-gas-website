# Pilot recovery: go back or go forward

**Prepared 22 December 2026, updated 25 December 2026. The first half of the plan
(section B1) was carried out on 25 December 2026. Nothing else has been changed.**

The pilot (`bscj-v2-pilot.vercel.app`) has been serving a build that expects 22 database
changes from a database that has 16. This has been so since **16 December 2026, 02:32 UTC**, when
the wrong branch was pushed (`f010415`). The previous build was `f3d7c74`. The public website is
a different project and is not affected.

## The decision

| | A. Go back to `f3d7c74` | B. Restore point, then migrate forward |
| --- | --- | --- |
| What changes | Which build is served. The database is not touched. | The database gains `0016` to `0021`; the build stays or is replaced by a newer one. |
| How quickly the mismatch ends | At once | After a restore point, the migration and its checks |
| Main risk | It is the build that ran on this schema until 16 December 2026, but it has not been re-tested on the pilot, and its stored settings, Redis and calendar have not been seen | More steps, on the only copy of the pilot's records |
| Undo | Promote `f010415` again (returns the fault) | Putting the old build on the new schema is only partly tested (below); a database restore loses anything written since |
| You also get | The office, portal and queue as they were before 16 December 2026 | Everything built since: vacant properties, monthly billing, repeat imports, phone certificate form |

**The owner chose B, go forward, on 25 December 2026.** That sets the direction only. Each step below still needs its
own approval. A stays here as the way back.

## Recovery notes and calendar: both unknown (checked 22 December 2026, 18:40 UTC)

If a booking on the pilot's `/book` cannot be written to the database, the code still puts the appointment in
the calendar and confirms the customer. It then tries to leave a note in the pilot's Redis for 7 days.

- **Whether any note exists, or ever existed, is unknown.** The pilot's Redis cannot be read from this machine.
  The store this machine is set up for holds no notes, but it is recorded as a different one, so that says
  nothing about the pilot.
- **Some notes may already have gone.** Each lasts 7 days from when it was written, moments after its booking.
  The first that the broken build could have left would have expired from **23 December 2026, 02:32 UTC**, which
  has passed. Each later one goes 7 days after its own booking. No actual expiry time is verified.
- **Free availability is not evidence that no booking was made.** On 22 December 2026 the pilot showed every
  slot on open days free from 23 December 2026 to 21 January 2027. That does not exclude a booking that failed,
  one that was never recorded, one for a date before 23 December 2026, one removed from the calendar, or one
  written to a calendar other than the one the page reads.
- **To look (owner, changing nothing):** Upstash, database `bscj-v2-pilot`, Data Browser, search
  `booking-unpersisted:*`.
  - **If there are any:** note the number and the time left on each, and approve one step, removing the expiry
    (`PERSIST`) from those keys. They hold customer details, so they must be deleted once the jobs are recorded.
  - **If there are none:** that only shows none is there now. It does not show that none ever was: a note may
    have expired, been removed, or never been saved.
- **To check for a missed booking, whatever Redis shows (owner, looking only):** compare the pilot's calendar and
  the booking notification emails from 16 December 2026, 02:32 UTC onwards with the jobs in the office. An
  appointment or email with no job is one that was not recorded. A booking that failed before reaching the
  calendar leaves neither, so this cannot find every case.

**Which calendar the pilot uses is unknown.** It is recorded as having its own, seen by the owner on
21 September 2026 (`docs/PILOT_RUNBOOK.md`). On 22 December 2026 the pilot job's calendar entry was not found in
the calendar this machine is set up for, which fits but proves nothing. Today's setting is visible only in Vercel.
Matching availability on the two sites does not settle it either.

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

**What the pilot database shows** (read-only, counts and times only, 22 December 2026, 18:39 UTC): 16 changes applied;
1 job, 1 draft invoice, no certificates. No creation or update time is later than 26 October 2026. Four
messages, all sent, **none waiting**. This cannot show deletions, a change that did not update its time, or
anything held in Redis, the calendar or email. A booking the database refused leaves no trace here.

**After either route, check for stranded messages** (read-only):

```sql
select id, kind, state, attempts, last_error, created_at from outbound_email
where state = 'pending' and attempts >= 5 order by created_at;
```

If there are none, nothing more is needed. If there are some: a build containing commit `2d785e3`
marks them failed on its next run, and the office can then press **Try sending it again** on each, under Reconciliation. Under
`f3d7c74` they stay invisible to the worker, so contact those people directly or wait for B. Decide
one at a time: a message queued before 16 December 2026 may no longer be true.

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

**Ready, not carried out.** It needs the owner's separate written approval.

| | |
| --- | --- |
| Vercel project | `bscj-v2-pilot` (not `bscj-gas-website`) |
| Now | `f010415`, `bscj-v2-pilot-efmfcboz3-tegjotsingh08.vercel.app`, 16 December 2026, 02:32 UTC |
| Target | `f3d7c7463a02f0f69faa9714a560025d2e30215e`, `bscj-v2-pilot-mncj25j9b-tegjotsingh08.vercel.app`, 22 October 2026, 03:24 UTC |

From GitHub's deployment record, checked again 23 December 2026, 16:17 UTC: no newer Production deployment, and
the target's address still answers. It is the Production deployment immediately before
the current one, so every Vercel plan can roll back to it. The Vercel dashboard itself was not seen.

**What it does not do.** It changes which build is served. It does not undo database changes (none were made),
data, calendar entries, emails or Redis notes. It uses the settings stored with the October build.
**It contains none of this branch's fixes:** not the stranded-message fix (`2d785e3`), `noindex`, the
landlord-address wording, the invoice "Due:" line or the certificate banner.
**It does not recover a missed booking.** Expired notes cannot be brought back.

**Before:** (1) written approval on the day; (2) the Redis check above; (3) Vercel shows the two deployments
in the table, otherwise stop; (4) the restore point; (5) `db:status` still shows 16; (6) note whether Cron Jobs
is enabled, as the rollback keeps that setting.

**Messages.** None were waiting on 22 December 2026, 18:39 UTC, so none should be sent. Count again just before: anything waiting with
attempts left goes out within 15 minutes. One already at five attempts stays stuck under this build.

**Do it:** project overview, **Instant Rollback**, choose the target, check project and commit, **Confirm Rollback**.
Later pushes then stop going live by themselves until a deployment is promoted.

**Success, looking only:** `/admin/login` loads and the owner signs in; Jobs, the one job, Invoices and Agencies
open; `/book` shows dates (choose nothing); `BSCJ_PILOT=1 npm run db:status` from a checkout of `f3d7c74` says
16 applied, "Up to date"; the message count is unchanged after 20 minutes. Do not press Run on Reconciliation:
it writes, and needs its own approval.

**If it fails:** record the error. Production tile, **Manage**, promote `efmfcboz3`: this brings back the
sign-in fault and lets new pushes go live again. Do not migrate or restore the database in response.

## B. Go forward: the chosen route

Checked read-only on 25 December 2026, 03:02 UTC: Production is still `f010415`; 16 changes applied, `0016` to `0021`
not; PostgreSQL 18; 1 job, 1 draft invoice, 0 certificates, 4 messages, all sent and none waiting; the office account is
active. The upgrade, the reversals and a restore were rehearsed again that day on a throwaway database: 47 of 47 passed.

**Two halves, each useful alone.** The build now on the pilot already expects 22 changes, so B1 by itself should bring sign-in back.
B2 then brings the new dashboard.

### B1 is done: 25 December 2026, 03:11 UTC

The owner confirmed Production was `f010415` and that the restore point `pre-0016-2026-12-25` matched, then approved it.
The six changes were applied without error. Afterwards: 22 applied, 34 tables, the release check said "Nothing left
behind", and the counts were unchanged (1 job, 1 draft invoice, 0 certificates, 4 sent messages, 4 accounts). The pages
answer. The owner signed in successfully later that day. Keep the restore point until B2 is accepted.

What was planned, for the record:

#### B1. Match the database to the build

| | Who | Step | Go on only if |
| --- | --- | --- | --- |
| 1 | Owner | Vercel, `bscj-v2-pilot`: look at the current Production deployment | It is `f010415` |
| 2 | Owner | Neon, pilot project, Branches: create `pre-0016-2026-12-25` from the primary, at the current time | It has 1 `job`, 1 `invoice`, 0 `certificate`, 4 `outbound_email` |
| 3 | Claude, once approved | `BSCJ_PILOT=1 npm run db:status`, note the time, then `BSCJ_PILOT=1 npm run db:migrate` | 16 applied before; no error |
| 4 | Claude | `db:status`, then `db:release-check -- --since <time>` | 22 applied, 34 tables, "Nothing left behind" |
| 5 | Owner | Sign in at `https://bscj-v2-pilot.vercel.app/admin/login` and look. Change nothing | Jobs shows the one job |

Nobody uses the pilot from step 2 to step 5. **If step 3 reports an error, stop:** the six run in one transaction, so 16 should still be applied.

### B2. Put the new dashboard on it

**Steps 6 and 7 done: 25 December 2026, 04:48 UTC.** The owner added `ACCESS_SECRET_KEY`, approved the release and pushed
`a0ddcc1` from GitHub Desktop (Claude's session has no GitHub sign-in). Vercel completed it. Afterwards: public pages 200;
office, agency and engineer pages send a signed-out visitor to sign in; downloads and the timed job refuse one; `noindex` is
served; 22 of 22 changes; the same records as before; "Nothing left behind". `main` and the public site did not change.
**Step 8 done the same day: the owner signed in and said the new dashboard looks right.** Going back: Instant Rollback to `f010415`.
**Step 9 done the same day.** Both calendars were already shared with the pilot's service account, so only the setting was
added. The owner reports that Website bookings now lists the bookings. None has been added to the jobs yet.

| | Who | Step | Go on only if |
| --- | --- | --- | --- |
| 6 | Owner | **Before anyone turns on the sign-in code (`OPERATIONS_SECURITY.md`).** Vercel, `bscj-v2-pilot`, Production only: add `ACCESS_SECRET_KEY` as `RELEASE_HANDOVER.md` describes. Never overwrite one that exists | Saved |
| 7 | Claude, once approved | From `bscj-work-system`: `git fetch`, then `git push origin work/system-baseline:v2-compliance-platform`. No force | It only adds commits to `f010415` |
| 8 | Owner | Wait for Vercel to say Ready, then sign in | The overview is navy and orange, with no practice band |
| 9 | Owner, later | Share the website calendar read-only with the pilot's service account, add `BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID`, redeploy | Website bookings lists 96 and P0 |

**What step 7 sets off.** `v2-compliance-platform` is the pilot's Production branch, so this push deploys the pilot. It also makes
a Preview in the public website's project, as earlier pushes did. The public website itself follows `main` and does not change.

**If the new build misbehaves after step 8:** Instant Rollback to `f010415`, which matches the 22 changes. Restore the
database only if records are wrong, because that discards everything written since. Once a job with arranged access or a
monthly invoice exists, fix forward instead of going back past `f010415`.

## C. The next version: awaiting approval, nothing done

It adds one database change, `0022`: three new tables, three new empty columns, nothing renamed or removed. **The change goes first and the
code second.** The build on the pilot now, `a0ddcc1`, runs unchanged on a database that has it. The new code does not run without it.

| | Who | Step | Go on only if |
| --- | --- | --- | --- |
| 1 | Owner | Nobody uses the pilot, and nobody adds a website booking, until step 6 is done | |
| 2 | Owner | Neon, pilot project: create `pre-0022-<date>` from the primary, at the current time | Claude reads the same counts from both |
| 3 | Claude, once approved | `BSCJ_PILOT=1 npm run db:status`, note the time, `BSCJ_PILOT=1 npm run db:migrate` | 22 applied before; no error |
| 4 | Claude | `db:status`, then `db:release-check -- --since <time>` | 23 applied, 37 tables, "Nothing left behind" |
| 5 | Owner, once approved | Push `v2-compliance-platform` from GitHub Desktop, after Claude has moved the local branch forward | Vercel says Ready |
| 6 | Owner | Sign in. Open Website bookings and Renewal follow-up. Change nothing | Both open |

**Website bookings already added.** `0022` marks them as held in a calendar that is not known, so they cannot be moved here by mistake.
One added between steps 3 and 5 is protected too, but cannot be checked against its entry from the job page.

**Going back after step 5:** Instant Rollback to `a0ddcc1`. Leave the database change in place. Until you go forward again, do not move an
added website booking and do not void an invoice that charges further work. An agency email still waiting would wait, not go.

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
