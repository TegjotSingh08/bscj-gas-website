# B2B agency product — completion checklist (26 October 2026)

One checklist. Detail lives in `READINESS_MATRIX.md` (evidence per capability), `AGENCY_READINESS.md` (import and profiles),
`AGENCY_MEETING_CHECKLIST.md` (meeting questions **and** the first-agency onboarding sequence, §7), `DEMO_SCRIPT.md` (the
fictional-data demonstration) and `STAGE_B_PLAN.md` (real-email acceptance).

## Status

**Demonstrated** (real screens, disposable database, fictional data; provider behaviour stubbed; phone width where it matters)
- Agency account, own portfolio, per-agency import profile; CSV/XLSX import with preview, mapping, held rows, duplicate protection, no-write-until-confirm.
- Server-priced work request (CP12 £45, boiler £60, bundle £90, +£15/appliance beyond three on the certificate products); double-click → one job.
- Tenant self-scheduling; tenant with no email (explicit screens and recovery); tenant change vs correction; **office-arranged booking, move, cancel**.
- Engineer allocation, visit, certificate submission; **return for correction** and resubmission; admin review and release; agency opens only its own released documents.
- Invoice issue, void/replace, payment recorded; agency sees only its own invoices ("Billed to" wording).
- **Agency renewals view** (new, 26 Oct): scoped to the signed-in agency, overdue / due-in-range / no date, "already in hand", request work; dashboard banner; "Coming soon" tiles removed; all agency screens checked at 375px with no horizontal overflow.
- Booking form now states who is invoiced (the landlord, unless BSCJ agrees otherwise); import page states up front what is **not** supported (PDF, photos, scans, old `.xls`) and the assisted route.
- Sandbox card payment end to end (card-only configuration), webhook, refund hold/resume, expiry — `FUNCTIONAL_ACCEPTANCE.md` §C.

**Implemented, awaiting verification**
- Stage A authenticated checks on the deployed pilot (needs the owner signed in): `/admin/billing` (payments not configured; automation and reminders off — do not save), specimen job still "1 waiting for review", `/admin/reconcile`, `/admin/due`, agency tenant-correction control.
- **Real email delivery** (invoice, receipt, reminder, suppression, recipient guard) — Stage B, not yet approved or created.
- The deployed-build pay button with and without JavaScript (fixed and verified on a local production build).

**Genuinely missing** (none blocks onboarding a first agency; all are deliberate or deferred)
- Agency-side online payment link and payment status: payments are disabled by design until Stage C; invoices are paid by the printed details.
- SMS/WhatsApp sending to tenants (by design); agency "Support" messaging (replaced by a contact card — phone/WhatsApp).
- Extraction from PDFs/scans (by design, not promised).

**Owner decision** (the code refuses to invent these)
1. Agent pricing figures (account prices; public `/letting-agents` page stays off until then).
2. Billing responsibility per agency — landlord (current default) or agency.
3. Legal entity on invoices, payment terms, "how to pay", bank details; VAT status for the issuing entity (configuration, currently "not registered").
4. CP12 renewal interval/policy for reminders; who supplies the landlord address on the record; policy for tenants with no email.
5. Whether to allow a record to be submitted without a landlord address.
6. Stage B approvals (inbox, resources, costs) and, separately and later, Stage C (live Stripe).

## Operational limitations to state to an agency
- One portfolio file at a time, ≤500 properties and 2 MB; CSV or .xlsx only. BSCJ sets the column mapping per agency.
- Tenants reach appointments by email link or reference + postcode; BSCJ can book on their behalf. Nothing is sent about an office cancellation — the office tells the tenant and agency.
- A released certificate is corrected by releasing a new version. Renewal dates move only when BSCJ releases a certificate.
- Online card payment is not available yet; invoices are paid as printed.
