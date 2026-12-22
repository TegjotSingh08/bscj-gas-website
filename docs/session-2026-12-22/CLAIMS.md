# Claim register: public pages, 22 December 2026

"Today" means BSCJ offers it now by phone, WhatsApp, email or `/book`. "Demonstration" means it runs
locally with fictional data and no agency uses it. Pages are those behind `BSCJ_AGENCY_PAGE=1` unless
marked *both*, which also change with the flag off.

## Corrected

| Where | It said | Why it changed | It says now |
| --- | --- | --- | --- |
| Services, home, agents | Portal features described as if in use | No agency has access | "Use today" and "See in a demonstration", side by side |
| How it works | The portal journey as the current process | Same | Six steps as done today, then "How the portal handles it" |
| Who does what | BSCJ "reviews and releases" certificates | An internal software step, not a service | BSCJ arranges the work, sends certificates and invoices, and is the single contact |
| Letting agents | "We do not keep the spreadsheet" and a link to `/portal/login` | Untrue, and the link is a 404 on this site | Both removed |
| Commercial enquiries | Monthly consolidated invoicing | Built, never used, no agency has agreed to it | Removed |
| Agency login | "Sign in" with no account to sign in to | Access is by arrangement | "Agency portal access"; no account needed to ask for work |
| Request a demo | "Fifteen minutes" | No evidence | Removed |
| About and trust row, *both* | "Fully insured" | No insurance in BSCJ SOLUTIONS LTD's name is confirmed | "Family-run business, local to Wolverhampton" |
| Trust row and share image, *both* | Wording that could read as BSCJ holding the registration | The registration is the engineer's | "Gas Safe registered engineer" |

## Kept, with evidence

| Claim | Evidence |
| --- | --- |
| £45, £60, £90, "Save £15", £15 per further appliance | Product registry; the figures are calculated in code |
| Work by Gas Safe registered engineers; "ask to see the ID card" | Owner's approved wording |
| Company name, number and registered office | `docs/business-details.md` |
| Portal pictures | Each labelled "Demonstration data"; a test enforces it |

## For the owner to confirm

| # | Claim | Where | Question |
| --- | --- | --- | --- |
| 1 | "10 years' experience" | Trust row, About, `/book`, *both* | Whose ten years? BSCJ SOLUTIONS LTD was formed in October 2026, so this must be the engineer's |
| 2 | Digital certificate "emailed the same day" | Most pages, *both* | Is this always met for agency jobs too? |
| 3 | "We arrange a time with the tenant" | Agent pages | Who makes those calls today, and how quickly? |
| 4 | Insurance | Removed | Send the certificate in the company's name and the line can go back |

## Legal pages: flagged, not rewritten

- **Privacy** says bookings use "Google Calendar Appointment Scheduling" and an embedded calendar. Bookings
  now use BSCJ's own form. The page does not mention the services that handle booking details: Upstash
  (30-minute holds), Resend (confirmation email) and Postcodes.io (postcode check). This is a data
  protection notice, so it should be corrected, with the owner's approval of the wording. **The live
  site has the same gap today**, so it does not have to hold up this release.
- **Privacy** still has an unconfirmed ICO registration number.
- **Terms** have not been reviewed by a solicitor (already recorded).
- `docs/CONSUMER_RIGHTS.md` names an old terms version (`2026-08-24`). The code is right.
