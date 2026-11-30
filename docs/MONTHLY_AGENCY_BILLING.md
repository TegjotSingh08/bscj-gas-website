# Monthly agency billing

**Status: requested direction, proposed terms. Not implemented, not tested, not approved for release** (30 November
2026). Written from a reading of the current code. Nothing here has been run.

## Proposed terms (owner)

- Group eligible completed, unbilled jobs for each agency-paid account by calendar month.
- The office reviews and issues the monthly invoice after month-end.
- Payment is due 14 calendar days after the actual issue date, with the exact due date shown.
- Each item identifies the property, service, completion date and job reference.

## What the invoice model already supports

| Need | Existing support |
| --- | --- |
| Many jobs on one invoice | `invoice_line` has its own `job_id`; `invoice.primary_job_id` may be null |
| A billing period | `invoice.period_start` and `period_end` exist and are unused |
| Agency-paid jobs | `job.billing_customer_id` is fixed at booking to the agency's payer record (a `letting_agent` customer) |
| Property, completion date, reference | `job.property_snapshot`, `job.completed_at`, `job.reference`; the price from `job.price_snapshot` |
| Item text | A line description holds 400 characters and wraps over several lines; the branded PDF paginates |
| Exact due date | Issue computes it from the configured days, freezes it and prints it |
| Frozen record | Lines, payer, issuer, terms and PDF are fixed at issue |

## What stops it today

1. **Double billing.** The only database guard is "one live invoice per `primary_job_id`". A monthly invoice has no
   primary job, so the same job could be billed again on it or after it.
2. **"Already billed?" checks** (awaiting-invoice count, automatic invoicing, its retry sweep, the older-jobs list, the
   office booking check, the job page's invoice list) all read `primary_job_id` only.
3. **Automatic invoicing** is per job and its "agency" category includes agency-paid jobs.
4. **The draft editor** is built for one job: it keeps 12 lines (anything beyond is dropped on save) and re-attaches
   lines to the primary job, so saving a monthly draft would lose its job links.
5. **Terms** are set per category (direct or agency). The agency category also covers landlord-paid agency jobs.
6. **Dates** use the UTC day: an issue between midnight and 1 am in summer time is dated the previous day.
7. **Email and reminders** require a single job; a monthly invoice would be refused for email and skipped by reminders.
8. **Agency PDF access** requires the document's job to belong to the agency. An invoice document with no job is
   refused to the agency (the office can open it).

## Smallest implementation

Treat "the job's payer is its agency's own payer record" as the monthly account. No new per-agency setting, and no
change to how the payer is chosen or stored.

1. **One additive migration:** a table `invoice_job` (`job_id` primary key, `invoice_id`). A row means "this job is on a
   live invoice", so the database itself refuses a second one. Backfill from existing non-void invoices; no invoice
   row is altered. Per-job and monthly drafts insert it in the same transaction as the draft; voiding removes it;
   discarding a draft cascades. If the transaction hits a taken job, no draft is created.
2. **Eligibility** for one account and month: completed (Europe/London date of `completed_at`), payer is that agency's
   payer record, no `invoice_job` row, no billing hold, price snapshot agreeing with the job's price. Anything left out
   is listed with its reason. A job with an existing draft or issued invoice is never included.
3. **Draft:** one line per charge from the stored price snapshot, each naming service, property, completion date and job
   reference; period saved on the invoice. Lines are read-only. To correct one, the office removes the whole job or
   discards and rebuilds the draft.
4. **Issue:** the existing issue path, plus: refused until the month has ended; 14 days and the wording held in a
   monthly-only setting (the category terms stay as they are); issue date taken in Europe/London; the period printed
   in the invoice details box.
5. **Stop the per-job route for monthly accounts:** manual "raise invoice" explains the job is billed monthly, and
   automatic invoicing skips it. The "already billed?" checks above read `invoice_job`.
6. **Screens:** one office list (account, month, jobs, total, create draft), the existing invoice page showing the
   items, and the job page linking to the monthly invoice. Payment is recorded by hand as now.
7. **Agency access:** for an issued invoice with no single job, check the organisation on the invoice and its document
   instead of the job's, so the agency can open the PDF in its portal. Other agencies and engineers stay refused.

**Second step, only if wanted:** emailing the monthly invoice and reminding about it from the app (the outbox needs an
invoice message that has no single job). Until then the office sends the PDF itself or the agency downloads it.

## Not changed

Landlord-paid and direct jobs keep one invoice per job, with their own terms. Issued invoices, their PDFs, numbers and
frozen payer and issuer details are not touched. Existing per-job invoices for agency-paid jobs remain valid and keep
those jobs off any monthly invoice. Changing who pays for an agency still affects new jobs only.

## A statement is not this

A statement would **list invoices already issued** and what is outstanding. It creates no charge, takes no invoice
number and changes no due date. It must not be titled or worded as an invoice, and it is not part of this proposal. A
monthly invoice **is** a new invoice, and charges only jobs that are on no other live invoice.

## Tests needed before release

The same job cannot reach two live invoices (including two drafts created at once, and per-job against monthly); void
and rebuild; the owning agency opens the monthly PDF and no other agency or engineer can; month boundaries in both clock seasons; issue refused before month-end; due date exactly 14 days after the
London issue date; more than 12 jobs and multi-page output; landlord-paid and direct behaviour unchanged; backfill and
down migration; frozen content after later property, payer and settings edits. Apply the migration before the new code
serves, and raise no invoice between the two.

## Decisions still needed

| # | Question | Suggested |
| --- | --- | --- |
| M1 | Exact terms wording to print | "Payment due within 14 days of the invoice date." |
| M2 | A job left out of its month (completed late in the records, held, removed from a draft, or older than this feature): further invoice for its own month, or carried into the next? | Its own month, so the printed period stays true |
| M3 | May the office still raise a single-job invoice for a monthly account when asked? | No, until a real need appears |
| M4 | Is email and reminding from the app needed for the first month? | No: portal download, sent by the office |
