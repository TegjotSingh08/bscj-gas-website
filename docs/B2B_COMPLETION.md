# B2B agency product — completion checklist (26 October 2026)

One checklist. Detail lives in `READINESS_MATRIX.md` (evidence per capability), `AGENCY_READINESS.md` (import and profiles),
`AGENCY_MEETING_CHECKLIST.md` (meeting questions **and** the first-agency onboarding sequence, §7), `DEMO_SCRIPT.md` (the
fictional-data demonstration) and `STAGE_B_PLAN.md` (real-email acceptance).

## Completion matrix (18 November 2026) — one current view

Design: the branded visual layer (deep-navy navigation, flame/wordmark, warm-white surfaces) is the real product's, not a demo's: it is scoped CSS in `globals.css` (`.portal-shell` for the agency, `.app-shell` for office, engineer, tenant scheduling and account setup) and ships in every deployment; the demo-only parts are the "Demonstration" chip (`BSCJ_DISPOSABLE_DB=1`), the `npm run demo` harness and fictional seed, and the DEMO watermark (certificate numbers starting `DEMO-NOT-VALID`). The public marketing site is deliberately untouched.

| Journey | Existing evidence | Concrete remaining gap | Action / owner |
| --- | --- | --- | --- |
| Agency account, invitation, sign-in, password recovery | Onboarding/credential tests (migration 0007), staff and agency sign-in verified in the browser, demo | Invitation and reset **email delivery** unproven | Stage B (owner approval) |
| Portfolio entry/import, landlord and tenant changes | Import tests (preview/held rows/no write until confirm), browser runs at 375/430/desktop, tenancy history kept | None known | — |
| Renewal visibility and work requests | Due-work tests, dashboard/Renewals, booking validation retention | Renewal interval and reminder policy undecided | Owner decision |
| Occupied coordination; vacant access and key collection | 30 vacant-access tests, full UI journey (refusal → occupancy → resubmit), tenant scheduling screens | Tenant invitation **email** unproven; demo cannot list slots (no calendar); vacant-key policy undecided | Stage B; owner |
| Office scheduling, assignment, engineer access | Office-appointment and scope tests, engineer unassigned = 404 | None known | — |
| Phone certificate: draft, validation, signing, submission, correction, release | Editor/server equivalence tests, real PDFs inspected, return/resubmit, release gate (known landlord gap cannot be released) | Jagjeet's N/A and uninspected-boiler rules **unresolved** | Jagjeet |
| Agency document availability and intended delivery | Agency sees only its own released documents; certificate email is queued by the office, never automatic | Certificate email **delivery** unproven | Stage B |
| Invoice: creation, payer selection, issue, download, payment recording, reminders | Real issued PDF checked; frozen service address **and (18 Nov) frozen payer name and billing address on every screen**; per-agency payer (migration 0017, default landlord) run end to end in the browser with fictional data: agency booking → office raises → billing address typed → issued → PDF (byte-identical after later edits) → agency list and page; sandbox payments | Issuing entity, VAT, bank details, terms, agency pricing; first agency paying is a **provisional preference, pending that agency's confirmation**; reminder/receipt **delivery** unproven | Owner; Stage B |
| Error recovery, permissions, agency isolation | Isolation tests (access, invoices, renewals, payer), outbox failure/retry, refused-submit retention | None known | — |

