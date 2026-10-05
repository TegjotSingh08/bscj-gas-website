# Demonstration script — fictional data, disposable database

Nothing here touches the pilot, a real calendar, a real mailbox or a real
customer. Everything is `.example.invalid`.

## Set up (once, about a minute)

```bash
npm run browser:session
```

Starts an embedded disposable PostgreSQL, applies every migration, seeds two
fictional agencies and prints the URL and sign-in details. Password for every
account: `fixture-password-not-a-secret`. Ctrl-C removes it all.

| Who | Sign in at | Email |
| --- | --- | --- |
| BSCJ administrator | `/admin/login` | `admin@fixture.example.invalid` |
| Agency 1 (Northgate Lettings) | `/portal/login` | `agent@fixture.example.invalid` |
| Agency 2 (Rival Lettings) | `/portal/login` | `rival@fixture.example.invalid` |
| Engineer | `/engineer/…` | `engineer@fixture.example.invalid` |

External providers (Google Calendar, Redis, Resend) are answered locally; no
message or calendar entry is real. Business details (VAT, bank, invoice terms)
are **empty by design**: the demonstration enters fictional ones in step 9.

## The script

| # | Screen | Do | Expect |
| --- | --- | --- | --- |
| 1 | `/admin/organisations` → the agency | Open Agency 1. Save a profile mapping `PC` → postcode and `Email` → landlord email. | Saved; shown in full on later previews. |
| 2 | Agency 1 → `/portal/portfolio/import` | Upload `docs/acceptance/xlsx/agency-b-portfolio.xlsx`. | One sheet, so no sheet question. Title row above the headings is skipped and shown. 3 properties to add, rows numbered **3, 5, 6** (the spreadsheet's own). Phones read as text, zero intact. |
| 3 | Same | Upload the same file as **Agency 2** (no profile). | Refused, naming the columns that did not match. Nothing written. |
| 4 | Same, as Agency 1 | Confirm. | 3 created. No email sent, no job booked. |
| 5 | Same | Upload the file again and confirm. | 0 created; "already held". Double-clicking confirm writes once. |
| 6 | Same | Rename `PC` to `Postal code` in the spreadsheet and upload. | **"This file does not match its saved settings"** warning naming both headings. |
| 7 | Agency 1 → a property → Book (`/portal/portfolio/[id]/book`) | Request a CP12 on a property. | Priced by the server; tenant scheduling invitation queued. |
| 8 | Tenant link → Admin | Tenant picks a time; admin assigns an engineer. | Job appears on the engineer's list. |
| 9 | `/engineer/jobs/[id]` | Complete work; fill the certificate; sign; submit `docs/acceptance/TEST-NOT-VALID-certificate.pdf`'s connected draft. | Submitted, **not issued**; renewal unchanged. |
| 10 | `/admin/jobs/[id]` (the job's certificate) | Review and release. | Released; renewal date moves only now. |
| 11 | Agency 1 | Open the released document. | Opens. As Agency 2 the same document is refused. |
| 12 | `/admin/settings`, then `/admin/invoices` | Enter fictional details (e.g. VAT "not registered", bank `00-00-00 / 00000000`). Draft, issue, mark paid. | Issue is refused until details exist; an issued invoice keeps its number and cannot be redrafted. |

Steps 7–12 are asserted end to end, against the production services, by
`npm run test:integration` (`journey.test.ts`, `onboarding.test.ts`). Steps
1–6 are asserted by `onboarding.test.ts` ("agency B" block).

## What this script has and has not been used to prove

See `docs/SESSION_CHECKPOINT.md`. The service-level journey is tested; a
click-through of every screen at phone and desktop width has **not** yet been
recorded.
