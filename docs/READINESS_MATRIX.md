# Readiness matrix — 5 October 2026

Four columns, kept apart on purpose. **"Locally demonstrated" means walked
through the real screens on a disposable database with fictional data and
stubbed providers. It is not evidence that anything works live.** "Observed
live" is the owner's own report and was not checked from this branch.

| Capability | Implemented | Locally demonstrated | Observed live (owner-reported) | Needs owner / deployment acceptance |
| --- | --- | --- | --- | --- |
| Agency account, portal sign-in, portfolio | ✔ | ✔ agent + rival agency | pilot accounts exist | — |
| Per-agency import profile (admin) | ✔ | ✔ saved through `/admin/organisations/<id>` | — | BSCJ to configure each real agency from their real export |
| CSV import | ✔ | ✔ (integration suite) | — | — |
| XLSX import (single sheet, preamble, spacing rows) | ✔ | ✔ preview 3, confirm 3, reimport 0 | — | — |
| Multi-sheet workbook: sheet choice, header-row choice | ✔ | ✔ nothing pre-selected; archive row not imported | — | — |
| Changed export (renamed mapped heading) warning | ✔ | ✔ names `PC`, `Email` | — | — |
| Failed / unreadable uploads | ✔ | ✔ broken `.xlsx`, legacy `.xls`, no profile → actionable message | — | — |
| Import books nothing, sends nothing | ✔ | ✔ DB counts unchanged | — | — |
| Agency isolation (profiles, portfolio, job, document) | ✔ | ✔ rival: 404 on document, job, property; anonymous 401 | — | — |
| Work request, server-priced (£45 CP12) | ✔ | ✔ desktop + 375px; double-click → one job | — | **Agent pricing is not agreed** |
| Tenant self-scheduling (reference + postcode) | ✔ | ✔ desktop + 375px; wrong postcode refused; double-confirm → one booking, one calendar event (stub) | first tenant journey observed 21 Sep | Real calendar behaviour is live-only |
| Stale invitation after tenant already booked | ✔ | ✔ worker cancelled it (`job_not_schedulable`) | — | — |
| Admin engineer allocation | ✔ | ✔ | — | — |
| Engineer: on site, connected record, drift update, signature, submit | ✔ | ✔ desktop; signing a date change clears the signature (by design) | connected PDF submission succeeded on pilot | Phone-width generator not exercised |
| Submission alone issues nothing / moves no renewal | ✔ | ✔ 0 certificates, 0 cycles after submit | ✔ pilot specimen still unreleased | — |
| Admin opens PDF, release gated on opening it | ✔ | ✔ | admin retrieval succeeded on pilot | — |
| Release issues certificate and sets renewal | ✔ | ✔ cycle 2027-10-04, source labelled correctly | — | **CP12 renewal policy** (admin reads the date off the PDF today) |
| Agency opens its released document | ✔ | ✔ 200 `application/pdf` | — | — |
| Invoice: refuses without business details / billing address | ✔ | ✔ | — | — |
| Invoice issue (typed ISSUE), immutable, one live invoice per job, agency sees it | ✔ | ✔ `BSCJ-001000`, Outstanding, PDF opens | — | **VAT status, bank, terms, wording, legal identity** (fictional values used) |
| Invoice delivery, mark paid, void | ✔ | ✘ not exercised | — | — |
| Certificate email delivery | ✔ | ✘ not exercised (0 sent) | — | Provider/domain acceptance |
| Renewals due list (`/admin/due`) | ✔ | ✘ not viewed | — | — |
| Annual boiler service / bundle booking | ✔ | ✘ not walked | — | Service content is unconfirmed by design |
| Public `/letting-agents` page | ✔ (flagged off) | — | — | Owner decision; **separate** from the portal, which works without it |
| Migrations 14 of 14 through `0013` | ✔ | ✔ chain applied on disposable DB | ✔ owner-reported | — |
| Keyboard-only pass | — | ✔ import page only | — | Rest not done |

## Findings from the walk-through (fixed unless marked open)

- Job status on the agency portal read a raw `completed` and kept telling the
  agency "we will contact the tenant". **Fixed.**
- A renewal set from a released certificate was labelled "Entered by your
  agency". **Fixed.**
- Sheet chooser pre-selected the first (possibly archived) sheet; its option
  cards overflowed at 375px. **Fixed.**
- Refusal copy told agencies to "map the columns" — they cannot. **Fixed.**
- **Open (product):** tenants with no email address get neither the scheduling
  invitation nor the confirmation (confirmation stays pending as
  `tenant_email_missing`). Phone-only tenants must be told the reference by
  phone and use `/schedule`.
- **Open (product):** a gas safety record can be submitted with the
  landlord's address blank; the import had none and nothing prompts for it.
- **Open (product):** the invoice's payer is the landlord, yet the agency
  portal says "everything BSCJ has invoiced <agency> for". Who is billed is an
  owner decision.
- **Open (minor):** the job list on the agency property page prints the raw
  lifecycle word (`completed`).
- **Open (limitation):** the invoice's VAT status is fixed in code as "Not
  registered" and is not editable. It is shown on every invoice; the owner has
  to confirm it is true before any real invoice is issued.
