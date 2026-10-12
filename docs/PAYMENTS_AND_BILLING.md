# Payment collection and automatic invoicing — what was built (12 Oct 2026)

**Test mode only. Nothing live.** Provider-connected behaviour has been tested
against a **simulated** Stripe (an in-memory double that follows the documented
contract), not against real Stripe. Owner setup: `docs/PAYMENTS_SETUP.md`.

## Principles

- The **existing BSCJ invoice is authoritative**: number, payer, price, issued
  snapshot, PDF. There is **no Stripe invoice**, no second numbering, no new
  financial dashboard. Stripe-hosted **Checkout** collects the *outstanding*
  amount against that invoice.
- Paid status comes **only** from a signature-verified provider event (or the
  sweep re-reading the session from Stripe's API with our key). A success page, a
  redirect or a click never marks anything paid.
- An issued invoice is never edited. A payment, refund or dispute changes the
  invoice's *settlement* (status `paid` ↔ `sent`/`issued`), computed from payment
  rows; the document and its snapshots are untouched.
- **Money collected ≠ money still payable.** After a refund or a lost dispute the
  invoice is no longer *shown* as paid (the arithmetic is honest), but collection is
  **suspended** by an explicit `refund`/`dispute` billing hold on the invoice: no pay
  link in any message or on the admin page, `/pay` and Checkout refuse
  (`under_review`), queued and future reminders are stopped, open hosted pages are
  closed. An administrator then **resumes collection** (the balance is payable) or
  **voids** the invoice. Refund events that add nothing new (duplicates, older
  cumulative totals) cannot re-suspend a resolved review. Returning surplus money that
  never applied to the invoice suspends nothing. No credit note, no total edit, no
  automatic refund or charge.
- Manual bank-transfer recording (`markInvoicePaid`) is preserved and records
  `paid_via = manual`.
- Certificates are independent of payment. Nothing here reads or writes a
  certificate; no code withholds one.

## How a website booking becomes something to invoice

Traced in code (what is in this repository), not verified on the deployed pilot:

1. `/book` → `POST /api/book` creates the Google Calendar event, sends the
   customer/BSCJ emails, then calls `persistWebsiteBooking`
   (`src/lib/jobs/persist-booking.ts`): one transaction creates the customer, the
   property, the tenancy (if any), and a **job** (`source = website_self`/
   `website_landlord`, `scheduled`, price from the server-side snapshot) with no
   agency (`agent_organisation_id` null) → category **direct**.
2. If the database write fails or the deployment has no database, the booking is
   noted in the reservation store for recovery (`booking-recovery.ts`) and the
   customer is unaffected. **A booking can therefore exist in the calendar and not
   in Postgres.** I cannot tell from here whether the pilot/production website
   deployment has `DATABASE_URL` and the V2 migrations — **do not assume the first
   real £90 booking is in the pilot database; check `/admin/jobs` for its
   reference first.** (Instruction: that booking is handled separately; nothing
   here touches it.)
3. Gaps found, not papered over:
   - A website job is created `scheduled` and **unallocated**. To become
     `completed` an administrator must allocate an engineer who then starts and
     completes it (`completeWork` requires the assigned engineer). There is no
     "complete without allocating". Automatic invoicing therefore starts at
     **completion**, which is the correct trigger but needs that workflow to be
     run for website jobs.
   - A website booking collects the **property** address, not a billing address.
     An invoice needs one and the property address is deliberately never a silent
     substitute. A direct customer's invoice is therefore blocked (with an
     attention row) unless the owner turns on *use the address they booked at* or
     an administrator types one.
   - The £90 bundle (CP12 + boiler service) is priced at £90; its invoice line is
     "CP12 + Annual Boiler Service". Nothing in this pass describes what the
     service includes.

## The pieces

| Piece | Where |
| --- | --- |
| Tables (migration **0015**) | `payment_attempt`, `payment`, `provider_event`, `billing_hold`, `billing_attention`; `invoice.paid_via` |
| Config, payment-link token | `src/lib/payments/config.ts` |
| Webhook signature (manual, per Stripe docs) | `src/lib/payments/stripe-signature.ts` |
| The only Stripe caller | `src/lib/payments/stripe-client.ts` |
| Starting a payment | `src/lib/payments/checkout.ts`, `/pay/[token]` |
| Verified events, refunds, disputes, recovery | `src/lib/payments/events.ts`, `POST /api/webhooks/stripe` |
| Settlement arithmetic | `src/lib/payments/model.ts` |
| Automatic invoicing, sweep, older jobs | `src/lib/billing/automation.ts` |
| Settings, holds, attention, reminders | `src/lib/billing/*`, **Admin → Billing** |
| Receipts and reminders | outbox kinds `invoice-receipt`, `invoice-reminder` |
| Scheduled work | `GET /api/cron/outbox` now runs `runBillingMaintenance()` first |

## Decisions the owner should know about

- **One owner for receipts: BSCJ** (queued on a verified payment, one per
  payment). Stripe's own customer receipts must be switched off in the dashboard.
- **When automation runs**: only when a person marks a job complete, and for jobs
  completed *after* a category's switch was turned on; the sweep retries only
  those. History is listed under *Billing → Earlier jobs* and invoiced only by
  selecting jobs (max 20 per press, typed `INVOICE`, idempotent).
- **Never automatic**: choosing who pays, changing a price, inventing terms,
  refunding or charging anyone. A price that does not match the agreed price, a
  missing payer/address/business detail, a hold, an existing person-started draft
  and any failed step each open a visible attention row instead.
- **Terms differ by category**: direct and agency each have optional payment
  terms/due days/instructions, falling back field by field to the business-wide
  terms, then to nothing (which blocks issuing, as now).
- **Reminders**: nothing scheduled by default. Offsets are days relative to each
  invoice's own due date, chosen by BSCJ, applying only to invoices issued after
  they were configured. Re-checked at send time; stopped by payment, void, any
  hold, or an open dispute. If several have passed, only the latest is sent.
- **Duplicate/odd payments** are recorded (it is real money), applied to nothing,
  and flagged; **never refunded automatically**.
- **Customer payment ≠ bank payout.** Payouts to the bank are not tracked.
- **Data held from the provider**: stored events contain what Stripe sends (which
  can include the payer's name and email). Card details are never seen or stored.

## Deployment order (with migration 0015)

Migrations apply **before** the push: `0014` (document return) then `0015`
(payments). Both are additive; the old build ignores them. `db:status` before:
**16 on disk, 14 applied** (if neither has been applied), `0014` and `0015`
`NOT APPLIED`; after: 16 applied. Environment variables for payment are optional;
without them the application behaves as before.
