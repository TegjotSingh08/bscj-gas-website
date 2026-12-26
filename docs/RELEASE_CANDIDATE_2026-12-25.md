# Release candidate for the pilot

Prepared 25 December 2026. **`0022` was applied to the pilot database at 16:44 UTC that day, with the owner's approval. The code release was approved on 26 December; see "Code release" for where it stands.**

| | |
| --- | --- |
| Release | `0d538d0`, exactly. Later commits on `work/system-baseline` only change these documents and are not deployed |
| On the pilot now | Code `0d538d0`; database 23 changes, 37 tables |
| Before | Code `a0ddcc1` |
| Database change | `0022_website_sources_and_further_work_billing`. **It must be on the database before the new code runs.** The new code reads its tables on the job page |
| New settings | None needed |
| Public website | Not part of this. It is a different Vercel project (`bscj-gas-website`) serving `main` at `ea3ccdd`, which is not touched |

## Preflight, 25 December 2026, 15:26 to 15:30 UTC (reading only)

- **Path to the pilot.** Development is on `work/system-baseline`, folder `bscj-work-system`. The pilot (Vercel project `bscj-v2-pilot`) deploys only from
  `v2-compliance-platform`, which is what GitHub Desktop shows for the folder `bscj-gas-website`. After approval 2, that branch is moved forward to
  `0d538d0` with no merge and no rewriting, then pushed. `work/system-baseline` itself is never pushed.
- **What is in it.** 27 commits after `a0ddcc1`, none missing from it. All are pilot work. No public page, price, dependency or `vercel.json` change.
- **Side effect of the push.** The public project also builds a private *preview* of any pushed branch, as it did for `a0ddcc1`. Its live site does not change.
- **Database.** 22 changes applied, `0022` alone outstanding, PostgreSQL 18, 11 MB. Nothing waiting to be sent, no orphaned rows, every invoice total matches its lines.
- **Records.** 1 job (completed), 1 invoice (draft, £45.00, no number), 0 payments, 0 certificates, 4 messages (all sent), 0 further-work items.
- **Bookings ending 96 and P0 are not in the pilot database.** They are entries in the website's calendar, which this release does not write to.

## Result of 0022, 25 December 2026, 16:44 UTC

- **Before:** the owner made the restore point `pre-0022-2026-12-25` and read 22, 1, 1, 1, 0, 0, 4, 11 from it. The target was the confirmed pilot endpoint, and
  all 34 tables were identical to the preflight baseline.
- **Run once,** 16:44:12 to 16:44:14, from the reviewed migration file (unchanged from `0d538d0`). It reported success.
- **Existing data:** all 34 tables have identical contents before and after, by fingerprint of every row. Invoice sequence still unused at 1000.
- **New:** 3 tables, all empty; 3 columns, empty on every row. 23 changes applied, with exactly one entry for `0022`, and all 23 entries match their files.
- **Structure:** every column (473), rule (400), index (144) and list type (24) is the same as on the tested practice copy. Nothing invalid.
- **Afterwards:** release check says "Nothing left behind". The pilot still runs `a0ddcc1`; its public and sign-in pages answer. Nobody signed in as part of this check.
- **Restore point:** left alone. Keep it until the code release has been accepted.

## Code release, 26 December 2026

- The owner signed in after `0022`: the pilot and the £45.00 draft invoice display normally. The only record that changed since `0022` is that sign-in's own time.
- The owner approved releasing exactly `0d538d0`. The local `v2-compliance-platform` was moved forward to it (27 commits, no merge). The owner pushed it.
- **Live since 03:34 UTC.** GitHub's branch and Vercel's pilot production deployment are both `0d538d0`, and the pilot address serves styling that only that version can produce.
- **Checked without signing in or changing anything:** 7 public pages open; `/`, `/book` and the portal sign-in display properly at phone size with no browser errors; the booking
  page read availability; 13 office, agency and engineer addresses send a signed-out visitor to sign in; the timed job refuses a caller without its key.
- **Database:** all 37 tables identical before the push, after it, and after 03:45 UTC when the timed job was next due. Nothing waiting to send. Whether the timed job ran cannot be seen from here.
- **Public website:** not changed. It was still serving a page cached 20 days earlier, and has no office or portal pages.
- **Step 9 done, 26 December:** the owner signed in and said all four pages open (Overview, the completed job, Website bookings, Renewal follow-up). The release is accepted.
  Afterwards the only records that differed from before the push were the sign-in time and one log line for a document opened at 20:05 UTC.
- **Still not tested on this version:** real email, calendar changes, file storage and the engineer's phone. See `EXTERNAL_ACCEPTANCE.md`; each needs its own yes.

## Outstanding setup (not part of this release)

