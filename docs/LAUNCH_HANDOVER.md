# Launch handover (13 December 2026)

## Decision register: supplied is not the same as configured on the pilot

| Decision | Supplied by the owner | Configured on the pilot |
| --- | --- | --- |
| BSCJ SOLUTIONS LTD is **not VAT registered**; no VAT line, rate, number or "zero-rated" wording | Yes (30 Nov 2026), in `docs/business-details.md` | Built into the code (no VAT anywhere); nothing to configure |
| Temporary payment destination: the previously supplied "Tegjot Singh trading as BSCJ Solutions" account, authorised by the owner pending a new company account; beneficiary name kept exactly as supplied | Yes. Details are private (`private/payment-details.local.md`, git-ignored) and are **not repeated here** | **No.** Entered only on the disposable demo; to be typed into the live Business details at release |
| Monthly agency invoices payable **14 calendar days after issue**, only for an agency that agrees to monthly billing | Yes | Built, not released; no agency is on monthly billing (default `per_job`) |
| Single-job payment terms | **Not supplied** | Unresolved; configuration stays empty |
| Inspections are performed by Jagjeet Singh with **Supreme Gas Ltd**; its registration and insurance are **never** attributed to BSCJ SOLUTIONS LTD | Yes | Wording rule in the code and docs |
| Two appliance-policy questions (what to record for an uninspected appliance's unassessable checks, etc.) | **Not answered** | Open; the specimen rule for "uninspected" stands as built |

No commercial details are being asked for again.

## Express Properties as the first agency: **identity unconfirmed**

The name appears only in this repository's own notes: first in `docs/IMPORT_PROFILES.md` on **21 September 2026** ("the first real-world case"), then
in `docs/acceptance/README.md` and `docs/OVERNIGHT_PROGRESS.md`. There is **no correspondence, agreement, contact, sample file or other primary record of it
in the repository**, and no later owner statement in this session names an agency. Treat it as *unconfirmed* until the owner confirms the agency, and
which software and export it uses. Nothing in the code is named after any agency. The importer stays generic; no vendor integration or continuous sync is claimed.

## Where the rest is written down

- Messaging decision, as-built behaviour, costs and setup: `docs/TENANT_MESSAGING_PLAN.md`.
- Release order, the migrate/deploy window, compatibility evidence, `db:release-check`, rollback limits: `docs/RELEASE_HANDOVER.md`.
- The external acceptance proposal (email, sandbox payment, monthly billing, portfolio updates, calendar/Redis, text messages): `docs/STAGE_B_PLAN.md`, "REVISED 13 DECEMBER 2026".
- Portfolio updates: `docs/IMPORT_PROFILES.md`. Monthly billing: `docs/MONTHLY_AGENCY_BILLING.md` (emailing not built; manual PDF is the workflow).
