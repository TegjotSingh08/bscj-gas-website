# Functional acceptance checklist — 6 October 2026

Finite, in order. Function first; the visual pass has not started. "Disposable"
means `BSCJ_STUB_PROVIDERS=1 npm run browser:session` (fictional data, stubbed
providers, nothing live). **Do not run any write step on the pilot.** The pilot
specimen `TEST-NOT-VALID-ACCEPTANCE-02OCT2026` stays unreleased.

## A. Already run by the author (re-run to confirm if you doubt it)

| Gate | Result at the commit that carries this file |
| --- | --- |
| `npm test` | 2483 / 2483 |
| `npm run test:integration` | 379 / 379 (one process) |
| `npm run typecheck` | clean |
| `npm run lint` | 0 errors; 1 old warning (`outbox.test.ts:299`) |
| `npm run build` | OK |
| Upgrade `0013 → 0014` with the owner's `npm run db:migrate` on a database staged exactly as the pilot, with documents and a submitted draft already in it | passes; every earlier ledger row untouched; repeat run is a no-op; down file leaves documents and drafts alone |

## B. Disposable walk — the two new workflows (owner acceptance)

Steps are in `docs/DEMO_SCRIPT.md` ("Office-arranged appointment" A1–A5,
"Returning a record for correction" R1–R5). Pass means **every Expect line
holds**; in particular:

1. **B1 Book** for a tenant with no email works, nothing is sent, and the Messages
   box says the confirmation cannot be sent and why.
2. **B2 Move** of an allocated job takes the engineer off, leaves one calendar
   entry (the new one), and says so before you confirm.
3. **B3 Cancel the appointment** returns the job to *With the tenant*, removes the
   calendar entry, requires a reason, and offers a fresh link only if the tenant
   has an email.
4. **B4 Cancel the job** needs a reason and the typed word, keeps what you typed
   if refused, ends the job, and is refused with a live invoice or work under way.
5. **B5** Both cancels leave **nothing sent to anybody**; the office tells the
   tenant and the agency.
6. **B6 Phone width (375px)**: the controls, the date/time picker, the return
   form and the engineer's notice are usable without sideways scrolling.
7. **B7 Submitted means submitted**: a save from a second device after submission
   is refused and the job still says submitted.
8. **B8 Return** keeps the original (opens, listed with reason/who/when), is no
   longer waiting for review, issues nothing, moves no renewal.
9. **B9 Correct** shows the engineer the reason; readings are kept; **both
   signature boxes are empty**; submitting without signing is refused.
10. **B10 Resubmit → review → release**: the new document is waiting for review;
    release makes certificate version 1 from it; the renewal moves then and not
    before; the agency never saw the returned one.

### B — acceptance result (6–7 October 2026)

Evidence types: **Browser** = real screens on the disposable app, stub providers,
desktop or Chromium *emulated* 375px; **IT** = integration test on a real
database; **Layout** = no horizontal overflow at 375px (emulation, mouse and
script clicks, synthetic pen events on the signature pad — **no real touch
device or real finger was used anywhere**).

| Item | Browser | IT | Notes |
| --- | --- | --- | --- |
| B1 Book, no tenant email | ✔ desktop | ✔ | Worker run: "Cannot be sent — no email address on file" |
| B2 Move allocated job | ✔ 375px emulated | ✔ | Engineer off; old calendar id cleared in DB |
| B3 Cancel appointment | ✔ desktop + 375px | ✔ | Fresh-link box disabled with reason when no email; enabled and queued when email |
| B4 Cancel job | ✔ desktop (wrong word refused, reason kept; calendar removed) | ✔ | **Refusals for a live invoice and for `remedial_required` are integration-only.** An in-progress job shows no controls (browser) |
| B5 Nothing sent about cancels | ✔ 7 Oct: confirmation sent, job cancelled, worker run → no new row | ✔ | |
| B6 Phone usability | Layout only | — | No overflow; **not touch-tested** |
| B7 Submitted stays submitted | ✔ (409 `submitted` at the current revision, both runs) | ✔ | |
| B8 Return keeps original | ✔ original PDF still 200, 1,262,552 bytes, listed with reason/who/when; nothing waiting; 0 certificates | ✔ | |
| B9 Correct | ✔ 375px emulated: reason box, readings kept, both signatures empty, submit refused unsigned (client message; the server-side refusal is IT) | ✔ | |
| B10 Resubmit → review → release | ✔ new document (1,282,913 bytes, different hash) waiting; released as v1; renewal moved only then | ✔ | Agency, signed in: released document 200 and the only link on its job page; returned original and the two fixture PDFs 404; before release the original was 404 and the job page showed no certificate |

Not demonstrated in a browser: return-versus-release race (IT, 6 rounds),
release of a returned document by a crafted request (IT), and the
phone-width *release* screen. The PDF "open before release" gate was satisfied by
a scripted click, with both PDFs fetched and checked separately.

**Result: accepted for function**, subject to the owner repeating §B in the
disposable environment and the deployment steps below. No blocker was
reproduced in this pass; no code changed.