- **Business details on the pilot are blank.** The office correctly warns, and will not issue an invoice until they are filled in. The £45.00 draft stays a draft.
  The owner supplies and enters them. Nobody fills them in on the owner's behalf, or guesses them.
  Eight are needed before an invoice can be issued: trading name, legal entity, address, postcode, email, payment terms, how to pay, footer wording.
  Payment terms for a single job have not been decided. All other fields are optional.

## Database change 0022

This is what was expected beforehand.

- **Adds** three tables, three empty columns, 8 links between tables and 6 indexes. It renames, removes and rewrites nothing.
- **Existing records:** for each job added from the website's calendar it writes one row saying which entry the job came from. **The pilot has no such job, so
  no row is expected anywhere.** If one is added first, expect one row for it.
- **What could make it fail:** two such jobs naming the same calendar entry. There are none.

| After it | Expected |
| --- | --- |
| Changes applied, tables | 23 and 37 (`website_booking_source`, `website_booking_mark`, `invoice_remedial` are new and **empty**) |
| Contents of the 34 existing tables | **Identical**, compared by a fingerprint of every row and not only by count. Any difference must be explained by name, such as somebody signing in |
| New columns `invoice_line.remedial_id`, `remedial.completed_at`, `remedial.completed_by` | Present, and empty on every row |
| Links between tables, primary keys, required-field rules, indexes | 90 to 98, 34 to 37, 248 to 257, 138 to 144. None invalid |
| Invoice number sequence | Still unused at 1000 |

Matching counts alone are not proof: a migration that did nothing would match them too.

- **Locks:** a moment on three small tables. All of it runs in one transaction, so it is fully applied or not applied.
- **The build on the pilot now works on the new database.** Its own database tests were run against it: 807 passed and 2 failed. Those 2 only count the tables and changes, and expect the old numbers. The migration tests were left out of that run.

## Settings to look at, by name only

Already on the pilot and unchanged: `DATABASE_URL`, `AUTH_SECRET`, `SCHEDULING_TOKEN_SECRET`, `ACCESS_SECRET_KEY`, `BSCJ_APP_ORIGIN`, `CRON_SECRET`,
`GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_CALENDAR_ID`, `BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID`, `UPSTASH_REDIS_REST_URL`,
`UPSTASH_REDIS_REST_TOKEN`, `RESEND_API_KEY`, `BOOKING_EMAIL_FROM`, `BOOKING_NOTIFICATION_EMAIL`, `BSCJ_DOCUMENT_STORE`, `BLOB_READ_WRITE_TOKEN`.

- `GOOGLE_CALENDAR_ID` and `BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID` must name **different** calendars. That is how the office knows a website booking is not its own to move.
- For the checks afterwards only: `BSCJ_EMAIL_ALLOWED_RECIPIENTS` and `BSCJ_EMAIL_MAX_ACCEPTED`. See `EXTERNAL_ACCEPTANCE.md`.
- Must stay unset: `BSCJ_PAYMENTS_ENABLED`, `STRIPE_SECRET_KEY`, `BSCJ_STUB_PROVIDERS`, `BSCJ_STRIPE_TEST_ACCEPTANCE`, `BSCJ_DISPOSABLE_DB`.

## Checklist

Each "approval" is a separate yes from the owner, on the day.

| | Who | Step | Stop unless |
| --- | --- | --- | --- |
| 1 | Owner | Nobody uses the pilot until step 9 | Agreed |
| 2 | Claude, reading only | Pilot is `a0ddcc1`; `db:status`; fresh baseline of counts and fingerprints | 22 applied, `0022` alone outstanding, no message waiting, no added website booking that was not expected |
| 3 | Owner | Make the restore point: see below | The query on the new branch shows the expected numbers |
| 4 | **Approval 1**, then Claude | From `bscj-work-system` at `0d538d0`: `BSCJ_PILOT=1 BSCJ_PILOT_ENV_FILE=<path to .env.pilot in bscj-gas-website> npm run db:migrate`, once. **The other folder does not have `0022`** and would do nothing | No error. On an error, stop: it undoes itself, so check `db:status` says 22. Do not run it again |
| 5 | Claude, reading only | `db:status`, `db:release-check -- --since <time>`, then the baseline again, compared with step 2 | Every line of the "After it" table above. Then Claude reports before asking for approval 2 |
| 6 | Owner | Sign in to the pilot, still on the old build | It opens as before |
| 7 | **Approval 2**, then Claude and the owner | Claude moves the local `v2-compliance-platform` forward to `0d538d0`. The owner presses **Push origin** in GitHub Desktop, repository `bscj-gas-website`, current branch `v2-compliance-platform` | It says 27 commits to push. It only adds commits to `a0ddcc1`. `main` is not pushed |
| 8 | Claude, reading only | Vercel says Ready; public pages open; office, agency and engineer pages send a signed-out visitor to sign in; the baseline is unchanged | All true |
| 9 | Owner | Sign in. Open Overview, one job, Website bookings and Renewal follow-up. Change nothing | All open |

