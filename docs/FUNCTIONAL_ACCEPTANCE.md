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

## C. Pilot — read-only, after deployment (`docs/RELEASE_HANDOVER.md` §4)

- `npm run db:status` shows **15 of 15** before and after the push.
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
