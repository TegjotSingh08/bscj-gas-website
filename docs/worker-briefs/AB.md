# Packages A and B: contracts and ownership (read BRIEF.md first; this file wins where they differ)

Migration 0022 is already written by the lead and is in your base. **Do not edit `src/lib/db/schema.ts`, `drizzle/`,
`test/integration/migration-*.test.ts` or `harness.test.ts`.** If the schema does not suit you, stop and say so.
New tables: `websiteBookingSources`, `websiteBookingMarks`, `invoiceRemedials`; new columns `invoiceLines.remedialId`,
`remedials.completedAt`, `remedials.completedBy`. Read their comments in the schema.

Usage is tight. Read only what you need, use `sed -n` ranges, do not print whole large files, no essays. Commit after each
coherent step (small commits are fine) so that work survives if you are cut off. Your base commit is the branch tip you start on.
Worktree `node_modules` is a symlink to the lead's: never run npm install. Do not run `next build`.
Run your own integration file plus the 1 to 3 existing files named for you, never the whole suite.

## A. Source-aware website bookings. Worktree `build/srcbook`, branch `work/v2-srcbook`
You own: `src/lib/ops/website-booking*`, `src/lib/scheduling/*`, `src/app/admin/website-bookings/**`,
`src/app/admin/jobs/[id]/page.tsx` (small edits) and the appointment panel components it uses, `src/lib/jobs/persist-booking.ts`,
`src/lib/google/calendar.ts` (GET-only additions), `docs/WEBSITE_BOOKINGS.md`, `test/integration/website-source.test.ts`.
Do NOT touch `src/lib/invoices`, `src/app/admin/invoices`, `src/lib/jobs/remedial*`, `src/lib/notifications`.

The defect: a job added from the public website's calendar holds that calendar's event id in `job.calendar_event_id`, and every
scheduling path treats it as this office's own. Moving or cancelling asks Google to delete an id in OUR calendar, gets "not
there", and reports it as cleaned, while the customer's real entry is unchanged.

1. When a booking is added, write `website_booking_source` in the same transaction: event id, `calendar_key` (sha-256 fingerprint
   of the calendar id it was read from, one helper), version, start, end, addedBy, checkedAt.
2. One pure + one loading function decide whether a job's appointment is `own`, `external` or `external_unknown`. It is `own` with
   no source row, or when the recorded `calendar_key` equals the fingerprint of `GOOGLE_CALENDAR_ID`. A null key is NOT own.
3. Refuse at the server, before any write, wherever this office could change an external appointment or its calendar entry: office
   move, cancel appointment, cancel job, the tenant link / reference route, fresh invitations, `syncJobToCalendar`,
   `cleanupSupersededEvent`, `reconcileJobCalendar`, orphan sweeps, and any other path you find by grepping. The calendar
   functions must never write or delete for an external job and must not report success. Starting, completing, assigning an
   engineer, notes, certificates and billing still work. Native jobs behave exactly as now.
4. The job page says why, in plain words: the customer's booking is in the website's calendar, this office can only read it;
   speak to the customer, change the website calendar entry, then press "Check the website calendar".
5. "Check the website calendar" (administrator, `job:schedule`): GET that one event again (by id if the reader can, else the
   existing reader). Compare with the job and the source row and show each difference (time, cancelled, gone, other details
   changed). Nothing is written until a second explicit confirm that carries the version shown; re-read the entry and the job
   at confirm and refuse if either moved. Applying a new time updates job start/end, the source row, an activity row and
   audit in one transaction, conditional on what was read; no calendar write, no message. Applying "cancelled" cancels the job locally by the
   existing rules (no refund, no message, refused if on a live invoice or already started/completed). "Gone" is not proof of a
   cancellation: say so and offer nothing automatic. An unreadable calendar is "could not check", never "no change". A different
   service or price is shown as needing a person, never applied. `external_unknown` with no event id cannot be reconciled: explain.