**What step 7 sets off:** `v2-compliance-platform` is the pilot's production branch, so the push deploys it. The timed job runs every 15 minutes and sends
any message already waiting, which is why step 2 counts them.

## The restore point (owner, step 3)

1. In Neon, open the organisation's **Billing** page and read the plan name.
   - **Free:** a branch cannot be charged for. The limit is 10 per project; on the Branches page, check there are fewer than 10.
   - **Launch or Scale: stop and tell Claude.** The first 10 or 25 branches carry no branch fee, but storage and compute are billed by use.
2. Pilot project, **Branches**, **New branch**. Parent: the primary branch. Data: current point in time. Name: `pre-0022-` and the date. No expiry. Change nothing else.
3. In **SQL Editor**, choose **that new branch**, run this, and send Claude the numbers:

```sql
select (select count(*) from drizzle.__drizzle_migrations) as changes, (select count(*) from job) as jobs,
       (select count(*) from invoice) as invoices, (select count(*) from invoice_line) as lines,
       (select count(*) from payment) as payments, (select count(*) from certificate) as certificates,
       (select count(*) from outbound_email) as messages, (select count(*) from activity) as history;
```

Expected today: 22, 1, 1, 1, 0, 0, 4, 11. It must be taken **before** `0022` and nobody may use the pilot in between.

- Neon's own "restore from history" is a second way back, but it only reaches 6 hours on Free and 1 day by default on paid plans. The branch does not expire.
- A Neon restore replaces everything in the database, keeps the same connection settings, and keeps the replaced copy as another branch. It does not bring
  back files, calendar entries or sent emails. **A Neon restore has never been rehearsed for this project.**
- Prices and limits read from Neon's own pages on 25 December 2026. The pilot's plan has not been seen.

## Going back

**Going back is not always safe.** The previous build, `a0ddcc1`, runs on the new database, but it does not know the new records and can damage them.
In particular, **saving a draft invoice there rewrites every line and drops the link between a further-work charge and its approval.** It also lets the
amount be changed, and it issues the invoice without checking the approval or who agreed to pay.

| When | What is allowed |
| --- | --- |
| Step 4 fails | Nothing to undo. The change is all or nothing. Confirm 22 changes, then find out why before trying again |
| After step 4, before step 7 | Nothing to go back to: the old build is still the one running. Leave `0022` in place |
| After step 7, and **every number below is 0** | Going back is acceptable. Workflows in the stop list stay stopped until the new build returns |
| After step 7, and any number below is not 0 | **Fix forward.** Go back only to stop something worse, such as private details showing or nobody able to sign in, and only after the preparation below |
| The new build saved something wrong, or the fault is in the database | **A forward fix is required.** Going back changes the program and corrects no record |

**The numbers** (Claude reads them first): drafts with further work on them; issued invoices with further work; further work held by an invoice; further
work with a "done" time; recorded payer agreements; test marks; website bookings added or checked since the release; agency emails waiting.

**Preparation if any is not 0:** on the *new* build, discard every draft that has further work on it, and write down the jobs concerned. If the new build cannot
be used to do that, nobody opens Invoices or Billing on the old build at all.

**Stop list while the old build is on**

| Stop | Because the old build |
| --- | --- |
| Editing, saving or issuing **any draft with further work** | drops the approval link and skips the approval and payer checks. The new build then refuses to issue that draft |
| Taking a job off a **monthly** draft | leaves its further work held by that draft, so it would not be charged anywhere |
| Raising an invoice for a job **with further work**, and automatic invoicing | charges the visit only, and says nothing about the rest |
| Moving or cancelling a booking **added from the website** | reports success, but the customer's real entry does not change |
| Adding website bookings | does not record which entry it came from, and ignores test marks |
| Expecting an agency email to go | does not send this kind. It waits for the new build |

Everything else, including ordinary jobs, certificates and drafts with no further work, may carry on.

**How:** Vercel, project `bscj-v2-pilot`, **Instant Rollback**, to the `a0ddcc1` deployment made at **05:04 UTC on 25 December 2026**. There is an earlier one from 04:48
with the same code: **do not choose it**, it was built before the website calendar was linked. Vercel then stops putting new pushes live until the
rollback is undone, so the fix has to be promoted by hand. Leave the database as it is.

**Do not reverse `0022`, and do not restore the database, to undo a bad build.** Reversing it deletes the record of which further work each invoice charged and
which website entry each booking came from. Restoring loses everything written since step 3. Restore only if records themselves are wrong,
and only after counting what would be lost.
