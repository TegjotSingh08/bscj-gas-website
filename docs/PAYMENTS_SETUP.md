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
  deployment's URL**), `BSCJ_PAYMENT_LINK_SECRET` (32+ random characters), `STRIPE_PAYMENT_METHOD_CONFIGURATION` (the card-only `pmc_…` id below),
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

`docs/FUNCTIONAL_ACCEPTANCE.md`, "Real Stripe test-mode acceptance" — **run 22 October 2026** against
the BSCJ sandbox (see the evidence labels there). The automated tests use a simulated Stripe and are
not that evidence.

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
5. Isolated test-mode acceptance (§6) has passed (done for the sandbox on 22 Oct 2026, with the
   limitations recorded there), plus real-email acceptance (Plan B) with controlled recipients.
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

## Payment methods: cards and card wallets only, through a payment-method configuration

*(Replaces the earlier blocklist approach, 22 October 2026. Local, not deployed.)*

**What was established.**
- The application sends **no `Stripe-Version` header**, so its calls use the Stripe account's default
  API version. The only evidence of that version available from here is that every webhook event for
  this sandbox carries `api_version: 2026-09-30.endive`, the same version the Stripe CLI pins. The
  application's own request headers were not directly observed (Stripe's request-log tail returned
  nothing). The CLI is a separate client from the application and is not proof of the application's
  behaviour.
- At `2026-09-30.endive`, `POST /v1/checkout/sessions` with `payment_method_types[0]=card` is
  **rejected** by Stripe: "The `payment_method_types` parameter is no longer supported when creating a
  Checkout Session. Payment methods are now managed from your Dashboard settings." Observed through
  the CLI (which sends that version). With an older version header (`2024-06-20`) the same request is
  accepted — so this depends on the version, and the application must not rely on it.
- Stripe's documentation (payment method configurations) names two per-session controls:
  `payment_method_configuration` (an allowlist the owner defines) and `excluded_payment_method_types`
  (a blocklist). It also says apple_pay/google_pay cannot be excluded per transaction, and that a **new
  configuration starts with every method disabled**. The sandbox's *default* configuration has 16 of 41
  methods on (including Klarna, Revolut Pay, Amazon Pay, Link, Bancontact, BLIK, Pix and Satispay),
  which is why a hand-kept blocklist is the wrong tool: it silently admits whatever is added next.
- **Stripe Link is not card-only.** Stripe's Link documentation says it supports credit and debit
  cards *and qualified US bank accounts*. Card plus Link is therefore not strictly "card". The code
  refuses a configuration with Link on.

**What the code does.** Payment is ready only if `STRIPE_PAYMENT_METHOD_CONFIGURATION` is set to a
`pmc_…` id. Before every Checkout Session is created the application reads that configuration from
Stripe and checks it (`cardOnlyProblems`, `src/lib/payments/method-config.ts`): active, test mode, card
on, **Link described and off**, and **every other method off** — except Apple Pay and Google Pay, which
are card payments and may be on. If anything else is on, or the configuration cannot be read, **no session
is created** (the attempt is recorded `failed: method_configuration_not_card_only`; the payer sees
"not available"). The verdict is cached for 60 seconds. The session is created with
`payment_method_configuration=<that id>`. Covered by unit tests (including the real default
configuration being refused) and integration tests. Nothing is assumed from the ID alone.

**Owner action — one concrete step (sandbox, test mode; nothing existing is changed).** In the Stripe
Dashboard, switch to the *BSCJ Solutions Ltd sandbox*, open *Settings → Payment methods*; in
*Payment configurations* choose ⋯ → **Create a configuration**, name it `BSCJ cards only`, **Save**.
Turn **Card** on (and Apple Pay / Google Pay if wanted); leave Link and every other method **off**; make
sure the configuration is **Active**. Copy its id (`pmc_…`, not a secret) from that page and give it to
me or put it in `STRIPE_PAYMENT_METHOD_CONFIGURATION`. A *live* configuration is a separate object with
its own id, created at Stage C. The Default configuration is not touched.

**Verified in the sandbox (22 Oct 2026, owner-created configuration `pmc_1UTBjk…`, name `BSCJ cards only`).**
The app's own check (`cardOnlyProblems`) accepted it (only `card` on, Link off, active, test mode, not default). A real
payment through the app: the session Stripe created reports `payment_method_configuration_details.id` = that
configuration and `payment_method_types: ["card"]`; the hosted page showed only "Pay with card" (no Klarna, Revolut Pay,
Link box, or Apple Pay — wallets were not turned on in this configuration); a `4242` card paid £45.00; **one genuine
Stripe-delivered `checkout.session.completed` webhook returned 200 and applied exactly one payment** (`paid_via=stripe`),
one BSCJ receipt queued (not delivered). Evidence: `docs/acceptance/stripe-sandbox-2026-10-22-card-only-final.md`.
Apple Pay / Google Pay would need switching on in that configuration; they are card payments and the check allows them.

**Limits.** Delayed-method handling is now dormant code and was never exercised against a real delayed
method. Wallets follow the Dashboard/device; Apple Pay was observed in the sandbox. If Link is wanted
later it is an explicit owner decision with its funding sources reviewed.