Implemented this pass: office, engineer, tenant and account screens now use the same visual layer (the Agencies list, agency page and Reconciliation had no office navigation or sign-out and now have it); per-agency invoice payer (office-only control on the agency page, wording on the agency's booking form, new jobs only, existing jobs/invoices/other agencies untouched, audited; the office job page says "Invoice goes to" when it is not the landlord). **Defect found and fixed during verification (18 Nov):** after issue, editing the payer's record changed the payer name/address shown on the office invoice page and the agency's invoice list and page, although the stored PDF was unchanged; issued invoices now read the frozen payer (invoices issued before the snapshot, and drafts, read the live record as before). Tests: `test/integration/invoice-service-address.test.ts`. Not implemented because it is not a gap: live card payments (Stage C is separate; invoices are paid by the printed details until agreed and verified).

## Appliance policy: implemented versus unresolved (5 November 2026)

**Implemented (owner-confirmed; drafts stay incomplete-friendly, nothing inferred):** a boiler that is not marked "not inspected" needs all seven checks answered (any explicit answer; Serviced need not be Yes) and the three high-combustion readings; "Inspected: No" needs that appliance's reason; "Safe to use: No" (any appliance) needs that appliance's reason, with an advisory to complete defects and the warning notice (the note never replaces the unsafe-situation procedure); heat input labelled kW; reasons print in an "Appliance notes" block on the PDF and appear in the office review; the editor and the server say the same things (tested). Landlord address may be missing at submission (office warning kept). At release the server applies two distinct rules: a **generated** record whose submitted data lacks the landlord's (or an explicitly identified agent's) name or address **cannot be released at all**, whatever is posted (tick-box or direct request): it goes back through the correction flow so the new PDF carries them; an **uploaded document with no record behind it** needs the reviewer's explicit verification that the PDF shows them. The inspected property's address is never substituted, and an agent is never described as the landlord. Evidence: `test/integration/release-landlord-details.test.ts` (direct requests with the confirmation refused; corrected and agent-identified records release).
**Preserved, not approved:** an uninspected boiler still needs only its reason; its other checks and readings remain optional, exactly as before, pending Jagjeet. The demonstration certificate showing blanks for one is existing behaviour, not an endorsement of any policy.
**Unresolved, behaviour unchanged (Jagjeet):** which appliance and flue arrangements permit N/A for visual flue and flue performance; what else an uninspected boiler must record; whether heat input is mandatory too; which boiler checks permit N/A; whether non-boiler checks need explicit answers. Inspected No with Safe Yes remains possible; the professional basis is unresolved. Technical validation is NOT complete.
**Commercial preference (pending confirmation for that agency):** the first agency itself paying. No global billing default, existing invoice, entity, VAT, bank detail, term or price has changed.

## Remaining blockers (18 November 2026; every item is PENDING; the product is not finished)

Complete locally, not released: vacant access, the phone editor, the office "not answered" summary, the agency portal restyle, the one design across roles, the frozen invoice service address and payer, per-agency payer. Visual completion is not launch readiness.

1. **Implementation gaps:** none known that block onboarding. Submission-time validation of the N/A and uninspected-boiler rules is implemented only once item 3 is answered. Agency details (legal entity, billing address) cannot be edited after the agency is created; the billing address is typed on each invoice (workable, but a gap if agencies are invoiced often).
2. **Owner decisions:** agency pricing; whether the first agency pays itself (provisional, pending that agency); issuing legal entity, payment terms, "how to pay", bank details, VAT status; CP12 renewal interval and the policy for tenants with no email; whether a record may go without a landlord address and who supplies it; the vacant-key policy (hold agency keys, how long, who confirms collection, key-safe retention); a dedicated `ACCESS_SECRET_KEY` set privately before the first key-safe record.
3. **Jagjeet's decisions:** which appliance and flue arrangements permit N/A; what an uninspected boiler must record; whether heat input is mandatory; which boiler checks permit N/A; whether non-boiler checks need explicit answers.
4. **External acceptance (Stage B):** real delivery of invitation, reset, tenant invitation, certificate, invoice, receipt and reminder emails to one approved inbox, using isolated resources; the proposal is in `STAGE_B_PLAN.md` and is not approved.
5. **Deployment approval:** `RELEASE_HANDOVER.md` §0a: fresh Neon restore branch, private `ACCESS_SECRET_KEY`, migrate **`0016` and `0017`** (read-only `BSCJ_PILOT=1 npm run db:status` on 18 Nov: 16 applied, exactly those two NOT APPLIED, 31 tables), push, read-only smoke. Stage C (live Stripe) is separate and needs a reviewed code change.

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
