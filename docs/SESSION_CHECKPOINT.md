# Session checkpoint — product-readiness pass (5 October 2026)

> **22 December 2026: read this first.** The pilot has been serving `f010415` on a 16-change database since
> 16 December 2026, so statements below that the deployed pilot is `f3d7c74` are out of date. The choice
> between going back and going forward is in `docs/PILOT_RECOVERY.md`. Current position of everything:
> `docs/SESSION_HANDOVER_2026-12-22.md`.

> **Update 26 October 2026.** Added vacant-property access (commit `8f2259c`, migration `0016`, unapplied on the pilot) and the phone certificate editor (no migration). See `docs/B2B_COMPLETION.md`. Stage B real-email acceptance is still pending the owner's approvals. Nothing pushed or deployed; deployed pilot remains `f3d7c74`.

## 11 December 2026 — dates, address correction, card and send limits, large-month verification (local only)

London-calendar invoice dates with the printed date recorded at issue (older invoices unchanged); address correction path
(`0019`); card payment refused for monthly invoices per invoice; issued / sent / downloaded shown separately; 200-job limit,
unprintable-character check and number-after-check; stale-claim release; voided invoices keep their address. Details and
evidence in `MONTHLY_AGENCY_BILLING.md`. Appliance Q1 and Q3 and single-job payment terms (O2) still open.

## 1 December 2026 — monthly agency billing implemented (local only)

Built per the owner's terms: `MONTHLY_AGENCY_BILLING.md` (behaviour, evidence, outstanding). Migration `0018`
(unapplied anywhere but disposable databases). Also closed single-job races found on the way (double issue, late draft
edit, line re-pointing). Gates: typecheck, lint 0 errors (1 old warning), unit 2653/2653, integration 591/591,
production build. Screens and the stored PDF checked in the demo with fictional data (`private/demo-monthly-*`).
Appliance Q1 and Q3 stay open; VAT not registered. Nothing pushed, deployed, migrated on the pilot, sent or issued
for real.

## 30 November 2026 — VAT confirmed; monthly agency billing requested (local only)

- BSCJ SOLUTIONS LTD is **not VAT registered**. Behaviour already matched; added a test that not registered prints no
  VAT, nil rate or zero-rated wording in either layout, and replaced the superseded "VAT inclusive" notes.
- Monthly agency billing: invoice model inspected, smallest implementation written in `MONTHLY_AGENCY_BILLING.md`.
  **Not built.** No billing code, setting or migration changed.
- Appliance questions Q1 (N/A for safety devices and ventilation) and Q3 (unassessable checks) stay open.
- Payment details: `~/Projects/bscj-gas-website/private/payment-details.local.md`, present, git-ignored. It exists
  only on that computer, so keep a copy in the password manager; `git clean -x` would delete it.

## 29 November 2026 — payment destination and refined appliance rules (local only)

Owner-supplied rules implemented and documented in `B2B_COMPLETION.md` ("Appliance rules") and `RELEASE_HANDOVER.md`
§0a. Temporary payment destination typed into the **disposable demo** through Business details and seen on a
demonstration-stamped draft preview (`private/`, git-ignored); the demo seed keeps non-actionable payment text; a
freeze test covers replacing the account. Gates: lint 0 errors (1 old warning), typecheck, unit 2638/2638, production
build, integration 557/557. Nothing pushed, deployed, migrated, sent or issued for real; pilot settings untouched.
Later the same day the owner confirmed that an uninspected boiler needs no heat input or reading (current
behaviour). Open then: Q1 and Q3 (appliances), payment terms, VAT (answered 30 November).

## 10 November 2026 — accessibility and interaction check (portal)

Measured (441 text colour combinations across 12 portal pages at 1280/375, the More sheet and the sign-in page): fixed the sign-in button (white on orange, 2.4:1, now navy; the shared form also serves `/admin/login`), the overdue status pill (now `flame-800`) and placeholder text (now 75% navy). Added a "Skip to content" link and `scroll-padding` so focus never lands under the phone bars; a refused booking now moves focus to the first problem field (values already survived). Verified: Escape/backdrop/Close/link close the sheet and focus returns to More; no unnamed controls (AX tree). Office pages still have pre-existing orange-text contrast failures (flame-600), untouched. Not testable here: a real on-screen keyboard and screen readers.

## 10 November 2026 — agency portal visual upgrade (local only)

