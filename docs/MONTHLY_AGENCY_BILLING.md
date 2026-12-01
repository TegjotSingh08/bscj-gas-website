# Monthly agency billing

**Status: implemented and tested locally (1 December 2026). Not deployed, not applied to the pilot, not used with a
real agency.** Nothing was issued or sent for real.

## What it does

| Rule | How it works |
| --- | --- |
| Who is billed monthly | An agency the office has switched to monthly (agency page), for jobs **the agency itself pays for**. Switching on needs the agency to be the invoiced party and a tick that it agreed the terms. Audited |
| What goes on an invoice | That agency's completed jobs of one calendar month (Europe/London completion date) that no live invoice holds |
| Each item | Property address, service (with any additional appliances), completion date, job reference, and the price agreed when the job was taken. Address and price come from the job's own record, not today's property or price list |
| Preparing | Invoices → Monthly billing → one button per agency and finished month. A month still running, or with nothing to bill, creates nothing. Pressing again opens the same draft |
| Held back | Billing hold, no agreed price, price record disagreeing with the job, incomplete address, or already on a single-job draft. Listed with the reason |
| Review | Items are read-only: take a job off, or discard and rebuild. The billing address can be typed. Issuing needs a ticked review of **exactly** the draft shown (any change unticks it) and the typed word ISSUE |
| Re-check at issue | Month ended, agency still monthly, every job still completed, same payer, same address and price, no hold, on no other invoice, totals correct |
| Terms | "Payment due within 14 days of the invoice date.", with the exact due date: 14 calendar days after the London date of issue. Configured days do not apply. Payment instructions come from Business details |
| VAT | None. Not registered: no VAT line, rate, number or wording, and nothing described as zero-rated |
| PDF | Branded layout; "Billing period" in place of a service address; continues over pages with one total and the payment panel on the last |
| Agency | Sees its own invoice in the portal once issued, and downloads the PDF. Drafts and voided invoices are not shown |
| Corrections | Void with a reason and prepare again. The number is kept and never reused; the jobs are released |
| Left out of a month | Offered again under **its own** completion month, as a further invoice |
| Sending | Nothing is issued, emailed or reminded automatically. The app refuses to queue a monthly invoice by email: send the PDF yourself, or the agency downloads it. Payment is recorded by hand |

The suggested answers to the earlier decisions M1 to M4 were built as the owner instructed: the wording above, own-month
for left-out jobs, no single-job invoice for a monthly job, and no email or reminders from the app.

## Not billing twice

- New table `invoice_job`: one row per job on a live invoice, keyed by job, so the database refuses a second one.
  Written in the same transaction as the draft; removed when a job is taken off or the invoice voided or discarded.
- Existing invoices are backfilled into it by the migration; their rows are not altered. A job linked only by an older
  invoice (for example one raised between migrating and releasing) still counts as billed.
- A monthly-billed job cannot be raised on its own. Automatic invoicing, its retry sweep and the older-jobs list skip
  it. A job already invoiced individually never appears on a monthly invoice.

## Also changed, affecting single-job invoices

These close races found while building; the ordinary landlord-paid and direct workflow is otherwise unchanged.

- An issue now fails, with nothing written, if the draft changed or was issued while it was being rendered. Before,
  two issues at once could both report success and leave a second, unlinked document.
- A draft edit or discard that arrives after the issue can no longer alter the issued invoice.
- A draft line can no longer be pointed at a different job.
- The job page, the awaiting-invoice count and the office cancel warning also see jobs billed on a monthly invoice.

## Data and release

Migration `0018_monthly_agency_billing` (additive): `agent_organisation.billing_cycle` (default `per_job`),
`invoice.revision`, table `invoice_job`, one open monthly draft per agency and month, and a rule that a monthly
invoice has a period and no single job. Down file provided. **Apply before the new build serves.** Do not reverse it
once a monthly invoice exists: the previous build cannot see what that invoice charged. See `RELEASE_HANDOVER.md` §0a.

## Verified locally

- Unit tests: month boundaries and both clock changes, line contents and prices, held-back reasons, 14-day due dates.
- Integration tests (`test/integration/monthly-billing.test.ts`, real PostgreSQL, two connections for the races):
  totals with extras and agreed prices; empty and unfinished months; repeated and simultaneous preparation; per-job
  against monthly in both orders; simultaneous issues; removal during issue; issued invoice unchanged byte for byte
  after property, job, price, agency, payer, settings and billing-setup edits; agency isolation for list, page and PDF;
  nothing automatic; 45 jobs over several pages; due dates including an issue just after midnight in summer.
- The safeguards for the draft guard, agency PDF access, job claims and review were each removed in turn and tests failed.
- Migration tests: upgrade from the pilot's 16 applied, backfill over existing invoices, reversal.
- On screen with fictional data: agency switch, monthly list, draft, removing a job, review and issue, the stored
  three-page PDF, the agency portal at phone width with PDF download, another agency refused, the job page notice.

## Not verified, and outstanding

| Item | State |
| --- | --- |
| Neon and Vercel Blob | Not run. The guards rely on a Neon batch being one transaction, as other code here already does |
| Very large portfolios | Tested to 45 jobs; hundreds not timed |
| Office screens on a phone | Not checked |
| First agency | Its agreement to paying itself, monthly, is still to be confirmed |
| Payment instructions on the pilot | Must be entered before any invoice can be issued |
| Emailing and reminders | Not built (decided for now) |
| Card payments | Off. If ever enabled, a monthly invoice gets no automatic receipt: build that first |
| Issue date on single-job invoices | Unchanged: still the UTC day, so an issue between midnight and 1 am in summer is dated the day before |
| Statement of outstanding invoices | Not built. It would list existing invoices and is not a monthly invoice |
