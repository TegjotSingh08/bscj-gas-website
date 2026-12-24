# Owner dashboard

24 December 2026. Built and tested on this computer only. **No deployed address runs it.**

## See it with made-up records

```bash
cd ~/Projects/bscj-work-system && npm run owner:local
```

It prints the address (`http://127.0.0.1:3220/admin/login`) and the path of a private file holding the sign-in
details. The password is new each time, readable only by your user account, and deleted when you stop the program
with Ctrl-C. Everything runs on a throwaway database; calendar, email, texts and payments are substitutes. A band
across the top says it is a practice copy. It cannot be run at the same time as the integration tests.

## How sign-in works (nothing new was added)

| | |
| --- | --- |
| Office | `/admin/login`, then `/admin`. Role `admin` sees everything |
| Engineer | Same sign-in page, then `/engineer`. Sees only jobs allocated to them |
| Agency | `/portal/login`, then `/portal`. Sees only its own agency |
| Office account | Created only from a terminal: `npm run admin:create`. There is no sign-up page |
| Agency accounts | Created by the office, inside the dashboard |

Every page and every action checks the session and the role again on the server. The key-safe code is sealed in the
database and shown only on the job page to the office, and to the engineer allocated to that job.

## What each figure means

Months are calendar months in London time. Nothing is estimated.

| Figure | Counts | From |
| --- | --- | --- |
| Today's visits | Appointments dated today, not cancelled | `job` |
| Needs attention | The job list's own "Needs attention" view | `job`, `outbound_email`, `remedial` |
| To arrange | Jobs where the next move is the office's | `job`, `tenancy`, `job_access`, `outbound_email` |
| Certificates to review | Jobs with a record sent in, not released and not returned | `document`, `certificate` |
| **Recorded payments received** | Payments recorded against an invoice, on the day they arrived, less refunds and lost disputes. **The only figure compared with £10,000** | `invoice.paid_on`, `payment` |
| Booked, not finished | Agreed price of jobs with an appointment, not done or cancelled. Not owed yet | `job` |
| Completed this month | Agreed price of jobs finished this month. Work done, not money in | `job.completed_at` |
| Done, not invoiced | Finished jobs on no invoice, any month. A voided invoice does not count as one | `job`, `invoice` |
| Invoices issued this month | Total of invoices issued this month, less voided ones. Asked for, not paid | `invoice` |
| Still to be paid | Issued invoices with no recorded payment, any month | `invoice` |
| Past the due date | The part of "still to be paid" whose due date has gone | `invoice.due_date` |
| Renewals | The Renewals page's figures for 60 days | `compliance_cycle` |

**Left out, and said on the page:** anything done or paid for outside this system, website bookings not recorded
here, costs, wages and tax, invoices marked paid with no date, test card payments, and card payments that did not
match an invoice. **Something that cannot be read says "Unavailable", never £0.**

## Website bookings

See `WEBSITE_BOOKINGS.md`.

## Arranging a visit

**Already there:** an agency chooses how BSCJ gets in when it requests work (contact the tenant, collect keys, key
safe with a code, or somebody lets us in). The tenant gets a private link by email and picks a time. The office can
book, move or cancel, confirm key collection, record keys out and back, and correct access. The engineer sees the
access details only while the job is theirs.

**Added:** a **To arrange** page with one line per job saying whose move it is and what it is; the same line on the job
page; a record of how a call to the tenant went, from four fixed answers; and wording that tells an agency BSCJ
contacts the tenant, and promises a link only when there is an email address.

**Not added, because each needs a decision:** automatic reminders or chasing, texts or WhatsApp, how many times to
try, how long to keep call records, and when to give a job back to the agency.

## Personal details: what is new

| What | Who sees it | Where it is kept |
| --- | --- | --- |
| Website bookings page reads name, phone, email, address, tenant and notes from Google Calendar, and shows name, address, service, price and dates | Office | Nowhere new. Read each time the page opens |
| Call record: which job, which of four answers, who recorded it, when. No free text | Office | `activity` and `audit_event`, with no automatic deletion |
| To arrange shows the tenant's name and phone while they are being asked | Office | Already held in `tenancy` |

No new company receives anything. The calendar read is only a read.

## Making it real

The public website and this dashboard are separate Vercel projects. Publishing one does not publish the other.

| | |
| --- | --- |
| Vercel project | `bscj-v2-pilot` |
| Code | This branch, `work/system-baseline`. Not pushed |
| Database | Needs migrations `0016` to `0021`. It has 16 of 22. This work adds none |
| Your account | **`PILOT_RUNBOOK.md` records an office account already created there.** Do not run `admin:create` for it again: that resets it. Nobody can sign in until the code and database match |
| Setting to add | `BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID`: the public website's calendar, shared read-only with the pilot's service account. Only needed for Website bookings |

In order, each its own approval:

1. Decide the recovery in `PILOT_RECOVERY.md`: go back, or go forward. **Going back restores sign-in to the October
   version, without this dashboard.**
2. Push this branch, as a branch only.
3. Take a database restore point and check it.
4. Apply the six migrations.
5. Deploy this branch to `bscj-v2-pilot`.
6. Share the calendar and add the setting.
7. Sign in and look, changing nothing.
8. Then decide on the website bookings, one at a time.
