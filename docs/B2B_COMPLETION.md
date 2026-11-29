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
| Phone certificate: draft, validation, signing, submission, correction, release | Same journeys, including return for correction, re-sign, resubmit and release; real PDF inspected. The refusal to release a record missing the landlord address was read from the screen in that run, not submitted; the server rule has integration tests | Jagjeet's N/A and uninspected-boiler rules **unresolved** | Jagjeet |
| Agency document availability and intended delivery | Agency sees only its own released documents; certificate email is queued by the office, never automatic | Certificate email **delivery** unproven | Stage B |
| Invoice: creation, payer selection, issue, download, payment recording, reminders | **29 November: branded invoice (approved master) issued through the app, agency-paid, landlord-paid and two-page**; stored PDFs inspected and byte-identical after later edits to business, agency, payer and property records; office and agency screens show the frozen record, older invoices say the PDF is the record; void keeps the document | Bank details, payment terms, VAT unconfirmed (real invoices cannot be configured honestly yet); first agency paying itself provisional; email **delivery** unproven | Owner; Stage B |
| Error recovery, permissions, agency isolation | Isolation tests (access, invoices, renewals, payer), outbox failure/retry, refused-submit retention | None known | — |
| Company identity | BSCJ SOLUTIONS LTD, 17513104 and registered office on the site's legal text, structured data, emails and invoices; no register number or business registration attributed to the company; historical records and the engineer's profile untouched | Gas Safe/insurance position of the new company; ICO registration; live Business details not yet entered | Owner; release step |

Implemented this pass: office, engineer, tenant and account screens now use the same visual layer (the Agencies list, agency page and Reconciliation had no office navigation or sign-out and now have it); per-agency invoice payer (office-only control on the agency page, wording on the agency's booking form, new jobs only, existing jobs/invoices/other agencies untouched, audited; the office job page says "Invoice goes to" when it is not the landlord). **Defect found and fixed during verification (18 Nov):** after issue, editing the payer's record changed the payer name/address shown on the office invoice page and the agency's invoice list and page, although the stored PDF was unchanged; issued invoices now read the frozen payer (invoices issued before the snapshot, and drafts, read the live record as before). Tests: `test/integration/invoice-service-address.test.ts`. Not implemented because it is not a gap: live card payments (Stage C is separate; invoices are paid by the printed details until agreed and verified).

## Decisions already supplied (not reopened)

- A record may be submitted to the office without the landlord's address; the office warning stays.
- A **generated** certificate whose submitted data is missing a known required landlord or managing-agent detail **cannot be released by ticking a confirmation box**: it goes back through correction and regeneration. A tick-box confirmation applies only to an **uploaded** document with no record behind it.
- An explicitly identified managing agent may supply the appropriate details; an agent is never described as the landlord and the property's address is never substituted.
- The first agency paying itself remains **provisional**, pending that agency's confirmation. The global default (the landlord) is unchanged.
- The test inbox is tegjotsingh@hotmail.com.

## Questions (one compact questionnaire, 29 November 2026; answered items are not repeated)

| # | To | Question | Blocks | Behaviour today |
| --- | --- | --- | --- | --- |
| J1 | Jagjeet | For which appliance and flue arrangements may "visual condition of flue and termination" and "flue performance test" be N/A? | Refusing an N/A where it is not allowed | Any explicit answer, N/A included, is accepted; blank is refused |
| J2 | Jagjeet | When an appliance is "Inspected: No", which checks and readings, if any, must still be recorded besides the reason? | Rules for uninspected appliances | Only the reason is required |
| J3 | Jagjeet | Is heat input (kW) mandatory for every inspected boiler? | A mandatory-field rule | Optional |
| J4 | Jagjeet | Which of a boiler's seven checks may be N/A, and which checks must a hob, fire or other non-boiler appliance answer? | N/A and non-boiler rules | Boiler: all seven need an explicit answer; non-boiler: optional |
| J5 | Jagjeet | May a record say "Inspected: No" and "Safe to use: Yes" for the same appliance? | A cross-field refusal | Not refused |
| O1 | Owner | Which bank account (account name, sort code, number) should BSCJ SOLUTIONS LTD invoices ask to be paid into? The approved master shows a sole-trader account, which has not been used | Any real invoice | No payment details configured; samples say they are to be confirmed |
| O2 | Owner | What payment terms wording and number of days to pay? | Any real invoice; due dates; reminders | None configured |
| O3 | Owner | Is BSCJ SOLUTIONS LTD VAT registered, and if so with what number and from what date? | VAT on invoices | Treated as not registered: no VAT line or wording |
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

## Appliance policy: implemented versus unresolved (5 November 2026)

**Implemented (owner-confirmed; drafts stay incomplete-friendly, nothing inferred):** a boiler that is not marked "not inspected" needs all seven checks answered (any explicit answer; Serviced need not be Yes) and the three high-combustion readings; "Inspected: No" needs that appliance's reason; "Safe to use: No" (any appliance) needs that appliance's reason, with an advisory to complete defects and the warning notice (the note never replaces the unsafe-situation procedure); heat input labelled kW; reasons print in an "Appliance notes" block on the PDF and appear in the office review; the editor and the server say the same things (tested). Landlord address may be missing at submission (office warning kept). At release the server applies two distinct rules: a **generated** record whose submitted data lacks the landlord's (or an explicitly identified agent's) name or address **cannot be released at all**, whatever is posted (tick-box or direct request): it goes back through the correction flow so the new PDF carries them; an **uploaded document with no record behind it** needs the reviewer's explicit verification that the PDF shows them. The inspected property's address is never substituted, and an agent is never described as the landlord. Evidence: `test/integration/release-landlord-details.test.ts` (direct requests with the confirmation refused; corrected and agent-identified records release).
**Preserved, not approved:** an uninspected boiler still needs only its reason; its other checks and readings remain optional, exactly as before, pending Jagjeet. The demonstration certificate showing blanks for one is existing behaviour, not an endorsement of any policy.
**Unresolved, behaviour unchanged (Jagjeet):** which appliance and flue arrangements permit N/A for visual flue and flue performance; what else an uninspected boiler must record; whether heat input is mandatory too; which boiler checks permit N/A; whether non-boiler checks need explicit answers. Inspected No with Safe Yes remains possible; the professional basis is unresolved. Technical validation is NOT complete.
**Commercial preference (pending confirmation for that agency):** the first agency itself paying. No global billing default, existing invoice, entity, VAT, bank detail, term or price has changed.

