# Agency meeting checklist

Bring: a sample export (ask for **fake or redacted rows**), the price sheet the
owner has agreed, and `docs/acceptance/xlsx/agency-b-portfolio.xlsx` as an
example of what we read.

## 1. How they export their portfolio
- [ ] Which system, and the exact menu path to export properties.
- [ ] Format: **CSV or Excel (.xlsx)**. Anything else (.xls, .numbers, .ods, PDF):
      ask them to Save As .xlsx/CSV; we do not read PDFs or scans.
- [ ] One file or several? Max 500 properties per upload; split larger.
- [ ] Is there a title row above the headings? Several tabs? Which tab is current?
- [ ] Do they export on a schedule, and does the layout ever change?

## 2. What their columns mean (go column by column)
- [ ] Address: one field or separate? If one, is the postcode inside it?
- [ ] If both an address and a postcode column exist, do they ever disagree?
      (Those rows are held, never guessed.)
- [ ] Phone numbers: stored as text? (Excel drops leading zeros in number cells;
      we report it and never add a zero back.)
- [ ] The second name column ("Occupier", "Contact"): a tenant, or unconfirmed?
      Unconfirmed creates **no tenancy**.
- [ ] Date columns: day-first or month-first? Is "expiry" a CP12 expiry?
- [ ] Any formulas? Pasting values avoids stale results (we flag them).

## 3. Settings BSCJ configures (admin, per agency)
Column headings that differ from ours · address mode · date order · occupier
meaning · what to do with a landlord who has no email · internal notes.
The agency cannot change these; they see them on every preview.

## 4. Missing information and identity decisions
- [ ] Landlords with no email: hold the row, record without contact, or match
      an existing landlord by name (always confirmed by the agent).
- [ ] Same landlord name, different people? (Never merged on name alone.)
- [ ] Who answers questions about held rows, and how quickly?

## 4b. Things the walk-through showed to ask about
- [ ] **Tenant email addresses.** A tenant with only a phone number gets neither
      the scheduling invitation nor the confirmation (BSCJ's screen and the
      agency's job page both say so, and what to do; adding an address later
      reaches open jobs). Can the export supply tenant
      emails, or will the agency pass the reference on by phone (the tenant then
      uses the "Find your appointment" page with reference + postcode)?
- [ ] **Landlord address.** The gas safety record has a landlord address box.
      Imports carry none, and nothing stops a record being submitted without it.
      Who supplies it?

## 5. Responsibilities
- [ ] **Booking:** the agency requests work per property; the tenant picks the
      time; BSCJ allocates the engineer. Import books nothing and sends nothing.
- [ ] **Documents:** a certificate is visible to the agency only after BSCJ
      reviews and releases it. Queries on a document go through the portal.
- [ ] **Billing:** who is invoiced (agency or landlord), when, how it is paid.
      Today an invoice is addressed to the landlord (the booking form and the
      agency's invoice list both say so, with a "Billed to" column). Confirm that
      is the arrangement, or agree otherwise *before* the first invoice is issued.

## 6. Commercial details the owner must agree before real use
None of these exist in the code; the product refuses to invent them.
- [ ] Agency pricing (the £45 CP12 is the public price; agent pricing is not agreed).
- [x] VAT status: BSCJ SOLUTIONS LTD is not VAT registered (confirmed 30 November 2026). Do not call it zero-rated.
- [ ] Bank details (temporary destination supplied; company account intended) · payment terms (single-job invoices still unset; monthly agency invoices: 14 days from issue, `MONTHLY_AGENCY_BILLING.md`; ask this agency to agree) · invoice wording.
- [ ] CP12 renewal interval used for reminders.
- [ ] Whether the public `/letting-agents` page is switched on (separate from
      whether an existing agency can use the portal).

## 7. First-agency onboarding sequence (BSCJ's steps, after the meeting)
1. **Contacts.** Create the agency (Admin → Agencies) and invite the named user(s); they set their own password. One owner per agency to start.
2. **Portfolio mapping.** Ask for the real export; open it; set the agency's import profile (column mapping, address mode, date order, occupier meaning, missing-landlord rule). Do a preview with the agency on screen — it writes nothing — and fix what it flags.
3. **Import once**, confirm, then check the **Renewals** page together: overdue, due, and "no date on file" should match what they expect.
4. **Services and prices.** Before they request anything, enter the agreed prices in **Agencies, Prices** and make them active (a flat price needs no monthly commitment). No agreement means list prices. The booking form shows the price the server will charge.
5. **Payer.** Confirm who is invoiced (default: the landlord). Make sure each landlord has a billing address, or decide who supplies it.
6. **Terms and invoicing.** Business details, payment terms and "how to pay" entered (Admin → Business details); automatic invoicing stays off until the owner turns it on for this agency.
7. **Tenant contact path.** Tenants without an email: agree phone-and-reference, or the agency adds addresses. Office booking is available when nobody can self-schedule.
8. **Access test.** The agency signs in on a phone, opens Portfolio, Renewals, requests one real job, and sees it in Jobs. Show them how to tick several properties at once, and **Renewals, Download records**, where they download their register and certificates. A second agency must not see it.
9. **First certificate.** BSCJ reviews and releases it (never a test document); confirm the agency can open it.
