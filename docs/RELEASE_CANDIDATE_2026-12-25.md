# Release candidate for the pilot

Prepared 25 December 2026. **Nothing here has been done, and this document is not permission to do it.**

| | |
| --- | --- |
| Release | The tip of `work/system-baseline`. Claude states the exact commit when asking for approval, and nothing newer is released |
| On the pilot now | `a0ddcc1`, 22 database changes, 34 tables |
| After | 23 database changes, 37 tables |
| Database change | `0022_website_sources_and_further_work_billing`. **It must be on the database before the new code runs.** The new code reads its tables on the job page |
| New settings | None needed |
| Public website | Not part of this. It follows `main`, which is not touched |

## Database change 0022

- **Adds** three tables and three empty columns. It renames, removes and rewrites nothing.
- **Existing records:** an added website booking gets one new row saying which calendar entry it came from. It is recognised only by the
  note its own creation left in its history. If its time has been changed since, the entry is left blank and treated as "not known".
  Every other record keeps every value it had, which is tested on a copy of the pilot's earlier shape.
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
| 2 | Claude, reading only | Pilot is `a0ddcc1`; `db:status`; count jobs, invoices, certificates and messages; count messages waiting | 22 applied, `0022` alone outstanding, no message waiting that nobody expects |
| 3 | Owner | Neon, pilot project: make a branch `pre-0022-<date>` from the primary, at the current time. If Neon says it would cost anything, stop | Claude reads the same counts from it |
| 4 | **Approval 1**, then Claude | `BSCJ_PILOT=1 npm run db:migrate`, once | No error. On an error, stop: it undoes itself, so check `db:status` says 22. Do not run it again |
| 5 | Claude, reading only | `db:status`, then `db:release-check -- --since <time>`. Same counts as step 2 | 23 applied, 37 tables, "Nothing left behind", counts the same |
| 6 | Owner | Sign in to the pilot, still on the old build | It opens as before |
| 7 | **Approval 2**, then Claude and the owner | Claude moves the local `v2-compliance-platform` forward to the approved commit. The owner presses **Push origin** in GitHub Desktop, repository `bscj-gas-website` | It only adds commits to `a0ddcc1`. `main` is not pushed |
| 8 | Claude, reading only | Vercel says Ready; public pages open; office, agency and engineer pages send a signed-out visitor to sign in; counts the same | All true |
| 9 | Owner | Sign in. Open Overview, one job, Website bookings and Renewal follow-up. Change nothing | All open |

**What step 7 sets off:** `v2-compliance-platform` is the pilot's production branch, so the push deploys it. The timed job runs every 15 minutes and sends
any message already waiting, which is why step 2 counts them.

## Going back

| When | Do this |
| --- | --- |
| Step 4 fails | Nothing. It undid itself |
| After step 4, before step 7 | Nothing. The old build runs on the new database |
| After step 7 and before anybody uses the new features | Vercel **Instant Rollback** to `a0ddcc1`. **Leave the database as it is** |
| After the new features have been used | Prefer a fix. Rollback still works, but the old build does not know the new rules. While it is on, do **not** do the things below |

While the old build is back on:

- **Do not move or cancel an added website booking.** The old build would let you, and the customer's real entry would not change.
- **Do not edit or issue a draft that has further work on it.** Saving it there loses the link to the approved item. Discard such drafts before rolling back.
- **Do not raise invoices for jobs with further work.** The old build does not show whether the payer has agreed.
- An email to an agency that was still waiting stays waiting. It goes, if still true, once the new build is back.

**Do not reverse `0022`, and do not restore the database, to undo a bad build.** Reversing it deletes the record of which further work each invoice charged and
which website entry each booking came from. Restoring the branch loses everything written since step 3. Restore only if records
themselves are wrong, and only after counting what would be lost.
