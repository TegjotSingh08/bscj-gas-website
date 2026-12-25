# Checks on the real services: ready to run, not run

Written 25 December 2026. **Nothing here has been carried out, and this document is not permission to carry it out.** Each check
needs the owner's yes for that check, on the day.

Environment for all: the pilot, `https://bscj-v2-pilot.vercel.app`, project `bscj-v2-pilot`, Production. Its calendar is the
separate "BSCJ PILOT, TEST" calendar. Never use the website's own calendar, `www.bscj-solutions.com`, or the two real bookings
(references ending 96 and P0). Run them in this order and stop at the first surprise.

**Before the first one, once**

| | Who | Step |
| --- | --- | --- |
| 1 | Owner | Name one inbox you control. In Vercel, Production only: `BSCJ_EMAIL_ALLOWED_RECIPIENTS` = that address, `BSCJ_EMAIL_MAX_ACCEPTED` = 4. Redeploy. Anybody else is then refused before a request is made |
| 2 | Claude, read-only | `BSCJ_PILOT=1 npm run db:status`; count jobs, invoices and waiting messages; note the time |
| 3 | Owner | Create agency "Acceptance Lettings (TEST)", one property at a BSCJ-owned address, and a tenant called "Test Tenant" with your inbox |

Emails to other people are refused and will show as failed while the first setting is on. Take it off again at the end.

## 1. One email arrives

- **Do:** in Renewal follow-up, choose the test agency and property. The page must show the named inbox and the button must say "Create 1 job and send 1 link". Press it once.
- **Side effects:** 1 email to the named inbox. **Most allowed: 1 message, 1 request.** No text messages.
- **Passed when:** it is in the inbox (say if it went to spam), the sender name is right, the link opens the test job on the pilot
  address, and the office shows it as accepted by the provider. "Accepted" on its own is not a pass.
- **If it does not arrive in 20 minutes:** stop. Do not press send again; read the message's state first.
- **Clean up:** keep the job for check 2.

**1b, only once the next version is on the pilot. One email to an agency.** Give "Acceptance Lettings (TEST)" the same named inbox. On a
test job, record further work, enter £1.00 and ask the agency. Under **Tell the agency**, read the email and send it. **Most allowed: 1 message.**
Passed when it arrives once, reads the same as the preview, holds no price, and its link asks for a sign-in. Then decline the work. While it is waiting, the job page should say who pays is not settled, because the test landlord is billed.

## 2. Book, move and cancel in the test calendar

- **Do:** from the link, choose a weekday time at least two days away. In the office move it once, then cancel the appointment
  with "email them" unticked. Then cancel the job.
- **Side effects:** 1 entry made, 1 made and 1 removed by the move, 1 removed by the cancellation, all in the PILOT calendar. Two
  30-minute holds in Redis, which end by themselves. **Most allowed: 2 calendar entries, 2 confirmation emails to the named inbox.**
- **Passed when:** the owner sees each change in the PILOT calendar within a minute; the old time is offered again; the website's
  calendar has not changed; the job's timeline shows booked, moved and cancelled once each.
- **Clean up:** the PILOT calendar has no entry for the test job. If one is left, note its time and tell Claude before deleting it.

## 3. A certificate comes back out of private storage

- **Do:** on a second test job, the owner uploads a one-page PDF headed "TEST, NOT A CERTIFICATE". Do **not** release a gas safety record
  for a visit that did not happen. Open it as the office. Then try the same address signed out, as the engineer of another job, and as another agency.
- **Side effects:** 1 private file. No email. **Most allowed: 1 upload, 6 opens.**
- **Passed when:** the office gets the same file (same size); each of the others is refused and no storage address appears in the browser.
- **Not covered:** the released-certificate ZIP. Prove that at the first real release.
- **Clean up:** remove the test file from the job through the office, if the screen allows it; otherwise leave it, labelled TEST.

## 4. The engineer's own phone

- **Do:** a third test job, given to the engineer. On their own phone, on mobile data: sign in, open the job, start it, record one
  item of further work, begin a certificate, lock the phone for ten minutes, carry on, sign with a finger, and stop **before** sending for review.
- **Side effects:** a draft certificate and one further-work item on a test job. No email, no release, no invoice.
- **Passed when:** nothing typed is lost after the lock; every field can be reached without zooming; the preview can be read; the
  engineer says which boiler fields they could not honestly fill in. **Write their words down: those answers are still needed.**
- **Clean up:** withdraw the further work and cancel the job.

## 5. Restore rehearsal (separate: agree it on its own)

**What it covers:** whether the database can be brought back. Not files, calendar entries, settings or emails. **Cost:** Neon counts extra branches and their
storage towards the plan, and may charge beyond what the plan includes. Which plan the pilot is on has not been checked. The owner looks
at Neon's Billing page first and says what it shows; Claude does not guess.

- **Do:** in Neon, look at whether the plan already allows another branch at no cost. **If it would cost anything, stop.** Otherwise make a
  branch called `restore-test-<date>` from an earlier time. Point nothing at it. Claude reads counts from it with a private file only the owner makes.
- **Side effects:** 1 temporary database branch. The pilot keeps using its own database.
- **Passed when:** the branch opens, shows the number of changes and records expected for that time, and the owner has written down how
  long it took. This proves the database only. It does not restore files or calendar entries.
- **Clean up:** the owner deletes that one branch, checking the name twice. Keep `pre-0016-2026-12-25`.

## After all of them

Remove the two email settings, redeploy, and count again: the only new rows should belong to "Acceptance Lettings (TEST)". Switch that
agency off. Record each result, with the date and who saw it, in `PLATFORM_REVIEW_2026-12-25.md`.
