# B2B agency product — completion checklist (26 October 2026)

One checklist. Detail lives in `READINESS_MATRIX.md` (evidence per capability), `AGENCY_READINESS.md` (import and profiles),
`AGENCY_MEETING_CHECKLIST.md` (meeting questions **and** the first-agency onboarding sequence, §7), `DEMO_SCRIPT.md` (the
fictional-data demonstration) and `STAGE_B_PLAN.md` (real-email acceptance).

## Completion matrix (29 November 2026) — one current view

Design: the branded visual layer (deep-navy navigation, flame/wordmark, warm-white surfaces) is the real product's, not a demo's: it is scoped CSS in `globals.css` (`.portal-shell` for the agency, `.app-shell` for office, engineer, tenant scheduling and account setup) and ships in every deployment; the demo-only parts are the "Demonstration" chip (`BSCJ_DISPOSABLE_DB=1`), the `npm run demo` harness and fictional seed, and the DEMO watermark (certificate numbers starting `DEMO-NOT-VALID`). The public marketing site is deliberately untouched.

| Journey | Existing evidence | Concrete remaining gap | Action / owner |
| --- | --- | --- | --- |
| Agency account, invitation, sign-in, password recovery | Onboarding/credential tests, browser sign-in, office-only editing of agency contact and billing details (integration tests); every email path under the recipient restriction and send budget | Invitation and reset **delivery** unproven | Stage B |
| Portfolio entry/import, landlord and tenant changes | Import tests (preview/held rows/no write until confirm), browser runs at 375/430/desktop, tenancy history kept | None known | — |
| Renewal visibility and work requests | Due-work tests, dashboard/Renewals, booking validation retention | Renewal interval and reminder policy undecided | Owner decision |
| Occupied coordination; vacant access and key collection | **18 November: full UI journeys on the current code, occupied (tenant schedules) and vacant (key safe, office schedules), through assignment, completion, certificate review, release and agency retrieval**, with simulated Google, Redis and email; 30 vacant-access tests | Live Google/Redis unverified; vacant-key policy undecided | Separate test approval; owner |
| Office scheduling, assignment, engineer access | Same journeys; engineer sees key-safe details only while the job is open (the office keeps seeing them, as the existing policy) | None known in the app; live calendar unverified | Separate test approval |
| Phone certificate: draft, validation, signing, submission, correction, release | Same journeys, including return for correction, re-sign, resubmit and release; real PDF inspected. The refusal to release a record missing the landlord address was read from the screen in that run, not submitted; the server rule has integration tests | Owner's appliance rules implemented (below); two narrow cases open (Q1 and Q3) | Owner |
| Agency document availability and intended delivery | Agency sees only its own released documents; certificate email is queued by the office, never automatic | Certificate email **delivery** unproven | Stage B |
| Invoice: creation, payer selection, issue, download, payment recording, reminders | **29 November: branded invoice (approved master) issued through the app, agency-paid, landlord-paid and two-page**; stored PDFs inspected and byte-identical after later edits to business, agency, payer and property records; office and agency screens show the frozen record, older invoices say the PDF is the record; void keeps the document | Temporary payment destination supplied (entered in the local demo only, not on the pilot); not VAT registered (confirmed 30 November); payment terms for single-job invoices not entered, so those stay blocked; **1 and 11 December: monthly agency invoicing built and tested locally** (14 days from issue, office review, portal retrieval, address correction, UK-calendar dates, no card path; `MONTHLY_AGENCY_BILLING.md`); first agency paying itself provisional; email **delivery** unproven | Owner; Stage B |
| Error recovery, permissions, agency isolation | Isolation tests (access, invoices, renewals, payer), outbox failure/retry, refused-submit retention | None known | — |
| Company identity | BSCJ SOLUTIONS LTD, 17513104 and registered office on the site's legal text, structured data, emails and invoices; no register number or business registration attributed to the company; historical records and the engineer's profile untouched | Gas Safe/insurance position of the new company; ICO registration; live Business details not yet entered | Owner; release step |

