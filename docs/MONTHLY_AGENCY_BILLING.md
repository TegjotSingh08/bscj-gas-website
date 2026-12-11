# Monthly agency billing

**Status: implemented and tested locally (1 December 2026; completed 11 December 2026). Not deployed, not applied to the pilot,
not used with a real agency.** Nothing was issued or sent for real.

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

Migrations `0018_monthly_agency_billing` and `0019_invoice_address_correction` (both additive; 0019 is one nullable column on `job`).
`0018`: `agent_organisation.billing_cycle` (default `per_job`),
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

## 11 December 2026: completion pass

### Dates (single-job and monthly)
Every invoice date is a **Europe/London calendar date**: the issue date, the due date, the month a job belongs to and the
date a payment may be recorded. Before, a single-job invoice used the UTC day, so one issued between 00:00 and 01:00 in
summer was dated the day before. The printed date is now recorded on the invoice at issue (`billing_snapshot.issuedOn`)
and every screen and email reads it. An invoice issued earlier has none recorded and keeps the date its PDF shows (UTC
for single-job, London for monthly); nothing is redrawn and no stored due date changes. Tests: `dates.test.ts`,
`test/integration/invoice-dates.test.ts` (midnight in summer, new year, both clock changes, a server clock in UTC).
**11 December follow-up.** The other places that took "today" as the UTC day are fixed: the end date when a property is
declared vacant with its tenancy ended, the default end date of a tenancy replacement, and the "stops working on" date in
the tenant invitation email. Key-collection windows were already London-aware (the form converts to an instant). Tests:
`test/integration/london-dates.test.ts`, `tenant-scheduling.test.ts`. Tenancies that ended earlier are untouched.

### Paid invoices cannot be voided
An invoice with **any payment history** cannot be voided, so its jobs can never become billable again through a void:
marked paid by hand, paid by card, refunded, disputed (open, won or lost) or carrying money that arrived after
settlement. The check is `status = 'paid'`, `paid_at` set, or any `payment` row. It is enforced in `voidInvoice` itself
(so a direct request meets it), inside the same guarded batch that takes the invoice lock, which a recorded payment also
takes: a payment and a void started together cannot both win. The office page hides the void control and says why. The
refund and dispute attention messages no longer suggest voiding. There is **no credit-note or refund workflow**; a
correction to a paid invoice needs a separate supported process that has not been built. Unpaid invoices void as before.

### Which address prints
| | Draft | At issue | After issue |
| --- | --- | --- | --- |
| Single-job invoice | the property record as it is now | frozen into the invoice (`billing_snapshot.propertyLine`) | frozen; edits to the property never reach it. Invoices issued before the freeze read the record, labelled as such |
| Monthly invoice | the address saved on the job at booking | frozen in each item's text | frozen |

New: **a correction** (job page, or beside each item on a draft): one line with a postcode and a reason, stored on the job
(`job.invoice_address_correction`) and audited. It wins on either kind of draft, rewrites the item on an open monthly
draft in the same transaction, and invalidates a review already ticked. It changes neither the job's property link nor
what was booked, and **never an issued invoice**: to bill the corrected address, void it and prepare a replacement. Where
the booked address and the property record differ, the office is shown both on the draft, on the job and in the monthly
list. A job with no usable booked address is held back until it is corrected.

### Payment and sending limits, enforced per invoice
- A monthly invoice is refused card payment in `checkoutRefusal` (so the pay page and `startCheckout` both refuse), no
  payment link is ever built for it, and money recorded against one anyway opens a billing attention item. None of this
  depends on the payments switch.
- The outbox stands down any invoice email, reminder or receipt row for a monthly invoice, and the reminder scheduler skips it.
- The office invoice page now says separately: **Issued**, **Sent by the app** (queued, or accepted by the email service,
  which is not delivery), **Agency portal** and **Office** downloads (from the security log), and that a hand-sent copy is
  not known to the app. A download is never described as delivery.

### Could the existing invoice email carry a monthly invoice?
**Not safely as it stands.** The outbox row, the worker's job lookup, the "job cancelled" stand-down, the message
(one address, one job reference, a pay link) and the reminder and receipt follow-ups all assume one job. Needed: an
invoice-scoped row handled before any job is loaded (as account emails are); a monthly message (period, number of jobs,
total, due date, no pay link); recipient resolution and stand-down for void and paid; the email budget; the controls on
the invoice page; tests; and a Stage B journey. Until then the office sends the PDF itself.

### Size, text and lifecycle
- One invoice holds at most **200 jobs** (`MAX_MONTHLY_JOBS`). The oldest 200 go on the first draft; the rest are offered
  for a further invoice. A draft over the limit is refused at issue. Why 200: the whole path was tested to that size; the
  renderer itself handles 1,000 jobs in under 100 ms and 1.4 MB, but the office draft page carries every item twice.
- Characters the invoice font cannot print (for example Ł, ź, ŵ) would come out as `?`: the preview reports them and the
  invoice is refused until they are changed, before a number is drawn. The same refusal applies to any text that would not fit.
- A single-job service address may now run to four lines (it was two).
- A claim left behind by a voided invoice (voided by a build that predates the claims table) no longer blocks the job: the
  next draft clears it in its own transaction.
- A voided invoice keeps and shows the address it was issued with (before, its preview dropped it).
- Voiding a draft or issued monthly invoice records the void on every job it charged.
- An issue now draws a number only after the invoice has been checked to print.

### Verified (11 December)
Unit and integration suites, typecheck, lint and production build (see the checkpoint). A 205-job month with long and
unbroken addresses: the stored PDF, 27 pages, was read back two ways (our own parser in the test, and Apple PDFKit) and every
page viewed: 200 distinct job references once each, a table heading, a number and, from page 2, a continuation heading on every page,
nothing outside the page, exactly one total on the last page; the remaining five issued on a further invoice. The office
workflow (prepare, address check and correction, validation, taking a job off, review and issue) was run at 375 px and
390 px with no sideways scroll. Each new safeguard was removed in turn and a test failed.

### Still outstanding
Neon, Vercel Blob and the deployed build are untested; emailing monthly invoices (above); card payment, if ever wanted,
needs a receipt path first; the first agency's agreement to monthly terms; payment instructions on the pilot; whether a
process for correcting a paid, refunded or disputed invoice (a void is now refused for those; nothing replaces it yet).
