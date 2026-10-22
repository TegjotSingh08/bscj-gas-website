# Payment collection — owner setup (Stripe **test mode** only)

Short, in order. Nothing here needs a real card, a real customer or live money, and
**live collection is disabled in this build**: a live key is refused in code.

**Never paste a key or secret into chat, a commit, an email or a ticket.** Type them
only into your own terminal (for the isolated test below) or into the hosting
dashboard's environment variables (for a dedicated test deployment).

## 0. The one thing to understand first

**Stripe test mode sandboxes Stripe — and nothing else.** It does *not* sandbox:

- **BSCJ's email.** If Resend is configured, an invoice or receipt for a "test" payment
  is a real email to whatever address is on the customer record.
- **Google Calendar.** A booking made on a deployment that has the calendar
  credentials writes to the real diary.
- **The application database.** A test payment against a real invoice in the pilot
  database marks that real invoice paid.

So test-mode acceptance must run in an environment where **all three are isolated**.
**Do not point Stripe test keys, or a test webhook, at the pilot** (its database holds
real customers and the real TEST specimen, and its email and calendar are live). The
pilot stays payment-disabled until after isolated acceptance, and gets live payment only
through the separate process in §7.

## 1. What the owner must supply (and where)

| Item | Where it comes from | Where it goes |
| --- | --- | --- |
| A Stripe account **in test mode** (a free "sandbox") | stripe.com | — |
| **Secret test key** `sk_test_…` | Dashboard → Developers → API keys (test mode) | your own terminal (Plan A) or the test deployment's env (Plan B) |
| **Webhook signing secret** `whsec_…` | `stripe listen` output (Plan A) or the webhook destination page (Plan B) | the same place as the key |
| Stripe CLI installed (Plan A) | docs.stripe.com/stripe-cli | your machine |
| For Plan B only: a dedicated deployment, an **empty** database, optionally a mail sandbox | see below | its env |

Never share the values with anyone, including in this chat. If a key ever is pasted
somewhere it should not be, roll it in the dashboard.

## 2. Stripe dashboard settings (test mode)