Implemented this pass: office, engineer, tenant and account screens now use the same visual layer (the Agencies list, agency page and Reconciliation had no office navigation or sign-out and now have it); per-agency invoice payer (office-only control on the agency page, wording on the agency's booking form, new jobs only, existing jobs/invoices/other agencies untouched, audited; the office job page says "Invoice goes to" when it is not the landlord). **Defect found and fixed during verification (18 Nov):** after issue, editing the payer's record changed the payer name/address shown on the office invoice page and the agency's invoice list and page, although the stored PDF was unchanged; issued invoices now read the frozen payer (invoices issued before the snapshot, and drafts, read the live record as before). Tests: `test/integration/invoice-service-address.test.ts`. Not implemented because it is not a gap: live card payments (Stage C is separate; invoices are paid by the printed details until agreed and verified).

## Decisions already supplied (not reopened)

- A record may be submitted to the office without the landlord's address; the office warning stays.
- A **generated** certificate whose submitted data is missing a known required landlord or managing-agent detail **cannot be released by ticking a confirmation box**: it goes back through correction and regeneration. A tick-box confirmation applies only to an **uploaded** document with no record behind it.
- An explicitly identified managing agent may supply the appropriate details; an agent is never described as the landlord and the property's address is never substituted.
- The first agency paying itself remains **provisional**, pending that agency's confirmation. The global default (the landlord) is unchanged.
- The test inbox is tegjotsingh@hotmail.com.
- **Payment destination (29 November):** the previously supplied account is retained **temporarily**; its exact account holder name is preserved and it is not described as a company-owned or verified company account. BSCJ SOLUTIONS LTD stays the issuer. A company Starling account is intended. The exact values are in `private/payment-details.local.md` (not in git).
- **Appliance rules (29 November):** see "Appliance rules" below. An uninspected boiler needs no heat input or reading.
- **VAT (30 November):** BSCJ SOLUTIONS LTD is **not VAT registered**. No VAT is charged and invoices carry no VAT line,
  rate, number or wording. Not registered is not zero-rated. This is the default when no `business.vat` setting exists.
- **Monthly agency billing (1 December, implemented locally, not released):** for agencies on agreed monthly terms,
  completed jobs the agency pays for are consolidated by calendar month, reviewed by the office and issued after
  month-end, due 14 calendar days after the issue date with that date shown. Nothing is issued or sent automatically.
  Behaviour, evidence and what remains: `MONTHLY_AGENCY_BILLING.md`. Everyone else keeps one invoice per job.

## Questions (one compact questionnaire, 29 November 2026; answered items are not repeated)

| # | To | Question | Blocks | Behaviour today |
| --- | --- | --- | --- | --- |
| Q1 | Owner / engineer | **Open.** When may safety devices and ventilation be N/A? | Confirming, narrowing or conditioning those two choices | The software still offers and accepts N/A for both, carried over from before the rules. **This is not a confirmed permission** |
| Q3 | Owner / engineer | **Open.** What should be recorded when an uninspected appliance's required checks cannot be assessed? | Submitting such a visit; also what N/A may mean on an uninspected appliance | Every check needs one of its accepted answers and nothing is defaulted. Where none is truthful, the editor says keep the draft and speak to the office; no Yes or No should be chosen to get past it. There is no "not assessed" answer. N/A is selectable on five checks, but it is **not** agreed that it means "could not assess" |
| O2 | Owner | **Open, one question.** What payment terms (wording and days) apply to single-job invoices, direct and landlord-paid? Monthly agency terms (14 days from issue, subject to that agency agreeing) are **not** applied to anyone else | Any real invoice; due dates; reminders | None configured |
| O4 | Owner | Under which business, and which Gas Safe registration, is gas work carried out now, and is insurance in the company's name? | Any register number or business-registration claim; certificate company details; the site's "fully insured" wording | Public copy says "a Gas Safe registered engineer" with no number; "insured" wording is unchanged and needs your confirmation; certificates keep the engineer's profile |
| O5 | Owner | Is any agency priced differently from £45 / £60 / £90 (+£15 per extra appliance)? | Agency price lists | List prices |
| O6 | Owner | What CP12 renewal interval applies, and should renewal reminders be sent, and to whom? | Renewal dates and reminders | Dates only from a reviewed certificate; no reminders |
| O7 | Owner | For a tenant with no email: office books for them, phone only, or hold? | A contact rule | Nothing sent; office can book; reference and postcode work |
| O8 | Owner | Vacant keys: may BSCJ hold agency keys, for how long, who confirms collection and return, and should the office keep seeing a key-safe code after a job is complete? | Key-holding rules and retention | Tracked per job; the engineer loses sight of the code at completion; the office keeps it |

Also pending, not questions: the first agency's confirmation that it pays itself; a private `ACCESS_SECRET_KEY` before the
first key-safe record; the company's ICO registration number for the privacy page.

## Scheduling acceptance (18 November 2026)

**What stops scheduling in the demo.** A tenant's (or the office's) appointment list is built from three sources: Google Calendar free/busy and events through a service account (`GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_CALENDAR_ID`), Postgres reservations, and an Upstash Redis store for the 30-minute holds, the daily limit and rate limits (`UPSTASH_REDIS_REST_*`). The demo deliberately sets none of them (and refuses to run with the stubs), so `loadAvailability` reports "not configured" and the tenant page shows the error state. That is an error state, not a scheduling journey.

