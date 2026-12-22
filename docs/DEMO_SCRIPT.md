# Demonstration script — fictional data, disposable database

**This script is for the disposable environment only. Do not run it on the
pilot or any live system** — it releases certificates, issues invoices and
sends (stub) email. It touches no real calendar, mailbox or customer, and
everything is `.example.invalid`. The pilot's pending specimen
`TEST-NOT-VALID-ACCEPTANCE-02OCT2026` stays unreleased; the pilot gets only the
read-only smoke check in `docs/RELEASE_HANDOVER.md`.

**Last rehearsed 22 December 2026**: the main script (steps 1 to 24, except 5 to 7)
and the return for correction (R2 to R5) in a real browser. Steps 5 to 7 and the other
sections were last walked by hand between 5 October and 26 October 2026; the
integration suite covers them, but walk them yourself before showing them.

**Which demonstration do you want?**

| | Use | Why |
| --- | --- | --- |
| Three minutes with an agency | `npm run demo` and `docs/DEMO_PACK.md` | Prepared portfolio, nothing to type, 15-second reset |
| The whole journey, or checking a change | this script | Starts almost empty; every record is made as you go |
| No laptop, or something breaks | `docs/demo/fallback/BSCJ-demo-walkthrough.pdf` | Works offline, fictional data only |

The two sessions use the same port and database, so run one at a time.

**What is real in it.** Implemented and running: everything on the screens, the
database rules, PDFs and the separation between agencies. Stubbed: Google
Calendar, Redis and email, which answer locally and reach nobody. Not available,
so do not offer it: online payment, text messages, and live access for agencies.

## Set up (about a minute)

```bash
BSCJ_STUB_PROVIDERS=1 npm run browser:session
```

