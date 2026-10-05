# Readiness matrix — 5 October 2026 (final pass)

Four columns, kept apart on purpose.

- **Implemented** — the code exists and its tests pass.
- **Demonstrated locally** — walked through the real screens on a disposable
  PostgreSQL with **fictional data and stubbed providers**
  (`BSCJ_STUB_PROVIDERS=1 npm run browser:session`). "Accepted by the email
  provider" in that setting means *the stub accepted it*. It is not evidence of
  inbox delivery, and no real recipient, calendar or provider was contacted.
- **Observed on the deployed pilot** — the owner's own report; not checked from
  this branch.
- **Awaiting owner configuration or live acceptance.**

| Capability | Implemented | Demonstrated locally | Observed on the pilot | Awaiting owner / live acceptance |
| --- | --- | --- | --- | --- |
| Agency accounts, portfolio, per-agency import profile | ✔ | ✔ | pilot accounts exist | BSCJ configures each real agency from its real export |
| CSV and XLSX import (single sheet, preamble, spacing rows, multi-sheet, header chooser, changed-export warning, refusals) | ✔ | ✔ incl. confirm, reimport (0 added), second agency refused without a profile | — | — |
| Import sends nothing, books nothing | ✔ | ✔ | — | — |
| Work request, server-priced (CP12 £45, boiler £60, bundle £90; +£15 per appliance beyond three on the two certificate products) | ✔ | ✔ prices checked for 1 and 6 appliances; double-click → one job; keyboard-only booking | — | **Agent pricing is not agreed** |
| Tenant self-scheduling by reference + postcode | ✔ | ✔ desktop and 375px; wrong postcode refused; double-confirm → one booking; works with no tenant on file | first tenant journey observed 21 Sep | Real calendar behaviour is live-only |
| Correct the same tenant's details (prefilled, in place) vs replace the tenant (nothing moves; per-job reassignment; old door closed; messages parked, never sent to either occupant) | ✔ new | ✔ both paths in the browser; vacancy, concurrency, other agencies and historical tenancies in integration | — | Decide whether an import's tenant change should ever be treated as a correction (today it is a replacement, and open jobs then need reassigning) |
| Tenant without an email: what blocks delivery, the self-service route, recovery | ✔ new | ✔ BSCJ and agency screens say why; resend refused; agency adds the email; the original invitation went once; the appointment confirmation followed | — | Policy for phone-only tenants (see owner list) |
| Admin engineer allocation | ✔ | ✔ | — | — |
| Engineer: start visit, connected record, profile drift update, signature, save/reopen, submit | ✔ | ✔ at 375px (JS-driven pointer strokes on the real signature pad) and desktop | connected PDF submission succeeded on the pilot | Engineer profile for each real engineer |
| Submission alone issues nothing and moves no renewal | ✔ | ✔ 0 certificates, 0 renewal cycles after submit | ✔ pilot specimen still unreleased | — |
| Blank landlord address: prompt before submit, note beside release; never forced, never copied from the property | ✔ new | ✔ both paths (typed → no prompt; "submit as it stands" → admin note) | — | Whether a landlord address should become **required** (not decided) |
| Admin opens PDF (release gated on opening it), releases; renewal set only at release | ✔ | ✔ at 375px and desktop; renewal 2027-10-04 only after release | admin retrieval succeeded on the pilot | CP12 renewal policy (admin reads the date off the PDF) |
| Agency opens its released document; other agency / anonymous refused | ✔ | ✔ 200 PDF; rival 404; anonymous 401 | — | — |
| Certificate email (chosen recipients, PDF attached, exactly-once) | ✔ | ✔ customer only: one stub-accepted message with the PDF, agency not included; the recipient's checkbox is then disabled | — | Provider/domain acceptance on the live account |
| Boiler-service-only job: no gas-safety-record screens, no draft, £60, correct wording, completes without a certificate | ✔ new | ✔ agency, admin, engineer, tenant page, invoice | — | What the service includes is unconfirmed by design and is not described |
| Bundle (CP12 + service): record required as CP12, £90 invoice line | ✔ | ✔ | — | — |
| Invoice: refused without business details / billing address; typed `ISSUE`; immutable; one live invoice per job | ✔ | ✔ | — | — |
| Invoice void (reason required, number kept) and replacement | ✔ | ✔ `BSCJ-001001` voided, `BSCJ-001002` issued with the corrected address; void hidden from the agency | — | — |
| Invoice delivery and payment | ✔ | ✔ two stub-accepted emails; admin and agency both show Paid | — | — |
| Agency invoice wording: who is billed vs who is viewing | ✔ new | ✔ "Billed to" column and note | — | Who should be billed (agency or landlord) |
| Invoice and certificate PDFs | ✔ | ✔ inspected: £60 and £45 invoices; TEST certificates | — | — |
| Renewals list | ✔ | ✔ | — | — |
| Keyboard | — | ✔ sign-in, booking form (arrow keys, Enter), tenant lookup (error is `role=alert`), import page | — | Not every admin screen was keyboard-walked |
| Public `/letting-agents` page | ✔ (flagged off) | — | — | Owner decision; **separate** from the portal, which works without it |
| Migrations 14 of 14 through `0013` | ✔ | ✔ chain applied on the disposable DB | ✔ owner-reported | — |