- *Settings → Payment methods*: **Cards** on; **Apple Pay** and **Google Pay** on (they
  appear automatically on a supporting device on Stripe's hosted page).
- *Settings → Emails*: **turn OFF "Successful payments"** receipts. BSCJ sends the one
  receipt; two would confuse customers.
- Disputes/refunds: made in the dashboard; the application only reads them.

## 3. Plan A — recommended: the disposable session, connected only to Stripe's test API

Everything except Stripe stays fake and unreachable: a throwaway database
(embedded Postgres on this machine), **no calendar, no Redis, no email provider** (any
message the app queues just stays queued — nothing can reach a customer or an inbox),
and a temporary document store. It uses fictional records. The all-provider stub
(`BSCJ_STUB_PROVIDERS`) is deliberately **not** used — the harness refuses to combine
them — so the Stripe evidence is real.

In **two terminals** of your own:

```bash
# Terminal 1 — forwards Stripe test events to the local app, prints a whsec_… secret.
stripe login
stripe listen --forward-to http://127.0.0.1:3210/api/webhooks/stripe
```

```bash
# Terminal 2 — type the values yourself; do not paste them anywhere else.
export STRIPE_SECRET_KEY='sk_test_…'
export STRIPE_WEBHOOK_SECRET='whsec_…'      # from terminal 1
BSCJ_STRIPE_TEST_ACCEPTANCE=1 npm run browser:session
```

The harness refuses to start unless the key is a test key and the secret is a webhook
secret, refuses live keys, refuses `NODE_ENV=production`, and refuses any database
other than the throwaway. Sign-in details and a fictional job are printed as usual.

What this proves, and what it cannot: it proves the real hosted Checkout, the real
webhook signature and the real event shapes against this code. It cannot prove email
delivery (none is sent) — see Plan B for that.

## 4. Plan B — only if you also want real email in the loop: a dedicated test deployment

A **separate** hosting project (or preview environment with its own variables), never
the pilot's, with:

- its own **empty** database — a *new* database/branch created from nothing and
  migrated, **not** a Neon branch of the pilot (a branch copies the pilot's data);
- **no Google Calendar credentials** (leave them unset);
- Resend either unset (messages stay queued) or configured with a **sandbox/test
  sender**, and every customer record in it set to an address **you control** (or a
  mail sink). Use only fictional customers; never import a real one;
- the variables: `BSCJ_PAYMENTS_ENABLED=1`, `STRIPE_SECRET_KEY` (test),
  `STRIPE_WEBHOOK_SECRET` (from a webhook destination you create **for that
  deployment's URL**), `BSCJ_PAYMENT_LINK_SECRET` (32+ random characters),
  `BSCJ_APP_ORIGIN`, `CRON_SECRET`, and the document store.

Webhook destination (Dashboard → Developers → Webhooks, *Your account*, *Snapshot*):
`https://<test deployment>/api/webhooks/stripe`, events exactly:
`checkout.session.completed`, `…async_payment_succeeded`, `…async_payment_failed`,
`…expired`, `payment_intent.payment_failed`, `charge.refunded`, `charge.dispute.created`,
`charge.dispute.updated`, `charge.dispute.closed`. (Sandbox deliveries are retried only a
few times over a few hours; the application's sweep recovers anything missed.)

## 5. Switch the behaviour on, deliberately (in whichever environment you are testing)

*Admin → Billing*. Nothing is on by default: per category (direct bookings, agency jobs)
payment terms, due days, optional reminder days relative to the due date, and the
"invoice automatically on completion" switch (applies only to jobs completed afterwards;
earlier jobs are chosen by hand). Nothing is pre-filled.

## 6. The acceptance walk

`docs/FUNCTIONAL_ACCEPTANCE.md`, "Real Stripe test-mode acceptance" — **pending** until
credentials exist. The automated tests use a simulated Stripe and are not that evidence.

## 7. Going live — a separate, later process (not part of this pass)

Not until **all** of these are true, each recorded in writing:

1. BSCJ Solutions is incorporated and its details are on *Business details*; the legal
   identity on invoices is that company's; VAT status confirmed for it. Nothing here
   substitutes another company's identity or tax position.
2. Stripe business verification is completed **by the company**, with its bank account
   (the Tide account) as payout destination. Payouts go to that bank; this system records
   *customer payments* and never claims a payout has arrived.
3. A live-mode webhook endpoint, a live key and a live signing secret exist as
   **separate** values from the test ones.
4. A reviewed code change removes the refusal of live keys (`paymentsConfig`,
   `src/lib/payments/config.ts`) and its tests; it does not happen by setting a variable.
5. Isolated test-mode acceptance (§6) has passed.
6. A single real, small, reversible payment is made and refunded by the owner, and the
   invoice, receipt and Stripe records are reconciled by hand.

## What a refund does here

Refunds are made in Stripe's dashboard. When one arrives (or a dispute is lost) the
invoice is **not** treated as owing the refunded amount. Collection is **suspended**: no
pay link in any message, no Checkout, no reminders (queued ones are stood down), any open
hosted page is closed — until an administrator either **resumes collection** (the balance
is still payable) or **voids** the invoice (nothing more is owed; raise a new one if a
smaller amount is). No credit note is issued, no total is edited, and nothing is refunded
or charged automatically. The issued invoice and the payment history are never changed.

## Decision pending: which payment methods at launch (recommendation, not implemented)

**What the sandbox showed (22 Oct 2026).** The application does not set `payment_method_types`
(`src/lib/payments/stripe-client.ts`), so Checkout offers whatever the Stripe Dashboard's payment
method configuration has on. In the BSCJ sandbox that was Card, Apple Pay, Klarna and Revolut Pay.
Only card was exercised. Klarna and Revolut Pay were **not** paid, refunded or disputed here.

**What is and is not evidenced.** The code ignores a Checkout that completes without
`payment_status = "paid"` and applies delayed-method money only from
`checkout.session.async_payment_succeeded` or the recovery sweep. That is **code and test
evidence only**; no delayed method ran against real Stripe. Refund, dispute and expiry handling
is method-agnostic in code but was only observed for cards.

**Recommendation: launch card-only.** One method that has been run end to end against real Stripe,
nothing to reconcile that has not been seen, and no buy-now-pay-later product attached to a £45
compliance invoice without an owner decision.
- *Card wallets stay.* Apple Pay and Google Pay are card payments presented by the wallet; they
  appear on the hosted page when `card` is allowed and the device supports them (Apple Pay was
  observed in the sandbox). They produce a normal card charge and need no extra handling.
- *Stripe Link* ("Save my information for faster checkout") is a separate Stripe feature that
  appeared beside card. Decide whether to keep it; confirm what the page shows after restricting.

**Where to enforce.**
- *Per Checkout session* (`payment_method_types: ["card"]` in `createCheckoutSession`): recommended.
  It is in the repository, reviewed, covered by a test, and cannot drift when someone changes the
  Dashboard. Cost: a small code change that reverses the current "Dashboard decides" comment, and
  adding a method later needs a deploy.
- *Account configuration* (turn Klarna and Revolut Pay off in the Dashboard's payment-method
  settings): quick and reversible, but invisible to the repository and tests, shared by anything
  else on the account, and changed by a click.
- Best: both — pin in code, and switch the unused methods off in the Dashboard so the two agree.

**Not done, awaiting the owner's decision:** no account setting was changed and the restriction is
not implemented. Re-run S2/S3 on the live-mode equivalent of whichever choice is made.