Baseline tag `demo-baseline-ffde3b0` (before). Navy sidebar on laptops (brand mark = the site's flame icon plus the existing "BSCJ Gas & Heating" name; no new logo), slim top bar + bottom tab bar + "More" sheet (native `<dialog>`) on phones; warm-white page, shadow cards instead of bordered boxes, redesigned dashboard
(welcome/context line, summary strip, renewals with status stripes via shared `RenewalRow`, job activity as a timeline), property/job pages with a strong header and two-column layout, numbered booking steps, branded sign-in, small local SVG icon set (no dependency, no remote font change).
Scoped CSS (`.portal-shell` in `globals.css`) softens borders and form controls for the portal only; the demo marker shows only when `BSCJ_DISPOSABLE_DB=1`. No workflow, validation, data or permission change. Not touched: public site, office, engineer editor, certificate layout.
Screenshots: `docs/demo/design/before` and `after` (1280/430/375). Walkthrough PDF rebuilt. Remaining: pending launch decisions unchanged; the shared access card/section keep some older internals (restyled in the portal only).

## 10 November 2026 — careers-fair demonstration readiness

Local only; no push, deployment, pilot migration, paid resource or message. Base HEAD `f7f4d1a`. `npm run demo` starts the existing disposable harness with a fictional agency
(`test/support/demo-seed.ts`, `demo-session.ts`; providers are never stubbed, so nothing appears sent or paid); `npm run demo:reset` restores fixtures (SIGUSR2, no restart);
`npm run demo:capture` walks it in headless Chrome and builds `docs/demo/fallback/BSCJ-demo-walkthrough.pdf` (offline, fictional). Sample certificate drawn once by the real generator:
`docs/demo/DEMO-NOT-VALID-certificate.pdf`. Presentation pack: `docs/DEMO_PACK.md`. Code changes: portal job page certificate dates use `shortDate`; development badge hidden only when
`BSCJ_DISPOSABLE_DB=1`; harness accepts `BSCJ_BROWSER_DOCUMENT_DIR`. Pending and unchanged: Jagjeet's appliance policy, Stage B real email (unapproved), first-agency-pays preference,
`ACCESS_SECRET_KEY`, Neon restore branch, release approval for `0016`, live payments and commercial details.

Branch `v2-compliance-platform`. Nothing pushed or deployed. Read
`docs/READINESS_MATRIX.md` for the implemented / demonstrated / live / owner
split, and `docs/DEMO_SCRIPT.md` for the steps.

## 4 November 2026 — resumption, bounded completion checklist

Verified: HEAD `94acbdc` (nine ahead of `f3d7c74`; origin still `f3d7c74`); the only migration in the range is `0016`. Read-only pilot
`db:status`: 16 applied, `0016` NOT APPLIED, 31 tables, 22 enums. **`job_access` does not exist on the pilot, so no encrypted access record
can exist yet**; a dedicated key chosen now cannot orphan anything. No tests re-run (no code changed since the last gates).

Checklist: (1) inspection-policy decision then implementation — **waiting on Jagjeet**; (2) access-key configuration and release preparation;
(3) approved migration/deployment and focused smoke; (4) real-email acceptance (Stage B) — **waiting on recipient and authorisation**;
(5) commercial decisions for a real agency (pricing, billing responsibility, legal entity/terms/VAT, renewal interval); (6) aesthetics.

**(1) Appliance checks, as they exist.** Per appliance row (up to six): Appliance inspected (Yes/No); Safety device(s) correct operation,
Ventilation provision satisfactory, Visual condition of flue and termination, Flue performance test, Appliance serviced, Appliance safe to use
(each Yes/No/N/A). Readings are typed numbers. Questionnaire put to the owner for Jagjeet: which checks must be answered per appliance type;
when N/A is permitted (and which can never be); how a not-inspected appliance is recorded (and whether it needs a reason, and where); what
else a "not safe" answer requires; which readings are mandatory; whether the office should see which answers were left blank. Draft saving
stays incomplete-friendly; submission to the office will require the applicable answers; release stays the office's decision. Implementation
(server rule `describeIncompleteDraft` and the editor's `reviewIssues`, with the existing 192-case equivalence test extended) waits for answers.

**(2) `ACCESS_SECRET_KEY`, from the code.** `src/lib/access/secret.ts`: any string of 16+ characters; HKDF-SHA256 derives a 32-byte AES-256-GCM
key; read per call from the environment, falling back to `AUTH_SECRET`. Use `openssl rand -base64 32` (about 44 characters). Private setup (the
owner, so the value is never printed or pasted into chat): in Vercel → pilot project → Settings → Environment Variables, **first check whether
`ACCESS_SECRET_KEY` already exists for Production; if it does, stop — do not overwrite**. Otherwise generate and copy without displaying
(`openssl rand -base64 32 | pbcopy`), add it for **Production only**, paste, save, and clear the clipboard. It takes effect on the next deployment,
so set it before the release push. Never rotate it casually: rotation makes stored key-safes unreadable. Keep a copy only in the team's password
manager. The local harness and `.env.local` use their own unrelated values.

**(2) Restore point.** The old `pre-stage-a-2026-10-22` branch is not current. Before migrating: Neon console → pilot project → Branches →
Create branch from the primary at the current time (suggested name `pre-0016-<date>`); confirm Postgres is 12 or later (the migration adds an
enum value). Keep both branches until the release is accepted.

**Compatibility and rollback once access jobs exist** (unchanged from `RELEASE_HANDOVER.md` §0a): the old build tolerates the migrated schema;
a job in `awaiting_scheduling` is unknown to it (untested), the enum value cannot be dropped, and the down file removes `job_access`. So after the
first access job, fix forward; roll back only after those jobs have been booked out of `awaiting_scheduling`. Opening the phone editor on a job
with no draft saves an empty draft, so smoke checks use a disposable job, never the real £90 booking or the TEST specimen.

**(4) Stage B.** `STAGE_B_PLAN.md` still stands (guard, fixture, three-layer restriction, B1–B7). Needed together from the owner: the one approved
recipient inbox, and explicit authorisation to create the five resources (Neon project, Vercel project with Blob, Resend sending-only key,
Stripe sandbox webhook destination, branch `stage-b-acceptance`). Two updates to the plan: branch from current HEAD (it contains the guard), and
the Stage B database will take **17** migrations, not 16. No prices, credentials or approvals are assumed from earlier.

### 18 November 2026 — one product design, per-agency payer, completion matrix

- State recovered: HEAD `2cadd2f` (demo pack, branded portal, accessibility pass, process comparison) plus this pass; deployed pilot still `f3d7c74`. **Kier's positive feedback is feedback only: no partnership, endorsement or branding permission.**
- The portal design was already real, not demo-only (scoped `.portal-shell`). This pass extends the same layer to office, engineer, tenant scheduling, account setup and staff sign-in (`.app-shell`, navy bars, wordmark, warm surfaces) and darkens small orange text for contrast on those screens. Public site untouched.
- New: per-agency invoice payer (migration `0017`, default landlord, office-only, new jobs only, audited; booking wording follows it). **Migration set pending on the pilot is now `0016` and `0017`.**
- Completion matrix: `B2B_COMPLETION.md`. Stage B single approval request: top of `STAGE_B_PLAN.md`. Release handover updated for two migrations.
- A stale orphaned dev server from 10 Nov (holding port 3210) was stopped; nothing else touched.

### Appliance policy, invoice PDF and Stage B proposal (5 November 2026)

- **Invoice PDF, real:** a fictional invoice issued through the admin path stored a real PDF whose text shows the service address; after editing the property's street the stored PDF is byte-identical, and the admin and agency detail pages still show the issued address (frozen in `billing_snapshot.propertyLine`). A legacy invoice (key removed) shows "Property on file today … the address this invoice was issued for is on the original PDF" and a re-render omits the address. No migration; range still `0016` only.
- **Appliance rules, release warning, office summary, kW label, appliance notes on the PDF:** see `B2B_COMPLETION.md`. One fictional certificate PDF inspected (boiler, unsafe fire with reason, uninspected boiler with reason). A generated record without landlord name/address cannot be released (no tick-box override; returned for correction); an upload with no record behind it needs the reviewer's explicit verification.
- **Stage B:** recipient recorded, concrete proposal and sourced costs in `STAGE_B_PLAN.md`; nothing created or sent.
- **Commercial:** first agency paying is a provisional preference, pending.

### Portal finishing pass (5 November 2026)

- **Invoice discrepancy:** the line text "— 31 Tettenhall Road" was fixture-only (real invoice lines carry the product name only). A related real defect was found and fixed: an issued invoice's service
  address was read live from the property, so a later address edit would change the detail page while the stored PDF kept the old one. The address is now frozen in `billing_snapshot.propertyLine`
  at issue (no migration; older invoices fall back to the property exactly as before, nothing rewritten), and the detail page and the PDF use the same value. Tests: `invoice-service-address.test.ts`, journey assertion.
- **Presentation:** one date format (`shortDate`, "7 Nov 2026", date-only semantics kept) across dashboard, portfolio, property, renewals, jobs and invoices; one import label ("Import properties");
  shorter invoice, Renewals and access wording (access received vs appointment confirmed kept distinct; key-safe note shortened); "Total" separated from the figure.
- **Vacant journey (entirely through the UI):** booking refusal now links to the property's Occupancy section in a new tab; Occupancy → Vacant → tick "tenant has moved out" ends the tenancy (row kept, `ended_on` set), and the
  original booking form is resubmitted. Defect found and fixed on the way: the booking form lost its note, complete-by date and (visually) the service, appliance count and timing choices after any refused submit; all are now held in state and mirrored.
  Demonstrated with fictional data (job `awaiting_scheduling`, key-safe sealed, no code or location shown to the agency).
- Gates after the last change: 2599 unit, 508 integration, typecheck, build, lint (one old warning).

### Agency portal visual rollout (local only; after design review)

Dashboard refined (counts and "Add property / Import portfolio" at the top, three renewal and three job rows on phones with "View all … (N)" and full counts, new wording
"Upcoming and overdue certificate renewals", "Due within 60 days", "Work booked / Access arranged / Request received · REF"; "Booked" now only where an appointment exists, and
customer-status titles say "Request received — arranging the appointment" and "Appointment scheduled"). Phone navigation is a visible 3×2 grid (tabs from the sm breakpoint).
Shared primitives (`src/components/ui`) and a scoped `--color-edge` token applied across portfolio, property, renewals, jobs, job detail and access, invoices, landlords, book work, add property
and import; jobs, invoices and portfolio lists are cards on phones and tables from md (no sideways scrolling); one date format (`shortDate`); form fields 48px with required marked in words;
the shared access section's error text darkened (also affects the admin office form). Verified at 375, 430 and desktop: no page-level overflow, no unlabelled fields (one found and fixed),
contrast computed (body ≥ 12:1, orange text ≥ 5.4:1, borders ≥ 3:1), booking validation keeps entered values, import error and preview states, invoice PDF links, payment note ("Online payment is not available.
Pay using the details printed on the invoice."), key-safe job shows no code or location to the agency. Out of scope and untouched: public site, admin, engineer editor, certificate PDF.
Remaining design issues: access section and its cards still use the older heavier borders (shared with admin); nav takes two rows on phones; the demo seed data lives outside the repo.
Not claimed: real-agency readiness (Jagjeet's policy, 0016 release, ACCESS_SECRET_KEY, Stage B and commercial decisions remain open).

### 5 November 2026 — office summary verified; first aesthetics slice (agency dashboard)

- **Office summary:** rendered in the disposable harness at desktop and 375px. Reproduced and fixed one defect: the note was shown from the live draft and sat
  between document cards without saying which it described. It is now bound to the document the draft was submitted as (`submittedDocumentId`; none once the office
  returns the record and the engineer edits again), named in its heading, and placed under that document's release card; required-for-submission items and advisory
  blanks are listed separately. Integration test added.
- **Design primitives** (`src/components/ui/`: `Panel`, `PageHeader`, `Stat`, `Pill`, `LinkButton`, `EmptyState`, `Unavailable`, `Skeleton`), one extra theme token
  (`flame-700`, above 5:1 on white, for small orange text), a calmer `PortalNav` and sign-out button (hairline borders, 44–48px targets).
- **Agency dashboard** (`src/app/(portal)/portal/(overview)/page.tsx`, with its own `loading.tsx`; wording/tone/order in `src/lib/portal/dashboard.ts`, unit-tested): renewals
  needing attention first (same agency-scoped query as Renewals; no date is calculated), jobs in progress (the lifecycle's own words), portfolio figures, next actions,
  contact. Empty, all-clear, populated and loading states shown. No new metric, claim or workflow; permissions unchanged.
- **Not yet done:** rolling the primitives across portfolio, jobs, invoices, admin and engineer screens (awaiting design review). Pilot, real booking and TEST specimen untouched.
- Gates after the last code change: 2597 unit, 506 integration, typecheck, build, lint (one old warning).

### 4 November 2026 (later) — office summary done; owner inputs bundled

**Implemented locally (approved):** the admin job page now shows, beside the release control, a "Not answered on the record" note built from
the existing draft (`src/lib/documents/draft-summary.ts`, `src/app/admin/jobs/DraftSummaryNote.tsx`), with what the server would require listed
separately from advisory blanks (landlord address/postcode, received-by name, unanswered appliance checks, unentered everyday readings). Blanks are
described as questions for the engineer, never as invalid, never as N/A; release rules are unchanged. Technical applicability, mandatory readings and N/A
rules stay **pending Jagjeet**.

**Remaining owner inputs (one list):** (a) Jagjeet's answers to the questionnaire; (b) the single approved Stage B recipient inbox; (c) explicit
authorisation to create the Stage B resources (Neon project, Vercel project + Blob, Resend sending-only key, Stripe sandbox webhook destination,
branch `stage-b-acceptance`); (d) approval of the concrete 0016 release (fresh Neon restore branch, then migrate, push, smoke) and the private
`ACCESS_SECRET_KEY` setup above; (e) the commercial decisions listed in `B2B_COMPLETION.md` before a real agency is onboarded.

### 4 November 2026 (final) — preparation complete

Office summary: already implemented and committed (`db57175`). Release preparation finished in `RELEASE_HANDOVER.md` §0a (private `ACCESS_SECRET_KEY`
steps, fresh restore branch). Stage B minimum proposal and cost uncertainties: `STAGE_B_PLAN.md` (top). Open decisions, split by what they block:
`B2B_COMPLETION.md`. Nothing was run against the pilot; no code changed in this step.

**18 November (second pass).** Payer verification closed in the browser (disposable data): agency booking, office invoice, typed billing address, issue, stored PDF byte-identical after a payer-setting change and edits to the payer record and property, agency list/page read the frozen payer, landlord-default jobs and invoices unchanged. Found and fixed: issued-invoice screens read the live payer (now frozen; tests added); office job page now shows "Invoice goes to"; Agencies, agency page and Reconciliation lacked the office navigation. Pilot read-only `db:status`: 16 applied, `0016` and `0017` NOT APPLIED (exactly the range). Screenshots: `docs/demo/design-review-2026-11-18/`. Nothing pushed, migrated, created or sent.

## Owner directions recorded 26 October 2026 (end of session; supersede the "decisions" wording below)

- **Access secret:** use a dedicated `ACCESS_SECRET_KEY`, configured privately (Vercel Production) before the first key-safe record. Never print it; do not rotate it casually (rotation makes stored key-safes unreadable).
- **Appliance checks:** drafts may stay incomplete, but before *submission* the applicable appliance checks must have explicit answers. Jagjeet must confirm which checks apply and which N/A choices are permitted. Do not infer passing results or invent inspection requirements. Not yet implemented; the server rule is still the one described below.
- **Release is NOT approved.** Migration `0016`, push and deployment are pending, and a fresh pre-release Neon restore branch is required first (`pre-stage-a-2026-10-22` is stale).
- **Stage B** real-email acceptance remains pending the owner's approvals.

**Next session order:** (1) get Jagjeet's answers on applicable checks and N/A; implement submission-time validation in the server rule and the editor together, with tests; (2) owner creates the Neon branch and sets `ACCESS_SECRET_KEY` privately; (3) re-run gates only if code changed; (4) `docs/RELEASE_HANDOVER.md` §0a sequence: `db:status`, `db:migrate`, push, read-only smoke; (5) Stage B when approved.

## 26 October 2026 — pre-release review of vacant access and the phone editor

State: branch `v2-compliance-platform`, nothing pushed or deployed; deployed pilot `f3d7c74`, migration `0016` unapplied. Release proposal: `docs/RELEASE_HANDOVER.md` §0a.

**Certificate completeness (unchanged by the editor).** The server refuses a submission only when it lacks: certificate number,
engineer name, property address, inspection date, issued-by print name, at least one appliance row, any of the six safety outcomes, or
the issued-by signature (`describeIncompleteDraft`, present since `50c1dd1`, long before the editor; the editor's only change to that
file is exporting a label table, and a 192-case test shows the editor's blocking list equals the server's). In the demonstration the first
submission left blank, and the server permits: boiler **Appliance Inspected** and **Flue Performance test**, both appliances' low-combustion
readings and the hob's combustion readings, boiler warning-notice and next-inspection date, landlord address/postcode and received-by name
and signature, plus business details not yet configured. Nothing was converted to N/A or Yes; the PDF printed them blank (the generator's old
per-row "Yes" defaults are not used by the editor or the renderer). The hob's flue answers are N/A only because the engineer tapped "No flue".
**Decisions for the engineer/owner, not for code:** whether Inspected, Flue performance, Safety device, Ventilation, Serviced and Safe-to-use
must be answered (or explicitly N/A) before an appliance row can be *submitted*; and whether the office needs a "left blank on the record" notice
for unanswered appliance checks as it has for the landlord address. Submission to the office is not release: the office reads the PDF and
releases, or returns it; the checks above are the office's reading list, not a gate.

**Access secrets.** Key-safe details are sealed with AES-256-GCM using a key derived from `ACCESS_SECRET_KEY`, else `AUTH_SECRET` (needs 16+
characters). Missing/short: key-safe refused, nothing stored, other methods unaffected (tests). Changed: stored details report unreadable and
are asked for again; never guessed; an agency edit with blank code cannot carry forward an unreadable one. Only `service.ts`, `secret.ts`,
the schema and agent-job creation may name the sealed column or the sealer (a unit test enforces it), and no email, notification or calendar
module reads `job_access`. **Fixed:** the calendar event for a job with an access arrangement no longer copies the property's free-text
"access notes" (a code typed there would have synced to phones); the engineer reads them in the job. The public booking form's free-text note
is a different, customer-written field and is unchanged.

**Fixed: agencies could not correct their own access details.** Only the office could. New agency-scoped change (own jobs only, 404 otherwise,
refused once the visit has started or while keys are out), pre-filled from what was submitted; blank key-safe location and code keep the stored
ones (the agency is still never sent them back); changing collection address, hours or window withdraws an office confirmation so it is
confirmed again, while a return-note change does not. The office's form gets the same pre-fill. Reassigned or unassigned engineers lose
visibility at once (existing test).

**Embedded renderer.** `X-Frame-Options: SAMEORIGIN` applies only to `/engineer/certificate/:path*`; everything else stays `DENY`
(built routes manifest and a test). The renderer route still requires the engineer session and the draft/session API still authorises the job
on every call. The three server writes in the generator (draft, signature, submission) now each refuse in embed mode (previously only autosave
did), enforced by a test. The editor verifies the saved revision equals the drawn revision before filing, and now before showing the preview.

## Owner-reported facts (not checked from here)
- Jagjeet's account exists (`singh.jagjeet1143@hotmail.com`), profile saved.
- Connected certificate submission and admin retrieval succeeded on the pilot;
  `TEST-NOT-VALID-ACCEPTANCE-02OCT2026` remains **unreleased** and was not
  touched.
- Migrations 14 of 14 through `0013`. No migration was added in this pass.
- Missing commercial decisions do not block a disposable demonstration (fictional
  configuration is used); they block *real* use only.

## What was done this pass

**XLSX reader** (`src/lib/portfolio/import/xlsx.ts`, `zip.ts`)
- Rewritten on `saxes` (namespace-aware SAX; new dependency, +2 packages).
  Elements match by namespace URI + local name, so a prefix rebound below the
  root, a foreign `row`/`c`/`t`, and root-declared prefixes are all handled by
  scope, not by regex. DOCTYPE entities (internal or `SYSTEM`), undeclared
  prefixes and invalid character references fail explicitly (`malformed_xml`).
  **The earlier "namespace rebinding unresolved" limitation is closed.**
- Earlier fixes kept: swallowed `<c/>`/`<row/>`, 1904 dates, formula/error
  flags, 64 MB total expansion cap, only `xl/*.xml|rels` inflated, duplicate and
  ZIP64 entries refused, source row numbers carried through blank rows,
  address-vs-postcode conflicts held, saved-profile drift warning.
- Independent fixtures: `test/fixtures/xlsx-independent/make.py`.

**Import UI**: upload form first, reference in an expandable guide; no sheet
pre-selected; chooser cards no longer overflow at 375px; refusal copy no longer
tells agencies to map columns; "Import another file" does a full load.

**Journey fixes** (found by walking the screens): portal job status words;
renewal "Source" label for a released certificate; generator banner no longer
claims a draft can be saved before the visit starts.

**Harness**: `BSCJ_STUB_PROVIDERS=1 npm run browser:session` enables the existing
in-process Google/Redis/Resend stub in the disposable session (opt-in).

## Browser evidence (disposable DB, stubbed providers, fictional data)
Walked through the real screens: profile save → XLSX import (single, multi-sheet,
header chooser, drift warning, failures) → confirm → reimport (0 added) → rival
refused → agency booking (double-click: 1 job) → tenant scheduling at desktop
and 375px (wrong postcode refused; double-confirm: 1 booking, 1 calendar event)
→ admin allocation → engineer on site → connected record (draft drift update,
signature, submit; server PDF inspected) → submission issued nothing and moved no
renewal (0 certificates, 0 cycles) → admin opened PDF (gate), released → renewal
2027-10-04 only then → agency opened PDF (200), rival 404, anonymous 401 → invoice
(refused without business details/billing address; issued with typed `ISSUE`;
`BSCJ-001000`; one live invoice per job; agency sees it Outstanding with PDF) →
invoice emails queued and "sent" via the stub → marked paid (admin view).
Phone-width: import page, tenant flow, agency job/property/book, admin job,
engineer job, generator (page does not overflow; the appliance table scrolls
inside its box).

Harness note: in the 375px emulation some tool clicks at lower page positions
did not register (viewport reports `innerHeight` 1122 vs 812); the controls
themselves work (a JS `.click()` submitted them). Not an app defect.

## Gates (5 Oct 2026, run once, sequentially, after the browser environment was stopped)
`npm test` 2449/2449; `npm run typecheck` clean; `npm run lint` 0 errors (1 old
warning, `outbox.test.ts:299`); `npm run build` OK; `npm run test:integration`
316/316 (one process, no overlapping runs).

## Not demonstrated
Invoice void; agency view of a *Paid* invoice; certificate email delivery; boiler
service / bundle products; engineer **completion** and admin release at phone
width (the second record, `BSCJ-VHFWT3`, was taken only to allocation and the
engineer's job/generator screens); a keyboard-only walk beyond the import page.

## Open product questions (details in the matrix)
Tenants without an email get no invitation/confirmation; a record can be
submitted with a blank landlord address; invoice payer (landlord) vs the agency
portal's "invoiced <agency>" wording; invoice VAT is fixed in code as "Not
registered"; the agency job list shows the raw lifecycle word.

## Next action
Owner acceptance on the pilot is the read-only smoke check in `docs/RELEASE_HANDOVER.md` (the demo script is **disposable-environment only**); it is not part of this
branch. Remaining local work, if wanted: walk invoice void and a Paid invoice
from the agency side, certificate email send, and the engineer/admin completion
steps at 375px (`BSCJ_STUB_PROVIDERS=1 npm run browser:session`).


---

# Final pass (5 October 2026, later) — supersedes "Not demonstrated" and
# "Open product questions" above where they differ

Read `docs/READINESS_MATRIX.md` (the authoritative split) and
`docs/DEMO_SCRIPT.md`.

**Gates, once, sequentially, after the browser services were stopped:**
`npm test` 2464/2464; `npm run typecheck` clean; `npm run lint` 0 errors (1 old
warning, `outbox.test.ts:299`); `npm run build` OK; `npm run test:integration`
323/323 (includes new `tenant-contact`, `boiler-service`, and a stub-boundary
test).

**Done this pass:** agency invoice "Billed to" wording; customer-facing job
status labels everywhere; tenant-contact recovery (open jobs follow a replaced
tenancy; resend cannot queue a second invitation; BSCJ and the agency are told
what blocks delivery and the `/schedule` route); blank landlord address prompt
and reviewer note (never required, never copied); boiler-only jobs no longer
inherit CP12 screens/wording/draft; message labels; stub boundary hardened.
Journeys demonstrated: engineer flow at 375px through admin release, certificate
email, paid and voided/replacement invoices, boiler-only and bundle, keyboard
walk (sign-in, booking, tenant lookup).

**VAT** is a confirmed decision (16 Sep 2026) modelled as configuration — the
earlier "hard-coded assumption" framing was wrong and is corrected in the matrix.

**No migration, no configuration change, nothing pushed or deployed.**

**Next action:** none required on this branch. Deployment follows
`docs/RELEASE_HANDOVER.md`; remaining local ideas are product
questions listed at the end of the matrix.


---

# Tenant-identity correction (5 October 2026, latest)

Commit `d9154cd` made email correction work by repointing every open job to a
newly created tenancy — which also fired when a different person moved in.
**Replaced.** What stands now:

- `updateTenancyContact` edits the same tenancy in place (prefilled form;
  compare-and-set on `updated_at`; audit records field *names* only). Waiting
  messages read the corrected value, so the original pending invitation goes
  once and no second one is queued.
- `replaceTenancy` moves nothing. Concurrent replacements of one property are
  serialised on the property row (a deterministic test fails without it; I could
  not reproduce an actual double-open outcome in the harness, so this is a
  proven-necessary guard rather than a reproduced production failure).
- A job whose tenancy has ended: outbox parks tenant messages as
  `tenant_replaced` (never sent to the old or the new occupant), tenant
  self-service refuses (generic message), the engineer sees a notice and no old
  number, the certificate prefill offers no occupier, "send again" is refused,
  the agency job page offers **Use the current tenant for this job**
  (`reassignJobTenant`: one job, compare-and-set, old links revoked, any
  appointment kept, not for in-progress/finished/cancelled, other agencies get
  not-found). Vacancy leaves jobs with the old tenancy and offers no target.
- Not changed, by design: saved certificate drafts keep what the engineer
  typed; already-sent messages and the audit history are untouched; nothing
  infers identity from a matching name or email.
- Tests: `test/integration/tenant-contact.test.ts` (17, including two-backend
  concurrency and a held-lock proof), plus unit tests for the resend guard,
  queue state and prefill.
- Browser (disposable): Path A (prefilled correction; the original invitation
  went once to the corrected address; one open tenancy) and Path B
  (replacement; banner; old door closed; admin note; engineer notice; explicit
  reassignment; links revoked; audit).
- Open: after reassigning, the success message disappears with the banner (the
  job simply stops showing it); vacancy was covered by integration tests, not
  walked in the browser.

**Gates for this correction (run once, after the disposable services were
stopped):** `npm test` 2467/2467; typecheck clean; lint 0 errors (1 old
warning); build OK; `npm run test:integration` 337/337.

---

# FRESH-CHAT BRIEF — functional acceptance first, aesthetics after

**State (verified):** HEAD `44077f9` on `v2-compliance-platform`, working tree
clean, **41 commits unpublished** (`git log origin/v2-compliance-platform..HEAD`),
no `drizzle/` change in that range (no migration). **Last gates (once, at HEAD's
code):** unit 2467/2467, integration 337/337, typecheck clean, lint 0 errors (1
old warning, `outbox.test.ts:299`), build OK. Disposable services stopped.
Pilot specimen `TEST-NOT-VALID-ACCEPTANCE-02OCT2026` untouched and unreleased;
nothing pushed, deployed, migrated or sent. Deployment steps and the read-only
pilot smoke check: `docs/RELEASE_HANDOVER.md`. Do **not** run the demo script on
the pilot.

## The two questions, answered from the code

1. **Can BSCJ arrange or change an appointment when a tenant cannot self-book?
   — Not directly. This is the first real gap.** Admin job actions are only:
   resend invitation, allocate/unallocate engineer, release certificate, update
   renewal, queue/requeue certificate email (`src/app/admin/jobs/actions.ts`).
   There is **no** admin set/move/cancel-appointment action; a job with none shows
   "no appointment yet, so there is nothing to send an engineer to". The calendar
   machinery exists and is reusable (`confirmTenantAppointment`,
   `syncJobToCalendar`, reconcile, availability, 30-minute holds in
   `src/lib/scheduling/confirm.ts`, `src/lib/booking/*`); `scheduling_method =
   admin_selected` exists only as a flag set at job creation. **Today's workaround:**
   give the tenant or agency the reference + postcode for `/schedule`. A tenant
   can change a booked time only while the job is `tenant_outreach`,
   `awaiting_tenant` or `scheduled`; after an engineer is allocated an admin must
   **unallocate** (job returns to `scheduled`) first. Phone-only tenants can use
   the reference route but get no email. Cancelling a job has no admin/agency UI
   found in this pass (verify before building).
2. **Can admin return a submitted certificate for correction, and can the
   engineer submit a corrected version with history preserved? — Partly; the
   "return" step is the gap.** Preserved and working: a submitted record is an
   immutable document; **admin release over an already-issued certificate is a
   correction** — new `certificate` version, previous marked `superseded`, reason
   required, renewal follows only the standing version
   (`releaseCertificate`, `src/lib/documents/certificates.ts`). Missing: **no
   "return to engineer" action** (`docs/ENGINEER_CERTIFICATE_WORKFLOW.md` says a
   correction "goes through the office's existing versioning"); once submitted the
   connected draft is frozen (`submittedAt`; resubmission replays the first
   document), so the engineer cannot open a corrected connected record. Only
   escape hatches: engineer **uploads a PDF** from the job screen (statuses
   `in_progress`/`remedial_required`/`completed`) or BSCJ releases a corrected
   upload as the next version. A corrected *connected* record with its own
   signatures needs a deliberate design decision (new draft revision vs new draft
   seeded from the submitted one) — **decide first, don't improvise.**

## Functional completion checklist (finite, in priority order)

**A. Implemented and demonstrated locally** (disposable DB, stubbed providers —
see `docs/READINESS_MATRIX.md`): agency profile + CSV/XLSX import (single/multi
sheet, drift warning, failures); booking and server pricing (CP12 / boiler /
bundle); tenant self-scheduling; allocation; engineer connected record at 375px
with signature, save/reopen, submit; admin PDF gate + release; renewal only at
release; agency document access and isolation; certificate email (one recipient,
exactly once); invoices (issue, immutable, pay, void + replacement, one live per
job); boiler-only job without CP12 behaviour; tenant contact correction vs
replacement with per-job reassignment; keyboard walk of sign-in/booking/tenant
lookup.

**B. Needs deployment / live verification:** push and deploy the 41 commits; the
read-only smoke check; real calendar behaviour; real email delivery (stub
acceptance proved nothing about inboxes); real agency's first import and booking;
engineer profiles for real engineers; migration state 14/14 re-confirmed.

**C. Genuine missing functionality (in order):**
1. Admin/agency way to **set, move or cancel an appointment** for a job whose
   tenant cannot self-book (reuse the scheduling/calendar services).
2. Admin **return-for-correction** and a corrected connected record (after the
   design decision above); until then corrections = upload + release v2.
3. Smaller, only if the owner wants them: SMS/WhatsApp contact for phone-only
   tenants (explicitly not built); reopening the tenant form shows no persistent
   success message after reassignment; vacancy and landlord-address-required are
   product choices, not defects.

**D. Owner configuration / policy decisions:** agent pricing; VAT status for the
entity that issues invoices after the entity change (current treatment: not
registered, confirmed 16 Sep 2026); bank details, payment terms, invoice wording,
legal identity to print; CP12 renewal interval; who is billed (agency vs
landlord); policy for phone-only tenants; whether a landlord address becomes
required; whether an import's tenant change may ever be a correction; whether the
public `/letting-agents` page goes live; real engineer profiles.

**E. Deferred visual pass (only after A–D acceptance):** the generator form's look
and 375px density; import/portal layout polish; consistent empty/success states;
copy tone; the admin job page's length; branding of invoices/emails.

## Exact next action
In the fresh chat: (1) `git status`, confirm `44077f9`; (2) **decide with the
owner** the correction design (C2) and whether C1 is wanted as a UI or handled by
phone + `/schedule`; (3) build C1 then C2 against the existing services, with a
focused integration test each and one browser demonstration each in the
disposable environment (`BSCJ_STUB_PROVIDERS=1 npm run browser:session`);
(4) run the gates **once**; (5) hand the owner the deployment order in
`docs/RELEASE_HANDOVER.md`. Stop there; start the visual pass only after the
owner accepts function.

---

# COMPLETED — appointment controls and certificate return (6 October 2026)

Supersedes "IN PROGRESS" and the "Exact next action" of the fresh-chat brief above.
Branch `v2-compliance-platform`, **49 commits unpublished** (`git log
origin/v2-compliance-platform..HEAD`). Nothing pushed, deployed or migrated;
pilot specimen `TEST-NOT-VALID-ACCEPTANCE-02OCT2026` untouched and unreleased;
nothing real sent. Disposable services stopped.

**State found:** HEAD `469283f`, clean, 43 unpublished, as briefed. The WIP service
layer type-checked but had two defects found only by testing it (below).

## Appointment controls (admin) — done
- `src/lib/scheduling/office.ts`, `office-effects.ts`, `confirm.ts` (`office`
  option), route `src/app/api/admin/jobs/[id]/appointment/route.ts`, actions
  `src/app/admin/jobs/appointment-actions.ts`, UI `AppointmentControls.tsx`
  (reuses `TenantScheduler` via props), timeline labels. Capability `job:schedule`
  (admin only).
- **Defects found by testing the WIP and fixed:** cancel did not clean the calendar
  when the job had never recorded an event id (an ambiguous create could leave a
  phantom entry — the derived id is now removed); an older id waiting on the
  cleanup column could be overwritten by a later cancel.
- **Defects found in the browser and fixed:** the outcome message vanished when
  the page re-rendered around it; a refused action wiped the reason typed (React
  resets uncontrolled forms after an action) — fields are now controlled.
- Tests: `test/integration/office-appointments.test.ts` (27: roles, refusals,
  double-click, deadline acknowledgement, engineer removed on move, calendar down
  and recovery by reconciliation, cancel cleanup/recovery, no tenant email,
  concurrent moves/cancels/cancel-vs-move, invoice and in-progress refusals),
  route test (5), pure-rules test (8).

## Certificate return — done
- **Reproduced first:** a save at the *current* revision after submission cleared
  `submitted_at` and left the PDF in the review queue (the submission does not
  move the revision, so a second device's save still matched); a second submit
  under a different key made a second document. Both fixed: edits refused while
  `submitted_document_id` is set or a claim is live (in the `UPDATE`'s own
  `WHERE`); one live claim excludes every other.
- **Return**: `returnCertificateForCorrection` (capability `certificate:correct`,
  admin scope). One transaction that opens by locking the job row (release does
  the same), re-checks under the lock, marks the document returned, reopens the
  draft (fields kept, signatures NULL, revision+1, claim cleared) and writes the
  timeline. `releaseCertificate` refuses a returned document. Pending lists exclude
  returned; `listReturnedDocuments`, `latestOpenReturn` (derived).
- **No `certificate_return` table.** Three nullable columns on `document` +
  check (**migration 0014**) are enough: one return per document, open-ness
  derived. Journal `when` 1791000000000; down file; upgrade tested 14 → 15 with
  the owner's `npm run db:migrate`.
- UI: admin Return form and *Returned for correction* history; engineer job and
  generator show the reason; generator handles `submitted` refusals.
- Tests: `test/integration/certificate-return.test.ts` (17, incl. return-vs-release
  × 6 rounds, double return, stale save/sign/submit, late retry), unit reason test,
  migration upgrade/rollback additions.
- Three older tests in `engineer-certificate.test.ts` encoded the old un-submit
  behaviour and were rewritten to the new rule.

## Browser (disposable, stubbed providers, 6 Oct)
Admin booked for a no-email tenant (desktop), moved an allocated job (375px: engineer
off, old entry removed), cancelled an appointment with a fresh link, cancelled a job
(wrong word refused, reason kept). Engineer submitted at desktop, stale save refused
live (409 `submitted`); admin returned at 375px; engineer reopened (375px), saw the
reason, signatures empty, corrected, re-signed, resubmitted; admin released the
corrected document at desktop; certificate v1, renewal moved only then. Harness note:
screenshots in the emulated phone view lagged scrolling, so phone evidence is DOM
reads plus layout checks (`scrollWidth` = viewport); not an app defect.

## Gates (once, sequential, services stopped)
`npm test` 2483/2483; `npm run test:integration` 379/379; typecheck clean; lint 0
errors (1 old warning); build OK.

## Next action
Owner: `docs/FUNCTIONAL_ACCEPTANCE.md` §B in the disposable environment, then the
deployment order in `docs/RELEASE_HANDOVER.md` (**apply 0014 before the push**).
Do not start the visual pass until function is accepted.


---

# Payment collection and automatic invoicing (12 October 2026) — IMPLEMENTED, TEST MODE, SIMULATED PROVIDER ONLY

Start state verified: HEAD `8e2424b`, clean, 50 unpublished. Migration `0014` still
unapplied on the pilot (owner-reported); this adds `0015`. **Do not push, migrate,
send, charge or touch the TEST specimen or the first £90 booking.**

What exists (details: `docs/PAYMENTS_AND_BILLING.md`; owner steps:
`docs/PAYMENTS_SETUP.md`; checklist: `docs/FUNCTIONAL_ACCEPTANCE.md` bottom):
Stripe-hosted Checkout against the existing invoice's outstanding amount; payment
link `/pay/<id>.<MAC>` (no account, shows number + amount only); signature-verified
`POST /api/webhooks/stripe` with durable dedupe; refunds/disputes synchronised
without touching the issued invoice; recovery sweep (stored events, polling open
sessions); automatic invoicing on completion (per category, off by default, only
jobs completed after switch-on; older jobs by deliberate selection); holds; billing
attention list; per-category terms; BSCJ-owned receipt; configurable reminders;
Admin → Billing. Live keys refused in code.

**Evidence honesty:** all provider behaviour is tested against an in-memory double.
No real Stripe Checkout has been run. Browser evidence is the billing page only.

Gates (once, sequential, services stopped): unit 2519/2519, integration 455/455,
typecheck clean, lint 0 errors (1 old warning), build OK.

Decisions to review: receipts owned by BSCJ (Stripe receipts must be off);
`paid_via` column; reminders send only the latest missed offset; website jobs need
allocation before completion and have no billing address (see the architecture doc's
"gaps found"). Deployment: apply `0014` then `0015` before the push; `db:status`
before = 16 on disk / 14 applied.


---

# Payment review corrections (12 October 2026, after `5668e1c`)

1. **Refund / lost dispute no longer become a demand.** `suspendCollection` places an
   invoice-level `refund`/`dispute` hold (only when a refund *increased* what was
   refunded, or on transition to a lost dispute; never for surplus money that did not
   apply) and closes open Checkout sessions. `isCollectionSuspended` gates: Checkout
   (`under_review`), `/pay`, `paymentLinkIfCollectable` (invoice email, reminder, admin
   page), reminder scheduling and queued-reminder delivery. Admin invoice page shows
   gross paid / refunded / net / review status and **Resume collection** (confirmed);
   void remains the way to say nothing more is owed. Tests: 8 new in
   `test/integration/payments.test.ts` (full/partial refund, lost dispute without an
   "opened" event, duplicate/out-of-order, reminder queued before refund, manual payment
   under review, surplus refund, admin figures) + model unit test.
2. **Stripe acceptance isolation.** `docs/PAYMENTS_SETUP.md` rewritten: Stripe test mode
   does not sandbox email, calendar or the database; do not point test keys at the pilot.
   Plan A = `BSCJ_STRIPE_TEST_ACCEPTANCE=1 npm run browser:session` (throwaway DB, no
   calendar/Redis/email, Stripe test API only; refuses stubs, live keys, production;
   guarded by a test in `access-boundaries.test.ts`). Plan B = dedicated deployment with
   an empty database and controlled recipients.

**Remaining Stripe acceptance (all PENDING, needs owner credentials):** owner creates a
Stripe test account; supplies `sk_test_…` and the `stripe listen` `whsec_…` in their own
terminal (never chat); installs the Stripe CLI; then walks `FUNCTIONAL_ACCEPTANCE.md`
§C S1–S10. Email-arrival evidence additionally needs Plan B. Nothing Stripe-connected
has been run. Pilot untouched; nothing pushed/migrated/sent.


---

# Real Stripe sandbox acceptance — progress log (22 October 2026)

Environment: owner-started isolated app on `127.0.0.1:3210` (`BSCJ_STRIPE_TEST_ACCEPTANCE=1`,
disposable Postgres, no email/calendar), Stripe account *BSCJ Solutions Ltd sandbox*
(`acct_1UQVRzHs00eddlWa`). **The Stripe CLI's OAuth session had expired (401), so the
`stripe listen` forwarder was down for this session; webhook-dependent cases are
BLOCKED until the owner re-approves the CLI login.** The app itself talks to Stripe with
its own test key, so Checkout and recovery polling ran for real.

Fictional invoices (all £45.00, payer Ada Fixture): A `BSCJ-001000` (59c81343…), B
`BSCJ-001001` (bca0fa10-9fb6-4fbf-8088-92bf66833150), C `BSCJ-001002`
(7ad278c4-8c2b-4ee1-ac2f-5d4810f26536), D `BSCJ-001003`
(47d94886-1d54-436f-af45-4084340a6f54). B–D were created by **automatic invoicing**
(agency category switched on at 01:11 BST) when the fixture engineer marked jobs
`BSCJ-ACC0B/C/D` done through the UI.

Done against the REAL sandbox: **S1** (pay link shows only number and amount), **S2**
(real hosted page, "Sandbox", `Invoice BSCJ-001000`, £45.00, Apple Pay button present in
this browser), **S5 partial** (decline card shows "declined", same session retried),
**S3 negative half** (after a real successful `4242…` payment the return page said
"confirming… this page does not confirm it" and the database still had 0 payments), and
**recovery**: with no webhook delivered, the sweep polled Stripe, applied the paid
session exactly once (`poll:cs_test_…`), settled A as `paid_via=stripe`, one receipt queued.
**S10** passes with a synthetic live-shaped value (app refuses; harness refuses).

Still to do once the listener runs: S3 positive (verified webhook on B), S4/S6 duplicate
events, S5 via webhook (`payment_intent.payment_failed`), S7/S8 refund then resume, S9
expiry (explicit and natural).

---

# Real Stripe sandbox acceptance — continuation (22 October 2026)

**CLI auth:** the old reauth request (`oases_…`) was the wrong flow for an expired session.
`stripe login --new-session --non-interactive` issued a device pairing, `stripe login
--complete-device` polled while the owner approved. Account verified as *BSCJ Solutions Ltd
sandbox* `acct_1UQVRzHs00eddlWa`. `stripe listen` **requires an explicit `--events` list**
(this app handles: `checkout.session.{completed,expired,async_payment_succeeded,async_payment_failed}`,
`payment_intent.payment_failed`, `charge.refunded`, `charge.dispute.{created,updated,closed}`).
Listener secret matches the app's configured secret (compared privately); a forwarded
`checkout.session.expired` got `200` from the app, and real payments were forwarded `200`.

**Results (disposable DB, real Stripe sandbox):** S1, S2, S3 (webhook-applied, BSCJ-001001), S5,
S6, S7, S8, S10 passed; S4 queued-not-delivered; S9 explicit expiry passed. Details per row in
`docs/FUNCTIONAL_ACCEPTANCE.md` §C. Key facts:
- Late `payment_intent.payment_failed` after a success: invoice stays paid, attempt stays
  `completed`, only `last_error` is annotated (BSCJ-001002, events delivered out of order with the
  listener stopped).
- Replays are real event payloads fetched from Stripe and signed locally with the listener secret;
  `stripe events resend` only targets Dashboard endpoints.
- BSCJ-001002 was refunded (hold), explicitly resumed, then paid again (2 payments, net £45, 4
  receipts queued across 4 payments, none delivered).
- Stripe's own receipt setting is not readable by API; charges show `receipt_email` null. Owner
  to confirm in the Dashboard. Test mode does not prove live behaviour.
- **Natural expiry — OBSERVED (closed 01:28Z):** BSCJ-001003 Checkout `cs_test_a16CqV8Kmj2d…`,
  created 00:26:42Z with a 1 hour life, was left untouched. At 01:26:42Z Stripe reported it
  `expired`/`unpaid`; `stripe listen` forwarded the genuine `checkout.session.expired`
  (`evt_1UTAmEHs00eddlWaAjR9Lyjg`) and the app returned `200`; `provider_event` holds it
  `processed` against that session; the attempt is `expired`; the invoice is still `issued`
  with 0 payments; total payments (4) and receipt rows (4) are unchanged. A fresh Checkout then
  opened (`cs_test_a1VY9CUz…`, left open to expire on its own). One first click gave a dev-server
  `500 Invalid Server Actions request`; it did not reproduce on reload and the cause is not
  established (dev server, a recompile had happened since the page loaded is the likely
  candidate, unproven).

**Evidence labels.** Each S-row in `FUNCTIONAL_ACCEPTANCE.md` §C now says whether it rests on a
genuine Stripe-delivered webhook, a real Stripe payload replayed with a locally generated
signature, existing integration tests, a browser/DB observation, or an owner check still pending.
S4 proves receipt *queuing*, not delivery or Stripe's live receipt setting. The held Checkout
endpoint was not called directly in the sandbox (integration tests cover it). Unticked Resume:
the checkbox has no `required`, the database showed the hold unchanged, and server enforcement
(`confirm === "yes"`) had no test, so `src/app/admin/billing/actions.test.ts` (3 unit tests) was
added. No application code changed.

**Card-only recommendation** is in `docs/PAYMENTS_SETUP.md` ("Decision pending"); not implemented.

**Payment methods:** the app does not set `payment_method_types`; the Dashboard decides. The
sandbox configuration has Card, Apple Pay, Klarna and Revolut Pay on. Delayed methods are
handled safely in code (`payment_status !== "paid"` is not money; only `async_payment_succeeded`
or the sweep applies it). No account setting or product was changed.


---

# Controlled-release preparation (22 October 2026, after `d44aa09`)

- **Handover corrected** (`docs/RELEASE_HANDOVER.md` §0): live keys are refused in code and no
  variable enables them; two migrations (0014, 0015) are outstanding; Stage A deploys with payments
  disabled (nothing set), Stage B is isolated real-email acceptance, Stage C is later, explicit live
  activation with a reviewed code change. Incorporation, Stripe verification, VAT status, bank details
  and invoice wording are *not* assumed confirmed.
- **Card-only implemented locally** (`src/lib/payments/stripe-client.ts`): Stripe's current API
  *refuses* `payment_method_types` on Checkout Session creation, so the session sends
  `excluded_payment_method_types` (every non-card type). Verified through the app's own real call in
  the sandbox: before `card, klarna, link, revolut_pay, amazon_pay`; after `card, link`; hosted page
  Card + Apple Pay. Link remains (not excludable per session). Unit tests added. No Dashboard change.
- **"Invalid Server Actions request"**: reproduced with a native non-JavaScript form POST (dev server);
  not with fresh or recompile-stale pages; `permalink` did not fix it (reverted). Production behaviour
  unknown; post-deployment check recorded in the handover.
- Evidence left: BSCJ-001003 has an open Checkout session from the card-only check (will lapse).


---

# Release checks (22 October 2026, after `a785046`)

- **Durable method restriction replaced the blocklist.** Payment is ready only with
  `STRIPE_PAYMENT_METHOD_CONFIGURATION` (`pmc_…`); every Checkout session reads that configuration and
  is created only if it is cards/card wallets only with **Link off** (`method-config.ts`,
  fail-closed, 60 s cache). `payment_method_types` is rejected at API `2026-09-30.endive` (observed via
  CLI; the application sends no version header; webhook events show the same version). Link is not card-
  only (cards *and* qualifying US bank accounts). **Blocked on the owner creating the card-only
  configuration** (instruction in `docs/PAYMENTS_SETUP.md`); the sandbox Default configuration has 16
  methods on and is correctly refused.
- **Payment-button 500 fixed.** Local production build reproduced it from a native form POST: `no-referrer`
  made the browser send `Origin: null`, which Next's action origin check rejects. `same-origin` fixes it
  (native POST and JS click both reach Stripe; no referrer reaches Stripe). `src/app/pay/layout.test.ts`.
- **Disposable acceptance services stopped** after the evidence snapshot was refreshed
  (`docs/acceptance/stripe-sandbox-2026-10-22-snapshot.md`). The sandbox objects in Stripe remain.
- **Gates (once, after the final code change):** unit 2536/2536 (0 skipped); typecheck clean; lint 0 errors
  (1 old warning); build OK; integration **465/465**, 0 skipped. The earlier counts reconcile: 455 was the
  12 Oct figure before the refund/dispute tests; 464 was the count at `a785046` (those tests included);
  +1 new fail-closed test = 465; one intermediate run showed 408 because `payments.test.ts` failed to
  load against an outdated provider double (fixed).
- **Not done:** step 3 (one real sandbox card payment through the app with the final Checkout change) needs the
  card-only configuration id and a restart of the acceptance app with the owner's key.


---

# Final card-only sandbox payment (22 October 2026, after `20ca303`)

Owner created configuration `pmc_1UTBjkHs00eddlWaZfp7Oj09` (`BSCJ cards only`); the app's check accepted it. Fresh
disposable environment (owner-started, new database): agency invoicing/business details/billing address filled with
fictional values through the admin UI, BSCJ-001000 (£45) issued, one payment made through the app. Stripe's session:
`payment_method_configuration_details.id` = the configuration, `payment_method_types: ["card"]`; hosted page showed only
card. One **genuine Stripe-delivered** `checkout.session.completed` (`evt_1UTBsEHs…`) → 200 → one payment, invoice paid,
one receipt queued. No replays or further cases were run. Snapshot:
`docs/acceptance/stripe-sandbox-2026-10-22-card-only-final.md`. The Stripe CLI listener was stopped; the owner-started app
and its database were left running for the owner to stop (Ctrl-C in the terminal that runs the start script).

---

# Stage A executed (22 October 2026) — payments, automatic invoicing and reminders disabled

Owner-approved release of `f3d7c74`. Owner prerequisites (reported, not verifiable from here): Neon restore branch
`pre-stage-a-2026-10-22` created from `production` ~04:10 BST; Vercel Production was Ready at `f2a1eb3` beforehand and
**Ready at `f3d7c74` after the push**; none of the seven payment/test-mode variables present in Vercel.

- **Migration (verified):** immediately before, state matched the approved scope (HEAD `f3d7c74`, 62 ahead/0 behind,
  clean, pilot endpoint matched, 14 applied, 26 tables). `BSCJ_PILOT=1 db:migrate` applied `0014` and `0015`; `db:status` →
  **16/16 applied, 31 tables, 22 enums, "Up to date"**. Read-only check: five new tables empty; `document.returned_*` and
  `invoice.paid_via` present and unset; existing invoice (1, draft), job (1), document (1) unchanged.
- **Push (verified):** the first attempt from this environment failed on GitHub authentication (nothing sent). The owner pushed
  through GitHub Desktop; `origin/v2-compliance-platform` = `f3d7c74` (fast-forward, 0 ahead/0 behind).
- **Deployment:** Ready at `f3d7c74` per the owner. Independently consistent: bare `POST /api/webhooks/stripe` → **503** (the
  previous build answered 404).
- **Smoke, unauthenticated (all as expected):** `/`, `/admin/login`, `/portal/login`, `/schedule`, `/book`, `/sitemap.xml`,
  `/robots.txt` → 200; `/pay/x` → 404 (payments off); `/admin`, `/admin/billing` → 307 to login; webhook GET → 405; sitemap lists no
  admin/pay/portal URL; login pages and `/schedule` carry `noindex, nofollow`.
- **Smoke, database (read-only, ~after deploy):** no payment/attempt/provider-event/hold/attention rows, **no `business_setting`
  rows** (automation untouched), no invoice-related emails, no audit events or outbound email in the preceding 90 minutes.
- **Not done by me (needs an administrator session):** `/admin/billing` showing payment not configured with automatic invoicing off;
  `/admin/jobs` and the specimen job still "1 waiting for review" (look, do not click Release); agency portal property page
  (`Correct this tenant's details`); `/admin/reconcile`, `/admin/due`. The cron (15 min) ran billing maintenance harmlessly (no rows).
- **Still disabled / untouched:** payments, automatic invoicing, reminders; no Stripe or Vercel setting changed; real £90 booking
  and the unreleased TEST certificate not touched; no email or calendar message sent.
- The Neon branch is a restore point: keep it until the release is accepted, then delete it (it may count against plan limits).


---

# Stage A status and Stage B preparation (23 October 2026, after `3c845a8`)

**Stage A:** executed and verified except the signed-in checks. Migrations `0014`/`0015` applied (16/16, 31 tables); `f3d7c74` on origin
and Ready in Vercel (owner-reported; webhook `POST` → 503 corroborates); public and database smoke clean; payments, automatic invoicing
and reminders disabled. **Still blocked — needs an administrator/agency session the owner signs in to (never in chat):** `/admin/billing`
(payment not configured; automation and reminders off, **do not save**), the specimen job still "1 waiting for review" (**look only**),
`/admin/reconcile` and `/admin/due`, and the agency tenant-correction control (**do not submit**). No Chrome extension was connected;
the built-in browser pane is not signed in to the pilot. The Neon restore branch `pre-stage-a-2026-10-22` is **kept**; delete it only
after the owner confirms release acceptance.

**Stage B prepared locally (nothing created, deployed or sent):** `docs/STAGE_B_PLAN.md`. New code: a recipient allowlist
(`BSCJ_EMAIL_ALLOWED_RECIPIENTS`, `src/lib/email/recipient-guard.ts`, enforced in the single send function; the outbox treats
`recipient_not_allowed` as terminal), and a guarded `BSCJ_FIXTURE_RECIPIENT` override in `scripts/seed-invoicing-fixture.mjs` (refuses
without a one-entry allowlist, a named target host, and a non-pilot endpoint; all five refusals demonstrated). The pilot is unchanged
(variable unset = no restriction). Gates after these changes: unit 2543/2543; integration **466/466**, 0 skipped; typecheck clean; lint
0 errors (1 old warning); build OK. Not pushed: pushing `v2-compliance-platform` would redeploy the pilot, so Stage B uses a separate
branch `stage-b-acceptance`.

**Concrete next action:** the owner supplies the approved recipient address and approves the Stage B resources (plan §"What I need").


---

# B2B completion pass (26 October 2026, after `dc2fa94`)

Scope: finish the agency journey for first-agency onboarding; no new infrastructure. State verified: HEAD `dc2fa94`, pilot `f3d7c74`
(webhook POST 503), nothing pushed, pilot untouched. One checklist: `docs/B2B_COMPLETION.md`.

**Found and fixed (the smallest real blockers):**
- Agencies had **no renewals view**: the dashboard's "Compliance" tile said *Coming soon* and the portfolio is an address-ordered list.
  Added `/portal/compliance` ("Renewals"): scoped to the signed-in agency (`listDueWork` gained an optional `organisationId` applied to rows,
  page count and totals), overdue / due in an editable range / no date on file, "already in hand" with job links, "Request work", paging;
  dashboard banner and nav entry; "Support — coming soon" replaced by a phone/WhatsApp contact card. Dates are only those on file; nothing is guessed.
- The booking form did not say **who is invoiced**; it now states the landlord (current default) unless BSCJ agrees otherwise. Owner decision stays open.
- The import page now says up front what is **not** supported (PDF, photos, scans, old `.xls`) and the assisted route.
- Stale lines in `AGENCY_MEETING_CHECKLIST.md` (billing wording, VAT) corrected; first-agency onboarding sequence added (§7); renewals step added to `DEMO_SCRIPT.md`.

**Demonstrated this pass (harness, stubbed providers, fictional data):** agency dashboard, renewals (including a job in hand), booking form,
import page, jobs/invoices/landlords; **no horizontal overflow at 375px on any agency screen** (dashboard, portfolio, property, book, import, new,
renewals, jobs, job, invoices, landlords). Earlier-demonstrated flows (import, tenant/office scheduling, return/resubmission, release, invoicing)
were not re-run; evidence is in `READINESS_MATRIX.md`.

**Gates (once, after the final code change; harness stopped first):** unit 2543/2543; integration **469/469** (3 new scoping tests), 0 skipped;
typecheck clean; lint 0 errors (1 old warning); build OK.

**Still pending:** Stage A signed-in checks (owner must sign in to the pilot in the browser pane; read-only; do not save/Release); Stage B
(needs the approved inbox, resource and cost approval — see `STAGE_B_PLAN.md`). Neon restore branch kept.


---

# Stage A signed-in checks — admin half observed (26 October 2026)

Owner signed in to the deployed pilot (`bscj-v2-pilot.vercel.app`) in the browser pane; **read-only, nothing saved, no button clicked**.
- **/admin/billing:** "Not connected. Online payment is switched off (BSCJ_PAYMENTS_ENABLED is not 1)"; automatic invoicing **off** for direct and
  agency; reminders empty for both; payment terms empty; "Needs attention (0)", "Holds (0)", no earlier jobs waiting.
- **Specimen job (BSCJ-AWZQC6):** "1 waiting for review — uploaded and not released. The agency cannot see these, and nobody has been emailed."
  The new *Return for correction* control is present (0014 live); the document was not opened, released or returned.
- **/admin/reconcile:** loads, "Nothing outstanding." (not run). **/admin/due:** loads; 1 overdue (the pilot's own test property), 0 elsewhere.
- **Still pending:** the agency session check (tenant-correction control on an authorised property; do not submit) — needs the owner to sign in as the
  pilot agency user.


---

# Stage A — agency half observed; Stage A checks closed (26 October 2026)

Owner signed in to the pilot as the pilot agency user (read-only; nothing submitted). The agency portfolio lists its one property; the property
page shows **"Correct this tenant's details"** and **"Change tenant (someone new has moved in)"** under Tenant, plus Book work, the compliance
block and the job (BSCJ-AWZQC6, Completed). Together with the admin half (`cb41feb`), **every Stage A check is now observed**; Stage A is closed.
The deployed pilot is still `f3d7c74` (no Renewals tab yet — that ships with the next release). Neon restore branch `pre-stage-a-2026-10-22` is
kept until the owner confirms release acceptance. **Next:** Stage B inbox and approvals from the owner.

**18 November (third pass).** From HEAD `944361f`: office-only agency contact/billing editing (one billing record: the payer `customer` row is kept in step only where it still holds the old value; deliberate invoice-draft edits are kept and reported; issued invoices, jobs, preference and other agencies untouched; 9 integration tests); phone invoice screen fixed (grid overflow, scrollable focusable preview, table spacing, PDF one tap away, 32rem desktop column); sideways-scroll hints and focusable regions on the office jobs and invoices tables; refused agency forms no longer wipe what was typed; all captured phone screens reviewed end to end (`docs/demo/design-review/`, 375 and 390, no page-level overflow, focus order checked). Stage B: a send budget is now enforced in code (`BSCJ_EMAIL_MAX_SEND_ATTEMPTS`, `BSCJ_EMAIL_MAX_DELIVERED`, counted from the database, fail-closed), approval text rewritten with spend limits stated honestly, journeys B1-B12, user-only setup batch. Scheduling: dependency (Google Calendar + Upstash) documented, tiers proposed, nothing connected. Questionnaire consolidated in `B2B_COMPLETION.md`. Nothing pushed, migrated, created or sent.

**29 November 2026.** From WIP `60a9bae`: the five invoice-test failures were one cause (the test never marked the fixture
job completed); freeze and void guarantees extended and passing; legacy-invoice notices; branded invoice finished
(stamps behind content with margin banners, blank sample, qualifications line); agency-paid, landlord-paid and two-page
invoices issued through the app and re-verified after edits (`docs/demo/invoice-review/`); company identity updated
(register number not attributed to the company); email budget now an atomic database reservation in the one transport,
counting accepted sends, fail-closed; overflow cues on certificate steps and job views; screens re-captured
(`docs/demo/design-review/`); SMS/WhatsApp recorded as a planned follow-on; Stage B approval rewritten (command-line
deploy, no push, thresholds not caps). Pilot read-only: 16 applied, `0016`/`0017` pending. Nothing pushed, deployed,
migrated, created or sent. Next: owner and Jagjeet questions, then Stage B approval.