## C. Pilot — read-only, after deployment (`docs/RELEASE_HANDOVER.md` §4)

- `npm run db:status` before the migration: 15 on disk, **14 applied**, only
  `0014` `NOT APPLIED`; after `db:migrate` and before the push: 15 applied, "Up to
  date".
- The deployment SHA equals the pushed head; the usual pages load.
- The specimen's job still shows *1 waiting for review*. It now also shows
  **Something is wrong — send it back to the engineer**. **Look, do not press it.**
- An existing job page shows **Arrange or change the appointment** only where an
  act is allowed (nothing for a job already in progress). Do not press anything.

## D. Optional live verification — **writes to the real calendar and mailbox**

Only if you choose to, only with a throwaway job you create for the purpose, and
only after C passes. None of this is needed to accept the code.

- Book, move and cancel its appointment and confirm the **real** Google Calendar
  shows exactly one entry after each step and none after the cancel.
- Confirm a real tenant confirmation email arrives (or that none is sent when the
  tenant has no email).
- Return and resubmit a throwaway record; never the specimen.

## E. Open decisions (not defects)

- Whether a **released** certificate should be reopenable for correction by the
  engineer (today: release a new version; the engineer uploads a PDF or the
  office releases the correction).
- Whether the office should tell the tenant/agency automatically about a
  cancellation (today: nothing is sent; the page says so).
- Owner configuration items already listed in `docs/READINESS_MATRIX.md`.

---

# Payment collection and automatic invoicing (12 October 2026)

**Evidence classes.** *SIM* = automated tests against a **simulated** provider
(in-memory Stripe double + webhooks signed with Stripe's documented algorithm). *IT*
= integration test on a real database. *BROWSER* = real screens, disposable app,
payments **not** connected. *STRIPE* = real Stripe test mode — **none exists yet**;
that needs the owner's test account (`docs/PAYMENTS_SETUP.md`). **A passing SIM/IT
suite does not demonstrate a real Stripe Checkout.**

## A. Author-run (this pass)

| Gate | Result |
| --- | --- |
| `npm test` | 2519 / 2519 |
| `npm run test:integration` | 455 / 455 (incl. 49 payment, 25 automation, migration 0015 upgrade/rollback) |
| typecheck / lint / build | clean / 0 errors (1 old warning) / OK |
| BROWSER | `/admin/billing` renders at desktop and 375px (no overflow); settings save and stamp "on since"; `/pay/<bogus>` is 404 and the webhook is 503 while unconfigured |

## B. Independent of Stripe (accepted on SIM/IT evidence; owner may re-walk in the disposable session)

1. **B1** Marking a job complete with automation OFF invoices nothing; manual draft/issue/paid unchanged.
2. **B2** ON for a category: the existing invoice is issued at the agreed price and its email (PDF attached, pay link if configured) is queued; one invoice and one email however many triggers.
3. **B3** Jobs completed before switching on are never invoiced by the sweep or a new completion; they are listed, and only selected jobs are invoiced (max 20, typed `INVOICE`, idempotent, also when pressed twice at once).
4. **B4** Missing payer/billing address/email/business details, a hold (job, agency or payer), a person-started draft, a price that differs from the agreement, or a failed issue each leave a visible attention row (Admin → Billing) and never a silent failure; fixing it lets the sweep finish on the same draft and number.
5. **B5** Direct and agency jobs take their own payment terms (field-by-field fallback); the property address is a billing address only if explicitly configured for direct bookings, never for agency jobs.
6. **B6** Reminders: none by default; configured offsets queue once per invoice, only the latest if several passed, only for invoices issued after setting them; payment, void, a hold or a dispute stop them at queueing and again at sending.

## C. Needs real Stripe test mode (`STRIPE`) — **not yet done; blocks provider-connected acceptance only**

1. **P1** With the pilot configured (`docs/PAYMENTS_SETUP.md` §1–5) and a **fictional** invoice emailed to yourself, the email's **Pay invoice** link opens a page showing only the invoice number and amount.
2. **P2** **Pay by card** opens Stripe's hosted page for exactly the outstanding amount; the test card `4242…` succeeds; Apple/Google Pay appear on a supporting device.
3. **P3** Within about a minute the invoice shows **Paid (card, provider-confirmed)** with the payment reference, one receipt arrives from BSCJ and **none from Stripe**.
4. **P4** Landing on the return page *before* the webhook shows "confirming", not "paid".
5. **P5** Decline card `4000 0000 0000 0002`: the page lets you retry; the invoice stays unpaid.
6. **P6** Stripe dashboard → refund the payment: the invoice shows owing again and a refund flag appears in Billing; the invoice document is unchanged.
7. **P7** Webhook delivery log shows `200` for each event; resending one in the dashboard changes nothing.
8. **P8** A live key in the environment is refused (Billing shows "Live collection is disabled").

## D. Not part of this acceptance

Live Stripe, BSCJ Solutions' verification and bank, VAT for the new entity, agent pricing, and the first real £90 booking (handled separately; not touched).