## Remaining blockers (29 November 2026; every item is PENDING; the product is not finished)

Complete locally, not released: vacant access, the phone editor, the agency portal, one design across roles, frozen
invoice details, per-agency payer, agency details editing, the branded invoice, the company identity update.

1. **Implementation gaps:** none known that block onboarding. N/A and uninspected-appliance rules wait for item 3. SMS and
   WhatsApp are a planned follow-on (`FOLLOW_ON_TENANT_MESSAGING.md`), not implemented.
2. **Owner:** questions O1 to O8 above.
3. **Jagjeet:** questions J1 to J5 above.
4. **External acceptance:** Stage B (real email, sandbox payment) is proposed in `STAGE_B_PLAN.md`, not approved; real
   Google Calendar and Redis need a separate small test.
5. **Deployment:** `RELEASE_HANDOVER.md` §0a: restore branch, private `ACCESS_SECRET_KEY`, migrations `0016` and `0017`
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
- **Phone certificate editor** (26 Oct, no migration): `/engineer/jobs/<id>/record`. Same server draft, signatures, validation, submission and return flow as the A4 sheet (kept as a link). Six steps, one appliance at a time, decimal keypads, nothing pre-answered (outcomes and checks blank; "No flue" is an explicit tap that records N/A), validation that jumps to the field, visible save state that says NOT saved on failure/conflict, signature cleared with a notice when a covered field changes, "Nobody was present" for the recipient (name and signature stay blank), preview, direct submit (no download/upload; nothing issued or emailed). Operated at 375px and 430px: readings (one deliberately invalid), two appliances, review, tiny-signature refusal, sign, edit-after-sign, reload/resume, submit, office return, correction and resubmission (original PDF kept). Both PDFs inspected: entered data, certificate number and date present; unanswered checks print blank; no access data in the certificate path.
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
2. Jagjeet's appliance-check policy: which checks apply, when N/A is allowed, how a not-inspected appliance is recorded, mandatory readings.
3. Whether a record may be submitted without a landlord address, and who supplies it.

*Block onboarding a real agency:*
4. Agent pricing (account prices; `/letting-agents` stays off until then).
5. Billing responsibility per agency: landlord (current default) or agency.
6. Legal entity on invoices, payment terms, "how to pay", bank details, and VAT status of the issuing entity (configuration, currently "not registered").
7. CP12 renewal interval and reminder policy; policy for tenants with no email.
8. Vacant access: whether BSCJ holds agency keys and for how long, who confirms a collection, key-safe retention after the job.
9. Approval of the concrete 0016 release (fresh restore branch, private `ACCESS_SECRET_KEY`, migrate, push, smoke).

*Later and separate:* Stage C live Stripe (needs a reviewed code change as well as a decision).

## Operational limitations to state to an agency
- One portfolio file at a time, ≤500 properties and 2 MB; CSV or .xlsx only. BSCJ sets the column mapping per agency.
- Tenants reach appointments by email link or reference + postcode; BSCJ can book on their behalf. Nothing is sent about an office cancellation — the office tells the tenant and agency.
- A released certificate is corrected by releasing a new version. Renewal dates move only when BSCJ releases a certificate.
- Online card payment is not available yet; invoices are paid as printed.
