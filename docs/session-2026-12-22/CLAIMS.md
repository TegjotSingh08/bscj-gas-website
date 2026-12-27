# Claim register: public pages, 22 December 2026, updated 23 December 2026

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

## Removed or reworded on 23 December 2026: not supported

The owner treats these as unsupported. Nothing was put in their place that needs new evidence. A test,
"no years of experience, insurance or same-day certificate is promised" in `src/lib/public-content.test.ts`,
stops them coming back.

**"10 years' experience": removed.** It did not say whose. BSCJ SOLUTIONS LTD was formed in October 2026.

| File | Where it was seen |
| --- | --- |
| `src/lib/business.ts` | The stored values for experience and insurance |
| `src/components/TrustRow.tsx` | Trust row. That tile now reads "Digital certificate / Emailed to you, no extra cost" |
| `src/app/about/page.tsx` | Page description and body |
| `src/app/book/page.tsx` | Line under the prices on phones |
| `src/app/page.tsx` | "One engineer" card |

**Certificate emailed "the same day": now "by email" or "emailed to you", with no time promised.**

| File | Where it was seen |
| --- | --- |
| `src/lib/business.ts` | The shared delivery sentence, shown on home, About, How it works, Letting agents, the questions and the booking confirmation |
| `src/app/layout.tsx`, `src/app/landlords-and-homeowners/page.tsx`, `src/app/gas-safety-certificate-wolverhampton/page.tsx` | Search descriptions; the landlords page introduction |
| `src/app/page.tsx` | Top of page, landlord list |
| `src/app/letting-agents/page.tsx` | Card title |
| `src/components/CTABand.tsx`, `src/components/PricingCards.tsx`, `src/components/b2b/parts.tsx`, `src/components/b2b/HomeB2B.tsx` | Closing banner, price list, "use today" list, trust strip, homeowners section |

**Still there on purpose:** "Same-day *appointments* are often available" by phone or WhatsApp (`src/lib/business.ts:164`,
shown at `src/app/page.tsx:149`, `src/app/contact/page.tsx:59`, `src/app/gas-safety-certificate-wolverhampton/page.tsx:246`
and `src/lib/faqs.ts:60`). It is a different statement, approved on 19 August 2026. The old terms at
`/terms/2026-08-31` are a record and are unchanged.

## Still published, waiting for a decision

**Who contacts tenants.** Confirmed by the owner on 24 December 2026: BSCJ contacts tenants and arranges appointments
directly. The agency pages now say so in those words. Nothing in this website contacts a tenant: it only passes the name
and number to BSCJ, who do it. Tenants choosing their own time, and agencies entering keys or codes themselves, are
shown only as part of a demonstration. The Terms still contradict this in section 8: see
`TERMS_TENANT_ACCESS_PROPOSAL.md`.

| File and line | It says |
| --- | --- |
| `src/components/b2b/HomeB2B.tsx:9` | "BSCJ contacts the tenant and arranges the appointment" (24 December) |
| `src/app/how-it-works/page.tsx:19` | The same, then "we agree keys or an access code with you" (24 December) |
| `src/app/letting-agents/page.tsx:51` | The same, then "we agree keys or an access code with you" (24 December) |
| `src/app/letting-agents/page.tsx:64` | "BSCJ contacts the tenant about the work you asked for. We do not market to them" (24 December) |
| `src/app/page.tsx:279` (agency page off) | "we arrange access directly with them" |
| `src/app/gas-safety-certificate-wolverhampton/page.tsx:249` | "so we can arrange the visit directly with them" |
| `src/components/booking/DetailsForm.tsx:298` | "So we can arrange access directly with them" |
| `src/lib/faqs.ts:69` | "so we can arrange the visit directly with them" |
| `src/app/terms/page.tsx:355` | "so we can arrange access directly with them". Section 8 of the same page says arranging access with the tenant is the landlord's responsibility |
| `src/app/privacy/page.tsx:97` | Tenant details used "only to arrange access" |
| `src/app/how-it-works/page.tsx:27`, `src/app/portfolio-management/page.tsx:18` | A private link lets the tenant choose. Shown as a portal demonstration, not a service in use |

**One engineer.** `src/app/page.tsx:358` ("The same Gas Safe registered engineer does the work") and
`src/app/about/page.tsx:54` ("not being passed to… a subcontractor you have never heard of"). Both show only with
the agency page off, as on the live site today. They hold only if one engineer does all the work and the relationship is as described.

## For the owner to confirm

| # | Question | What depends on it |
| --- | --- | --- |
| 1 | Whose ten years, and can it be shown? | Whether an experience line can return, saying whose it is |
| 2 | Is there a delivery time for the digital certificate that is always met? | Whether a time can be promised again |
| 3 | Answered on 24 December: BSCJ contacts tenants. Still open: do you approve the Terms correction? | `TERMS_TENANT_ACCESS_PROPOSAL.md` |
| 4 | Is there insurance in BSCJ SOLUTIONS LTD's name? | Whether an insurance line can return |
| 5 | Is one engineer doing all the work, and is that person part of BSCJ? | The two lines above, and the privacy page |

The system branch (`work/system-baseline`) still has the older public pages, with the claims removed here. They go
when this branch is merged into it.

## Legal pages: flagged, not rewritten

- **Privacy** is out of date here and on the live site: differences, proposed wording and facts to confirm are in
  [`PRIVACY.md`](PRIVACY.md).
- **Terms** have not been reviewed by a solicitor (already recorded).
- `docs/CONSUMER_RIGHTS.md` names an old terms version (`2026-08-24`). The code is right.
