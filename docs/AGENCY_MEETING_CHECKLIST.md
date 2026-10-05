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
      Today an invoice is addressed to the landlord but listed in the agency's
      portal as something BSCJ "has invoiced" the agency for — decide which is true.

## 6. Commercial details the owner must agree before real use
None of these exist in the code; the product refuses to invent them.
- [ ] Agency pricing (the £45 CP12 is the public price; agent pricing is not agreed).
- [ ] VAT status and number (invoices currently state "Not registered"; that is fixed in code and must be confirmed before a real invoice is issued) · bank details · payment terms · invoice wording.
- [ ] CP12 renewal interval used for reminders.
- [ ] Whether the public `/letting-agents` page is switched on (separate from
      whether an existing agency can use the portal).
