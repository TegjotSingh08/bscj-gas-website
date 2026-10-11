# Payment collection — owner setup (Stripe **test mode** only)

Short, in order. Nothing here needs a real card, a real customer or live money,
and **live collection is disabled in this build**: a live key is refused in code.

**Never paste a key or secret into chat, a commit, an email or a ticket.** They go
only into the hosting dashboard's environment variables (and, for local testing,
an untracked `.env.local`).

## 0. What you are *not* setting up yet

- No live Stripe account is needed to start. A Stripe account in **test mode**
  (a "sandbox") costs nothing and cannot take real money.
- BSCJ Solutions' incorporation is not confirmed. Until it is, **do not complete
  Stripe business verification for it** and do not take live payments. The invoice
  identity, VAT position and bank details stay as configured on *Business details*;
  nothing here changes them and nothing substitutes another company's.

## 1. Create the test account

1. Sign up at stripe.com and stay in **test mode** (the sandbox toggle).
2. *Developers → API keys*: copy the **secret test key** (`sk_test_…`). Treat it as
   a password.

## 2. Settings in the Stripe dashboard (test mode)

- *Settings → Payment methods*: leave **Cards** on; turn **Apple Pay** and **Google
  Pay** on. On Stripe's hosted page they appear automatically on a device that
  supports them — no domain registration is needed for hosted Checkout.
- *Settings → Emails (customer emails)*: **turn OFF "Successful payments"
  receipts**. BSCJ sends the one receipt (see below); two would confuse customers.

## 3. The webhook

1. *Developers → Webhooks → Add destination* → **Your account**, payload **Snapshot**.
2. URL: `https://<this deployment's address>/api/webhooks/stripe` (HTTPS, public —
   use the preview/pilot address, not production, while testing).
3. Subscribe to exactly: `checkout.session.completed`,
   `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`,
   `checkout.session.expired`, `payment_intent.payment_failed`, `charge.refunded`,
   `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed`.
4. Copy the **signing secret** (`whsec_…`).

Stripe retries sandbox deliveries only a few times over a few hours; the
application's own sweep recovers anything missed (it asks Stripe directly about
any payment page that should have finished).

## 4. Environment variables (hosting dashboard, **preview/pilot only**)

| Variable | Value |
| --- | --- |
| `BSCJ_PAYMENTS_ENABLED` | `1` |
| `STRIPE_SECRET_KEY` | the `sk_test_…` key |
| `STRIPE_WEBHOOK_SECRET` | the `whsec_…` secret |
| `BSCJ_PAYMENT_LINK_SECRET` | 32+ random characters you generate (e.g. `openssl rand -base64 36`) |
| `BSCJ_APP_ORIGIN` | this deployment's origin (already required for invitations) |

Also needed already: `CRON_SECRET` and the document store (the existing outbox
and invoices depend on them). Redeploy after setting them.

## 5. Switch the behaviour on, deliberately

*Admin → Billing*. Nothing is on by default:

1. For **direct bookings** and **agency jobs** separately: payment terms (as
   printed), days to due, and — only if you want them — reminder days relative to
   the due date. Nothing is pre-filled; empty means "use the business-wide terms",
   and empty there too means issuing is blocked, as for a person.
2. Tick **Invoice automatically when a job is marked complete** for a category when
   you are ready. It applies **only to jobs completed after that moment**. Earlier
   completed jobs are listed for you to choose, ticking each one.
3. Optional: for direct bookings, "use the address they booked at" as the billing
   address (off by default).

## 6. Prove it with test cards (the part this repository could not do)

The automated tests use a simulated provider. **Only this step shows a real
Stripe Checkout working.** Use Stripe's published test cards (e.g. `4242 4242 4242
4242`, any future date, any CVC) on a *fictional* invoice in the pilot, then check
`docs/FUNCTIONAL_ACCEPTANCE.md` §P.

## 7. Going live — a separate, later process (not part of this pass)

Not until **all** of these are true, each recorded in writing:

1. BSCJ Solutions is incorporated and its details are on *Business details*; the
   legal identity on invoices is that company's. VAT status confirmed for it.
2. Stripe business verification is completed **by the company**, with its bank
   account (the Tide account) as the payout destination. Payouts go to that bank;
   this system records *customer payments* and never claims a payout has arrived.
3. A live-mode webhook endpoint, a live key and a live signing secret exist as
   **separate** values from the test ones.
4. A reviewed code change removes the refusal of live keys (`paymentsConfig` in
   `src/lib/payments/config.ts`) and its tests; it does not happen by setting a
   variable.
5. A single real, small, reversible payment is made and refunded by the owner, and
   the invoice, receipt and Stripe records are reconciled by hand.

Refunds stay in Stripe's dashboard. When one is made the refund, and any dispute,
appear on the invoice and on *Admin → Billing*; the issued invoice itself is never
changed.