**The planned Stage B environment has the same limitation.** It sets no Google or Redis variable, so scheduling cannot be proved there either. Stage B proves email, invoice and payment delivery only (and shows the missing-calendar state when a tenant's invitation link is opened).

**Existing evidence, by what it proves**
- *Real code, faked network (local, free):* `BSCJ_STUB_PROVIDERS=1 npm run browser:session` runs the real Google client, hold and lock logic against an in-process stand-in for Google, Upstash and Resend. Operated earlier in the browser: tenant self-scheduling (375px and desktop, wrong postcode, double-confirm gives one booking, no tenant on file) and the office's book/move/cancel controls. This predates the vacant-access feature and the one-design pass.
- *Integration, mocked calendar:* `journey.test.ts` (agency request, assignment, start, completion, upload, release moves the renewal), `office-appointments.test.ts` (booking through the same rules, vacant/arranged-access booking and cancel, move, duplicate click), `vacant-access.test.ts` (30 tests: key safe, keys, requested window, engineer visibility), `release-to-renewal.test.ts`, `release-landlord-details.test.ts`, certificate editor and return tests.
- *Done 18 November 2026:* both journeys (occupied and vacant) were run through the screens on the current code against the faked network, through release and agency retrieval, with another agency refused (404). Simulated providers only.
- *Still not proved:* behaviour against a **real Google Calendar and Redis**.

**Smallest arrangement to close it, in two tiers**
1. **Local, £0, no external resource (can be run without approval): ** re-run `BSCJ_STUB_PROVIDERS=1 npm run browser:session` (or the demo's data) on the current code and record, with real screens: *occupied* (agency books, tenant invited, tenant chooses a time at /schedule, office assigns the engineer, engineer starts and completes, engineer submits the certificate, office reviews and releases, agency sees it) and *vacant* (agency books with keys or key safe, office books the appointment, assignment, completion, certificate, release). Direct database completion is **not** used for this run. It proves the application's logic, not Google.
2. **Only if you want Google itself proved (needs your approval; not requested now): ** a dedicated empty test calendar (a separate Google account or a new secondary calendar, not the operational one), a new service account in a new Google Cloud project with only the free/busy and events scopes, the test calendar shared with that service account alone ("make changes to events"), and one free Upstash Redis database; the values go into a local `.env` or a Stage B project, never chat. Costs: the Calendar API and a Cloud project without billing are free, Upstash's free tier covers it; expected £0. Cleanup: delete the key and project, remove the share and delete the calendar and the Upstash database. The operational calendar is never connected.

**Acceptance plan (what must be shown, and how it is evidenced)**

| Step | Occupied | Vacant | Evidence |
| --- | --- | --- | --- |
| Request and access | Agency books; tenant on file | Agency books with keys or key safe | Existing browser and 30 integration tests |
| Scheduling | Tenant picks a time (hold, daily limit, deadline rules) | Office books the appointment (no tenant invited) | Tier 1 run; Tier 2 for real Google |
| Assignment, start, completion | Office assigns; engineer starts and completes | Same, key-safe code visible to the assigned engineer only | Tier 1 run; existing tests (`journey`, `vacant-access`) |
| Certificate | Phone editor, submit, review, return and resubmit, release | Same, absent recipient on a vacant job | Phone editor was operated in the browser; vacant certificate path **not yet run end to end** (stated limit) |
| Release and agency view | Agency opens only its own released document | Same | Existing isolation tests and browser |

Existing evidence is reused where it is valid; fixture completion is used only for the isolated invoice tests, and is never counted as evidence for these steps.

## Appliance rules (owner-supplied, 29 November 2026)

Workflow rules for what must be written down before a record can be sent to the office. They are not the software judging an appliance safe, and meeting them does not certify regulatory compliance. One list (`applianceGaps` in `src/lib/documents/certificate-draft-fields.ts`) serves the server, the phone editor and the office summary.

| Rule | Behaviour |
| --- | --- |
| Every used appliance row, whatever its type, inspected or not | Inspected: Yes/No. Safety devices, ventilation, visual flue, flue performance, serviced: an explicit Yes, No or N/A. Safe to use: Yes/No. A blank is never an answer |
| Flue type exactly `FL` (structured choice; case and surrounding spaces ignored; other words are not searched) | Visual flue condition set to N/A, with the explanation shown; flue performance left to the engineer. Changing away from `FL` clears that N/A and asks again (done in the editor and A4 sheet where the change is made; the server supplies the N/A on save and refuses a contradiction, but cannot tell an old N/A from a fresh one) |
| Inspected: No | That appliance's written reason (at least one letter; software cannot judge meaning). Safe to use: Yes is allowed with it |
| Safe to use: No | That appliance's written reason; advisory to complete defects and warning notice |
| Boiler not marked "Inspected: No" (type contains the word "boiler") | Heat input (kW), high ratio, high CO, high CO₂. Low readings and operating pressure optional |
| Boiler marked "Inspected: No" | No heat input or combustion reading is required (owner decision, 29 November). The reason and the seven checks still are |
| Explanations | Phone review step, office note beside release, "Appliance notes" on the PDF (existing reason fields) |
| A4 sheet | No longer prefills "Yes" safety answers on a new row; safe to use offers Yes/No; a footnote states the `FL` rule on every record |

**Existing editable drafts** are kept as written and cannot be submitted until the gaps are answered. A stored safe-to-use "N/A" is no longer accepted (the A4 sheet shows it blank). Earlier "No flue" taps stay as typed and are not treated as `FL`. Opening an appliance whose flue type is exactly `FL` with another visual answer sets N/A, which saves and removes the signature.
**Submitted and released records and their PDFs are not rewritten or re-validated;** the office note lists what would be missing today. The landlord-details release rule is unchanged: a generated record without the landlord's (or an identified agent's) name and address cannot be released.
Open: Q1 and Q3. Evidence: `certificate-editor.test.ts`, `draft-summary.test.ts`, `test/integration/appliance-rules.test.ts`; phone editor, A4 sheet and a submitted fictional PDF checked on screen 29 November.

**Commercial preference (pending confirmation for that agency):** the first agency itself paying. No global billing default, existing invoice, VAT position or price has changed.

## Remaining blockers (29 November 2026; every item is PENDING; the product is not finished)

Complete locally, not released: vacant access, the phone editor, the agency portal, one design across roles, frozen
invoice details, per-agency payer, agency details editing, the branded invoice, the company identity update.

1. **Implementation gaps:** none known that block onboarding. Monthly agency invoices are not emailed or reminded from
   the app, by decision. The two cases in Q1 and Q3 wait for an answer. SMS and
   WhatsApp are a planned follow-on (`FOLLOW_ON_TENANT_MESSAGING.md`), not implemented.
2. **Owner:** questions O2 and O4 to O8 above; the first agency's agreement to monthly terms; opening the company bank account and replacing the temporary one.
3. **Owner / engineer:** questions Q1 and Q3 above.
4. **External acceptance:** Stage B (real email, sandbox payment) is proposed in `STAGE_B_PLAN.md`, not approved; real
   Google Calendar and Redis need a separate small test.
5. **Deployment:** `RELEASE_HANDOVER.md` §0a: restore branch, private `ACCESS_SECRET_KEY`, migrations `0016`, `0017`, `0018` and `0019`
   (read-only check 29 November: 16 applied, exactly those two pending, no invoice issued yet), push, Business details,
   smoke checks.

## Status

**Demonstrated** (real screens, disposable database, fictional data; provider behaviour stubbed; phone width where it matters)
- Agency account, own portfolio, per-agency import profile; CSV/XLSX import with preview, mapping, held rows, duplicate protection, no-write-until-confirm.
- Server-priced work request (CP12 £45, boiler £60, bundle £90, +£15/appliance beyond three on the certificate products); double-click → one job.
- Tenant self-scheduling; tenant with no email (explicit screens and recovery); tenant change vs correction; **office-arranged booking, move, cancel**.
- Engineer allocation, visit, certificate submission; **return for correction** and resubmission; admin review and release; agency opens only its own released documents.
- Invoice issue, void/replace, payment recorded; agency sees only its own invoices ("Billed to" wording).
- **Agency renewals view** (new, 26 Oct): scoped to the signed-in agency, overdue / due-in-range / no date, "already in hand", request work; dashboard banner; "Coming soon" tiles removed; all agency screens checked at 375px with no horizontal overflow.
- Booking form now states who is invoiced (the landlord, unless BSCJ agrees otherwise); import page states up front what is **not** supported (PDF, photos, scans, old `.xls`) and the assisted route.
- **Vacant-property access without tenant self-booking** (26 Oct, migration `0016`, not applied on the pilot): occupancy (occupied / vacant / not confirmed) kept apart from access method (arrange with a person, collect keys, key safe, keys held by BSCJ); only the questions for the chosen method; key-collection *request* vs office-*confirmed* arrangement, flexible hours or a requested window, "Keys collected / returned" tracking; key-safe location and code sealed (AES-256-GCM), visible only to the office and the assigned engineer, never to the agency, emails, calendar, certificate, logs or audit (a scan of all 32 tables found no clear text); "Access arranged, awaiting scheduling" is its own state with no tenant invitation; a vacancy declaration never ends a tenancy or moves an appointment. Operated in the browser: occupied booking (unchanged), flexible keys, requested window + office confirmation, key safe + engineer visibility (404 when unassigned), 375px.
- **Phone certificate editor** (26 Oct, no migration): `/engineer/jobs/<id>/record`. Same server draft, signatures, validation, submission and return flow as the A4 sheet (kept as a link). Six steps, one appliance at a time, decimal keypads, nothing pre-answered (outcomes and checks blank; flue type `FL` records N/A for the visual flue condition), validation that jumps to the field, visible save state that says NOT saved on failure/conflict, signature cleared with a notice when a covered field changes, "Nobody was present" for the recipient (name and signature stay blank), preview, direct submit (no download/upload; nothing issued or emailed). Operated at 375px and 430px: readings (one deliberately invalid), two appliances, review, tiny-signature refusal, sign, edit-after-sign, reload/resume, submit, office return, correction and resubmission (original PDF kept). Both PDFs inspected: entered data, certificate number and date present; unanswered checks print blank; no access data in the certificate path.
- Sandbox card payment end to end (card-only configuration), webhook, refund hold/resume, expiry — `FUNCTIONAL_ACCEPTANCE.md` §C.

**Implemented, awaiting verification**
- Stage A authenticated checks on the deployed pilot (needs the owner signed in): `/admin/billing` (payments not configured; automation and reminders off — do not save), specimen job still "1 waiting for review", `/admin/reconcile`, `/admin/due`, agency tenant-correction control.
- **Real email delivery** (invoice, receipt, reminder, suppression, recipient guard) — Stage B, not yet approved or created.
- The deployed-build pay button with and without JavaScript (fixed and verified on a local production build).

**Limits of the new demonstrations** (stated, not hidden)
- The phone-editor run used real taps, drags and typing for the signature, navigation, one reading and several answers; most other fields were set by script events in the same browser. The vacant-property *certificate* path (absent recipient on a vacant job) was not run end to end; the hint text is shown from the declared occupancy.
- Migration `0016` exists and passes the disposable upgrade/reversal tests; it is **not applied to the pilot**. The deployed pilot has neither feature until it is.

**Genuinely missing** (none blocks onboarding a first agency; all are deliberate or deferred)
- Agency-side online payment link and payment status: payments are disabled by design until Stage C; invoices are paid by the printed details.
- SMS/WhatsApp sending to tenants (by design); agency "Support" messaging (replaced by a contact card — phone/WhatsApp).
- Extraction from PDFs/scans (by design, not promised).

**Owner decisions still open** (confirmed items are excluded: product prices and bundle saving, "£45 total" public wording, service area, daily cap,
engineer identity, appointment lengths, same-day messaging).

*Block the Stage B demonstration* (fictional data is used for everything else):
1. The one approved recipient inbox, and authorisation to create the Stage B resources.

*Block real certificate use (not a demonstration):*
2. Appliance rules supplied 29 November; only Q1 and Q3 remain.
3. Whether a record may be submitted without a landlord address, and who supplies it.

*Block onboarding a real agency:*
4. Agent pricing (account prices; `/letting-agents` stays off until then).
5. Billing responsibility per agency: landlord (current default) or agency.
6. Payment terms (issuer supplied; not VAT registered; temporary payment destination supplied, to be entered on the live settings at release), and that agency's agreement to monthly billing if it is to be billed monthly.
7. CP12 renewal interval and reminder policy; policy for tenants with no email.
8. Vacant access: whether BSCJ holds agency keys and for how long, who confirms a collection, key-safe retention after the job.
9. Approval of the concrete 0016 release (fresh restore branch, private `ACCESS_SECRET_KEY`, migrate, push, smoke).

*Later and separate:* Stage C live Stripe (needs a reviewed code change as well as a decision).

## Operational limitations to state to an agency
- One portfolio file at a time, ≤500 properties and 2 MB; CSV or .xlsx only. BSCJ sets the column mapping per agency.
- Tenants reach appointments by email link or reference + postcode; BSCJ can book on their behalf. When the office cancels, the tenant is emailed only if the office ticks the box; otherwise the office rings them. The agency is not emailed: its job page shows it.
- A released certificate is corrected by releasing a new version. Renewal dates move only when BSCJ releases a certificate.
- Online card payment is not available yet; invoices are paid as printed.