6. Test marks on the website bookings list: an administrator can mark an entry NOT yet recorded as a job as a test, with a reason,
   by its exact event id; it moves to a collapsed "Marked as tests" section and cannot be added until restored. Restore works.
   Refuse for an entry already recorded. Any counts of bookings to review leave them out. New entries are never marked
   by inference. Audit both. No calendar write. The add path must refuse a marked entry at the server.
Existing files to run at the end: `website-booking-add`, `office-appointments`, `cancellation-notice`.
Tests must prove no calendar write and no outbound message row for external jobs (count the calls in a stub), staleness refusal, double confirm,
wrong roles refused, native move/cancel unchanged.

## B. Billing approved further work. Worktree `build/fwbill`, branch `work/v2-fwbill`
You own: `src/lib/invoices/*`, `src/app/admin/invoices/**`, `src/lib/jobs/remedial*.ts`, `src/app/admin/jobs/FurtherWork.tsx`,
`src/app/admin/jobs/remedial-actions.ts`, `src/lib/payments/*` or billing sweep files only if strictly required,
`test/integration/further-work-billing.test.ts`. For wording only: the portal's and engineer's `FurtherWork.tsx`.
Do NOT touch `src/lib/scheduling`, `src/lib/ops/website-booking*`, `src/app/admin/jobs/[id]/page.tsx`, `src/lib/notifications`.

State facts: `remedialState` "done" = approved (approved_at set, figure fixed at `estimated_cost_pence`), then marked done by the office.
That is the only billable state. "Done on the visit" was within a spending limit and has no approval of an exact amount: never
billable automatically, listed as needing a person. Approved-not-done, declined, withdrawn, asked again, unpriced: not billable, with the reason.

1. `markRemedialDone` also sets `completed_at` / `completed_by`, server side.
2. One pure eligibility function returning, per item, either a billable line (description, exact approved pence, evidence: approved by whom
   and when, done when) or a reason. Items done before `completed_at` existed: billable, evidence says the date was not kept.
3. **Single-job drafts:** when a draft is created, eligible items are added as their own lines after the booked service, with `remedial_id`,
   and claimed in `invoice_remedial` in the same transaction. The original service lines and `quoted_total_pence` do not change; the quote
   comparison must explain the extra as approved further work, not as an unexplained adjustment. For an existing draft, an explicit "Add approved
   further work" button. A further-work line's amount, quantity and job cannot be edited (reject on the server); it can be taken off the draft whole,
   which releases its claim, and is then shown as left off. Editing other lines must keep `remedial_id`.
4. **Monthly drafts:** the same lines appear with their job, using the monthly description style, claimed the same way; taking the job
   off the draft takes them too. Keep the maximum-jobs and maximum-lines rules honest (count lines).
5. **Issue** re-checks inside the existing issue path: every further-work line's item is still "done", its amount equals the approved figure, its claim is this
   invoice; otherwise a plain blocker. Void releases claims exactly as job claims are released. Discarding a draft releases them (cascade).
6. Nothing is ever added to an issued, sent, paid, refunded, disputed or void invoice. Work that finishes after its job's invoice is
   issued is listed as "Needs a separate invoice: not supported yet, deal with it by hand", never silently lost and never added.
7. **Automatic invoicing must not silently start charging further work.** If the billing sweep would raise and issue an invoice for a job that has ANY
   eligible or needs-a-person further work, it must leave that job for the office with a visible reason (use the existing attention/hold patterns), not issue.
8. The draft page shows a preview: original service; each eligible item with its evidence; total; and items not on it and why. Office wording on
   the further work panels must stop saying "not on the invoice" where that is no longer true: once done, it goes on the draft for the office to check.
9. VAT logic, numbering, PDF layout and frozen snapshots stay as they are. Existing issued PDFs are never re-rendered.
Existing files to run at the end: `remedials`, `monthly-billing`, `billing-automation`.
Tests: every non-billable state; exact amount; two concurrent draft creations; single against monthly; void then re-bill; edit attempt on a further-work line;
issue after the item was changed underneath; wrong roles; dashboards count issued money only. Render one synthetic invoice PDF with the existing
generator to `/private/tmp/claude-501/s/934154921450/scratchpad/build/further-work-invoice.pdf` if the test support makes that easy.