## VAT: historical confirmation, current configuration, what is still an owner decision

- **Historical confirmation.** `src/lib/settings/business-identity.ts` and
  `docs/V2_CURRENT_STATE.md` record that BSCJ is **not VAT registered**,
  confirmed 16 September 2026, and that the website's £45 is presented as a
  simple total with no VAT wording (decided 19 August 2026,
  `docs/business-details.md`).
- **Current configuration.** The VAT position is a modelled setting, not a
  hard-coded assumption: `NOT_VAT_REGISTERED` is the stored default, the whole
  registered shape (number, rate in basis points, effective date) exists, and
  the invoice snapshots whatever was true when it was issued. The admin screen
  states the position and says changing it is a deliberate act needing a rate
  and a date. Nothing in this pass touched tax treatment, rates or any issued
  invoice.
- **Still an owner decision.** None about today's treatment. The only thing to
  keep in view is the legal-entity change recorded in the same file (Supreme
  Gas Ltd now; BSCJ Solutions intended around 4–5 October 2026): VAT status
  belongs to the entity that issues the invoice, so whoever issues invoices
  after that change should confirm the entity's status before the first one.

## Stub boundary

The provider stub (`scripts/browser-fixtures.mjs`) already refuses to load
under `NODE_ENV=production` and without `BSCJ_TEST_FIXTURES=1`. The disposable
session wiring is opt-in (`BSCJ_STUB_PROVIDERS=1`), sets throwaway credentials
and `.invalid` hosts, and now also refuses at the harness level when
`NODE_ENV=production` or when the database is anything other than the
disposable one. A test in `test/integration/access-boundaries.test.ts` asserts
all four. No parallel stub framework was added.

## Findings from the walk-through

Fixed in this pass: agency invoice wording; raw status words in the property's
job list; the only agency route to add a tenant email did not reach an open job
(the first fix (repointing every open job) was too broad and is replaced by an in-place contact correction plus a per-job reassignment);
"send again" could queue a second invitation while one was pending; the
boiler-only job inherited CP12 screens, wording and the tenant email subject;
a no-tenant job said "we will contact the tenant"; raw message-kind labels.
Earlier in the pass: job status wording, renewal "Source" label, sheet chooser
pre-selection and overflow, refusal copy, generator banner, "Import another
file".

Still open (product questions, not defects):

- Tenants with **no email** can only be reached by phone and the reference
  route; there is no SMS or WhatsApp sending (by design).
- An import that changes a property's tenant is a **replacement**: its open
  jobs then wait for the agency to give them over (the preview already says the
  current tenancy is ended).
- A job on a property with **no tenant** cannot be given an appointment by BSCJ
  in the UI; the route is the tenant (or the agency) using the reference and
  postcode at `/schedule`.
- A submitted gas safety record cannot be reopened by the engineer; a missing
  landlord address after submission is raised with the engineer, and any
  correction goes through the office's own versioning.
- Appointment-confirmation emails for a tenant with no address stay pending,
  then fail after five attempts, and are not re-queued by "send again" (which
  re-sends the invitation only).
