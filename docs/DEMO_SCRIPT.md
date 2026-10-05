# Demonstration script — fictional data, disposable database

Nothing here touches the pilot, a real calendar, a real mailbox or a real
customer. Everything is `.example.invalid`. Every step below was walked on
5 October 2026 through the real screens; where a step needed a workaround it
says so.

## Set up (about a minute)

```bash
BSCJ_STUB_PROVIDERS=1 npm run browser:session
```

Starts an embedded disposable PostgreSQL, applies every migration, seeds two
fictional agencies and starts the app on `http://127.0.0.1:3210`. It prints the
agency id. Ctrl-C removes everything.

`BSCJ_STUB_PROVIDERS=1` is what makes tenant scheduling work: without it the
session leaves Google Calendar, Redis and Resend unconfigured (so no calendar
is read and nothing is sent) and the tenant sees "We cannot load available
times". With it, an in-process stub answers those three providers locally;
credentials are throwaway and cannot reach a real service. To process the
outbox, call the worker once:

```bash
curl -s -H "Authorization: Bearer fixture-cron-secret-not-real" http://127.0.0.1:3210/api/cron/outbox
```

Password for every account: `fixture-password-not-a-secret`.

| Who | Sign in at | Email |
| --- | --- | --- |
| BSCJ administrator | `/admin/login` | `admin@fixture.example.invalid` |
| Engineer | `/admin/login` | `engineer@fixture.example.invalid` |
| Agency 1 (Northgate) | `/portal/login` | `agent@fixture.example.invalid` |
| Agency 2 (Rival) | `/portal/login` | `rival@fixture.example.invalid` |

Sign out between roles (button top right). The demo workbook is
`docs/acceptance/xlsx/agency-b-portfolio.xlsx`.

## The script

| # | Role · screen | Do | Expect |
| --- | --- | --- | --- |
| 1 | Admin · `/admin/organisations/<agency id>` | In "Their headings" type `PC` against postcode and `Email` against landlord_email; Save profile. | "Import profile saved". |
| 2 | Agency 1 · `/portal/portfolio/import` | Upload the workbook. | "8 of 8 columns used"; title row shown as skipped; **3 to be added**. |
| 3 | Same | Confirm. | Added 3. Click **Import another file**: the upload form returns. |
| 4 | Same | Upload the workbook again. | 0 to add, 3 already match; Confirm disabled. |
| 5 | Same | Upload a file whose `PC` heading is now "Postal code" and `Email` is "Landlord email". | Warning "does not match its saved settings" naming `PC`, `Email`. |
| 6 | Same | Upload a workbook with two sheets. | "Which sheet holds the portfolio?" — **nothing pre-selected**, button disabled until you pick. |
| 7 | Same | Upload a damaged `.xlsx`, then an old `.xls`. | Plain-English refusal each time; the form stays usable. |
| 8 | Agency 2 · same screen | Upload the workbook. | Refused: "Still needed: postcode" — Agency 2 has no profile. Nothing written. |
| 9 | Agency 1 · property → Book work | Book a CP12 for 3 Bee Street (double-click the button if you like). | One job, £45.00, "Booked — we are arranging the appointment". |
| 10 | Tenant · `/schedule` | Reference + postcode `WV7 7BB`. (A wrong postcode gives a generic refusal and the phone number.) Choose a date, a time, **Confirm this appointment**. | "Your appointment is booked". Double-clicking Confirm books once. |
| 11 | Admin · `/admin/jobs/<id>` | Allocate to "Fixture Engineer". | Status Allocated; appointment and calendar sync shown. |
| 12 | Admin · `/admin/staff/<engineer id>` | Enter a clearly fictional certificate profile (company, address, Gas Safe, ID). | "Saved". |
| 13 | Engineer · `/engineer/jobs/<id>` | **I'm on site**, then **Create gas safety record**. If a draft was started before step 12 it lists what changed — **Update these 6 details**. | Installer block filled. |
| 14 | Engineer · record | Fill the appliance row, safety outcomes, cert number (use `TEST-NOT-VALID-…`), next-due date, **set the date before signing** (changing it clears the signature), then **Sign**, then **Submit for review**. | "Submitted — waiting for the office… It is not issued yet." |
| 15 | Engineer · job | **Work is done**. | Status Done. |
| 16 | Admin · same job | Note "1 waiting for review… the agency cannot see these". Click **Open the PDF to review it** (this enables release), enter the certificate number, inspection date and next-due date exactly as printed, **Release this certificate**. | ISSUED / CURRENT. |
| 17 | Agency 1 · `/portal/jobs/<id>` and the property | Open the certificate; check the property's Compliance box. | PDF opens; "CP12 expires 2027-10-04 · From the gas safety record BSCJ released". |
| 18 | Agency 2 | Fetch the same document, job and property URLs. | 404 for all three (anonymous gets 401). |
| 19 | Admin · `/admin/settings` | Enter clearly fictional business details. | "Saved". |
| 20 | Admin · job → Raise an invoice | Enter a fictional billing address; Save draft; type `ISSUE`; Issue invoice. | `BSCJ-001000`, no edit controls; the job offers no second invoice until this one is voided. |
| 21 | Agency 1 · `/portal/invoices` | Open it. | Outstanding, PDF opens. |

## Not covered by this script (see `docs/READINESS_MATRIX.md`)

Invoice delivery, marking paid and voiding; certificate email delivery;
`/admin/due`; the boiler-service and bundle products; the engineer and admin
screens at phone width.