Starts an embedded disposable PostgreSQL, applies every migration, seeds two
fictional agencies and starts the app on `http://127.0.0.1:3210`. It prints the
agency id. Ctrl-C removes everything; to reset, stop it and start it again.
Open the pages once before presenting, because the first load of each is slow.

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
| 4 | Same | Upload the workbook again. | 0 to add, 3 unchanged. The button reads **Confirm and remember this upload**: confirming adds nothing and records this upload as the latest. |
| 5 | Same | Upload a file whose `PC` heading is now "Postal code" and `Email` is "Landlord email". | Warning "does not match its saved settings" naming `PC`, `Email`. |
| 6 | Same | Upload a workbook with two sheets. | "Which sheet holds the portfolio?" — **nothing pre-selected**, button disabled until you pick. |
| 7 | Same | Upload a damaged `.xlsx`, then an old `.xls`. | Plain-English refusal each time; the form stays usable. |
| 8 | Agency 2 · same screen | Upload the workbook. | Refused: "Still needed: postcode" — Agency 2 has no profile. Nothing written. |
| 9 | Agency 1 · property → Book work | Book a CP12 for 3 Bee Street (double-click the button if you like). | One job, £45.00, "Request received — arranging the appointment". |
| 10 | Tenant · `/schedule` | Reference + postcode `WV7 7BB`. (A wrong postcode gives a generic refusal and the phone number.) Choose a date, a time, **Confirm this appointment**. | "Your appointment is booked". Double-clicking Confirm books once. |
| 11 | Admin · `/admin/jobs/<id>` | Allocate to "Fixture Engineer". | Status Allocated; appointment and calendar sync shown. |
| 12 | Admin · `/admin/staff/<engineer id>` | Enter a clearly fictional certificate profile (company, address, Gas Safe, ID). | "Saved". |
| 13 | Engineer · `/engineer` (the day's list), then the job | **I'm on site**, then **Create gas safety record**. If a draft was started before step 12 it lists what changed — **Update these 6 details**. | Installer block filled. |
| 14 | Engineer · record | Fill the appliance row, safety outcomes, cert number (start it `DEMO-NOT-VALID-`: that prefix is what prints the DEMONSTRATION banner and watermark), next-due date, **the landlord's address** (blank for this customer; without it step 16 is refused), **set the date before signing** (changing it clears the signature), then **Sign**, then **Submit for review**. | "Submitted — waiting for the office… It is not issued yet." |
| 15 | Engineer · job | **Work is done**. | Status Done. |
| 16 | Admin · same job | Note "1 waiting for review… the agency cannot see these". Click **Open the PDF to review it** (this enables release), enter the certificate number, inspection date and next-due date exactly as printed, **Release this certificate**. | ISSUED / CURRENT. |
| 17 | Agency 1 · `/portal/jobs/<id>` and the property | Open the certificate; check the property's Compliance box. | PDF opens; the CP12 due date you entered, "From the gas safety record BSCJ released". |
| 18 | Agency 2 | Fetch the same document, job and property URLs. | 404 for all three (anonymous gets 401). |
| 19 | Admin · `/admin/settings` | Enter clearly fictional business details. | "Saved". |
| 20 | Admin · job → Raise an invoice | Enter a fictional billing address; Save draft; type `ISSUE`; Issue invoice. | `BSCJ-001000`, no edit controls; the job offers no second invoice until this one is voided. |
| 21 | Agency 1 · `/portal/invoices` | Open it. | Outstanding, PDF opens, **Billed to** names the landlord. |
| 22 | Admin · invoice | **Void this invoice** (a reason is required), then **Raise an invoice** again on the job and issue it. Do this before step 23: an invoice with a payment recorded cannot be voided. | Old number stays, marked Void with its reason; the new one gets the next number; the agency lists only the live one. While one is live the job offers no second. |
| 23 | Admin · new invoice | Mark as paid (date + note). | Admin and agency both show Paid; **Void this invoice** is no longer offered. |
| 24 | Admin · job | Under "Send this certificate" tick one recipient, **Queue the email**, run the outbox worker. | One message with the PDF to that recipient only; their checkbox is then disabled; wording says "accepted… not proof of delivery". |

### The agency's renewals view (agency 1)
Sign in as `agent@fixture.example.invalid`. The dashboard shows an **overdue / no date on file** banner and a **Renewals** tab.
Open **Renewals**: counts at the top, then Overdue, Due in the range, No date on file — each line a property and a service, with
"Request work" or, where a job exists, "Work booked", "Access arranged" or "Request received" with its reference. Change the dates and press **Show**; the
default (today to sixty days) is a starting view, not a policy. The rival agency's sign-in shows only its own properties. It
contacts nobody and books nothing.

### A tenant's details corrected vs a different tenant

| # | Role · screen | Do | Expect |
| --- | --- | --- | --- |
| C1 | Agency · property | Open **Correct this tenant's details**. | Name, mobile, email are filled in. The note says it is for the *same person*. |
| C2 | Same | Add the missing email, **Save corrections**. | "Saved. Work already booked… now use these details." No new tenancy appears in the history. A message still waiting for them goes out once at the next worker run. |
| N1 | Agency · property | **Change tenant (someone new has moved in)**; read the note; enter a different person. | The note says booked work stays with the previous tenant until each job is given over. |
| N2 | Agency · job booked for the old tenant | Open it. | "The tenant has changed…" with **Use the current tenant (name) for this job**. The old tenant's `/schedule` lookup now fails with the usual generic message. |
| N3 | Admin · same job | Read the Tenant row and Messages; try **Send the tenant their link again**. | "moved out… not given to the new tenant"; the resend is refused; nothing goes to either occupant. |
| N4 | Engineer · same job | Open it. | Notice instead of the old tenant's number. |
| N5 | Agency · job | Click **Use the current tenant…**. | The job now belongs to the new tenant, the old links are revoked, any appointment is kept (check it with them), and a message still waiting goes to the new tenant once. |

### Tenant with no email address (agency 1, property 3 Bee Street)

| # | Role · screen | Do | Expect |
| --- | --- | --- | --- |
| T1 | Agency · Book work, then the job page | Book the CP12 for a tenant with only a phone number; run the worker. | Job page says no email is on file, nothing has been sent, and how to fix it (Change tenant, or the reference + postcode route at `/schedule`). |
| T2 | Admin · job · Messages | Read the Invitation row; press **Send the tenant their link again**. | "Cannot be sent — no email address on file" with a *What to do* note; the resend is refused with the reference and the `/schedule` route. No second message is queued. |
| T3 | Agency · property → Change tenant | Re-enter the tenant with an email. | Open work follows the new tenancy. |
| T4 | Worker (after the 2-minute retry window) | Run the outbox worker again. | The original invitation is sent once; the appointment confirmation follows once the tenant books. |

### Boiler-service-only and bundle

| # | Role · screen | Do | Expect |
| --- | --- | --- | --- |
| B1 | Agency · Book work | Choose Annual Boiler Service. | £60.00, no appliance count; six appliances stay £60. (CP12 ×6 = £90; bundle ×6 = £135.) |
| B2 | Agency · job page; admin · job page; engineer · job page | Open them. | No "gas safety record" box or generator. Tenant page and invitation say "appointment", not "gas safety appointment". |
| B3 | Engineer | On site → **Work is done**. | Done, with no certificate step. |
| B4 | Admin · invoice | Raise. | Line "Annual Boiler Service", £60.00. A bundle job's line is "CP12 + Annual Boiler Service", £90.00 and it does require the record. |

### Office-arranged appointment (disposable only)

Needs a job with no appointment. The fixture job is already in progress, so for
these steps put a second job in "With the tenant" by hand in the disposable
database (a tenancy with no email, and one with an email), as the 6 October walk
did, or book one from the agency side (step 9) and do not let the tenant book it.

| # | Role · screen | Do | Expect |
| --- | --- | --- | --- |
| A1 | Admin · job → **Book an appointment** | Read the effects list (no email → "no confirmation will go out"). Pick a date and time; **Confirm this appointment for the tenant**. | "Appointment confirmed and written to the calendar." Status Scheduled; Booked by *admin selected*; calendar sync *synced*. Run the outbox worker: with no tenant email the confirmation is *Cannot be sent — no email address on file* and nothing is sent. |
| A2 | Admin · job → Allocate, then **Move the appointment** | Choose another time. | The effects say the engineer comes off. After confirming: Scheduled, **nobody allocated**, new time, old calendar entry gone (`calendar_previous_event_id` empty). |
| A3 | Admin · **Cancel the appointment** | Give a reason (required), tick *fresh booking link* (greyed out with its reason if the tenant has no email), cancel. | "The appointment is cancelled and the job is waiting for a new time. The calendar entry was removed." Job returns to *With the tenant*. The message stays on screen. |
| A4 | Admin · **Cancel the whole job…** | Give a reason; type something other than `CANCEL`, then `CANCEL`. | First: "Type CANCEL to confirm. Nothing was changed." and your reason is still there. Then: Cancelled; controls gone; the History records who and why. |
| A5 | Admin · a job in progress, or one with an issued invoice | Look for the controls. | None for work under way; for a live invoice, cancel-job says "Void it first". |

### Returning a record for correction (disposable only)

| # | Role · screen | Do | Expect |
| --- | --- | --- | --- |
| R1 | Engineer · record | Submit a record (steps 13–14). From a second tab or device that was open *before* submitting, try to save. | Refused: "This record has been submitted to the office… the office can return it to you." The job still shows *submitted*. |
| R2 | Admin · job → under the document waiting for review, open **Something is wrong — send it back to the engineer** | Give a reason; **Return for correction**. | The document leaves "waiting for review" and appears under *Returned for correction* with the reason, who and when; its PDF still opens. Nothing is issued; 0 certificates, no renewal. |
| R3 | Engineer · job and record | Reopen both. | A box with the office's reason. Readings are there; **both signature boxes are empty**; Submit without signing is refused. |
| R4 | Engineer | Correct, **Sign**, **Submit for review**. | A new document is waiting for review; the original stays returned. |
| R5 | Admin | Open the new PDF; release it. | Certificate version 1 issued from the corrected document; renewal moves **now**, not before. |

### Vacant property and the phone editor (26 Oct, disposable only)

| # | Role · screen | Do | Expect |
| --- | --- | --- | --- |
| V1 | Agency · property → book work | Declare *vacant*, choose **Collect keys**, enter address, phone, return instructions and opening hours (or a window). | One job in *Access arranged — awaiting scheduling*; no tenant invitation; keys show *requested*. |
| V2 | Admin · job | **Confirm collection**; then book a slot. | Collection confirmed separately from the inspection; the job moves through the normal scheduler. |
| V3 | Agency · key safe | Choose **Key safe**, enter location and code. | Agency sees "saved", never the code. Engineer assigned to the job sees it; an unassigned engineer gets 404. |
| E1 | Engineer · job → **Create gas safety record** (375px) | Walk Details → Appliances → Checks → Findings → Sign → Review. | Nothing pre-answered; bad reading flagged; Review lists what blocks and taps through to the field. |
| E2 | Engineer · Sign | Draw a tiny mark, then a real signature; change a reading afterwards. | Tiny mark refused; changing a signed field clears the signature with a notice. |
| E3 | Engineer · Review | Preview, Submit (confirm the blank landlord address). | Filed for review; not issued, nobody emailed. Reload resumes the draft. |
| E4 | Admin, then engineer | Return for correction; correct, re-sign, submit. | New PDF with the correction; the original is kept. |

### Landlord address left blank

The engineer can submit a record with the landlord's address blank, but **the
office cannot release it**: the release button refuses, and the record has to go
back with **Something is wrong — send it back to the engineer**. The phone editor
says so and offers **Send as it stands**; the A4 sheet offers **Submit as it
stands**. A missing postcode alone does not stop the release.

Other blanks (received-by name, unentered everyday readings) appear in "Not
answered on the record" beside the release control and do not stop it. Anything the
server would require today is listed separately as "Missing under the current
rules". The property address is never used in place of the landlord's.

Showing this on purpose is a good demonstration of the review step: leave the
address blank at step 14, let step 16 refuse it, return it, and correct it.

## What this script does not claim

Providers are stubbed, so "accepted by the email provider" means the stub accepted it. See
`docs/READINESS_MATRIX.md` for what is observed live versus only demonstrated
locally, and for the open product questions.
