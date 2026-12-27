# Public website: release candidate

27 December 2026. **Prepared, not published.** Nothing has been pushed, merged, deployed or configured. Publishing needs
the owner's explicit approval.

## The candidate

| | |
| --- | --- |
| Branch | `work/public-booking` (on this computer only) |
| Code commit | `36e366a` (later commits change only documents). It replaces `373fee5` |
| Built on | `93b3ad8`, the corrected marketing work, which came from the approved design `711c498` |
| Live now | `main` at `ea3ccdd`, released 31 August 2026 |
| Merge | 0 commits behind `main`, so it merges cleanly |

**Tenant scheduling is not in this release.** "Ask BSCJ to arrange a time with my tenant" is absent from every page here.
It is a later, separate candidate: see "Next, not now" below.

**Three separate things.** This release is the first one only.

1. **Public marketing and private booking**: this candidate, Vercel project `bscj-gas-website`.
2. **Agency portal** and 3. **owner and engineer platform**: branch `v2-compliance-platform`, on the separate pilot
   project. No code from it is here, and nothing here needs it.

## What changes for visitors

| Page | Change |
| --- | --- |
| Home | On a phone, "Homeowner or landlord? Book a gas safety check" is the first thing under the header, before the agency headline. On a computer the agency headline, dashboard, demonstration and login stay as approved, and the same panel is a row across the top of that hero |
| Header and menu | Orange "Book a gas safety check" button on tablets and computers. The phone menu is grouped: your home or rental, letting agents, BSCJ |
| `/book` | Opens at the top, so the heading and prices are seen first. Service names are larger. The bottom bar shows Call and WhatsApp only, because the visitor is already booking. A message appears if no dates are free |
| Service links | "Book a service, £60" and "£90 both" now open with that service selected. They used to open on the £45 certificate |
| Homeowners & landlords, boiler servicing, certificate | Prices, what happens after booking, and how the engineer gets in |
| All pages | Moving between pages always starts at the top. It could stop part-way down |

The agency pages from the approved design are also new to the public site: letting agents, portfolio management, how it
works, request a demonstration, commercial enquiries and agency login.

**The panel is one element, not a phone copy and a desktop copy.** The order on screen, read aloud and by Tab key is
the same at every width. That is why it is above the headline on a computer rather than in its old place below it.

**Unchanged, checked by comparison with the live commit:** prices, appointment lengths, hours, limits, notice, 30-minute
holds, calendar, duplicate protection, email, every booking API and all dependencies. `/book` and `/book?src=qr` still
open on the £45 certificate.

## Which page an advert should open

| Advert is about | Address |
| --- | --- |
| Gas safety certificate, CP12 | `/gas-safety-certificate-wolverhampton` |
| Boiler service | `/gas-safety-and-boiler-servicing` |
| Prices, or both together | `/landlords-and-homeowners` |
| Straight to booking | `/book`, `/book?product=boiler-service`, `/book?product=cp12-boiler-service` |

No further landing page is needed.

## Before accepting bookings from adverts

**Needs a decision (recommended before adverts start):**

1. **Terms, section 8.** The owner has decided that a private landlord chooses the time and tells the tenant, and the
   website now says so. The live section 8 agrees for landlords but is wrong for letting agents, whose tenants BSCJ
   contacts, and section 7 says something different again. New wording:
   `docs/session-2026-12-27/WORDING_FOR_APPROVAL.md`.
2. **Privacy page** is out of date. It describes an embedded Google booking form that no longer exists, and leaves out
   services that handle booking details. The live site has the same fault. Wording is in the same document. Still
   missing: ICO status, how the subcontractor receives website bookings and what they keep (there is no written agreement yet), and approval of how long records are kept.

**Not blocking, left off the site until confirmed:** a Gas Safe registration number and whose it is, insurance, years of
experience, agency prices. Terms have not been reviewed by a solicitor.

**Unrelated:** the business details needed on operational invoices are a separate setup task on the pilot.

## Next, not now: the second landlord choice

Branch `work/public-tenant-option`, commit `164e602`, is this candidate plus the two choices on `/book` and
`/landlords-and-homeowners`. The second choice is a plain link to the platform. This website sends the platform nothing
and holds no key to it.

The link appears only if `BSCJ_TENANT_REQUEST_ORIGIN` is set when the site is built. **Do not set it** until the platform
candidate has been released and accepted: `docs/TENANT_ARRANGING_CANDIDATE.md` on `work/tenant-arranging`.

## Configuration

- **`BSCJ_AGENCY_PAGE=1` is needed, on Production, before the merge.** It is read while the site is built. Without it the
  build shows the old-style private homepage and the agency pages are "not found" (checked: both builds work).
- Leave `BSCJ_PORTAL_URL` unset. "Agency login" then opens a page saying access is by arrangement.
- Nothing else changes. Existing Google, Upstash and Resend settings stay as they are.

## Release day

1. Apply any approved terms or privacy wording. Set `TERMS_VERSION` in `src/lib/booking/terms.ts` to **that day's date**
   (it is `2026-12-16` now). Leave `PREVIOUS_TERMS_VERSION` alone. Run tests, types, lint and build. If the release
   slips to another day, repeat this step.
2. Confirm GitHub's `main` is still `ea3ccdd`.
3. Add `BSCJ_AGENCY_PAGE` = `1` for Production in Vercel, project `bscj-gas-website`.
4. Push `work/public-booking` and merge it into GitHub's `main`. **Never push this computer's `main`**: it holds the
   unapproved change `6bd7c91` to hours and daily limit. The candidate does not contain it.
5. Wait for the Production deployment to be Ready.
6. Look, without choosing a time (choosing one places a real hold): the homepage on a phone and a computer, a printed QR
   card, the three `/book` links above, `/terms` showing that day's date, `/portal` not found.

A Preview build of the pushed branch uses the **real** calendar, so do not choose a time there either.

**To undo it:** Vercel, Deployments, the `ea3ccdd` Production deployment, Instant Rollback. There is no database.
Existing bookings are calendar entries and are not affected in either direction. Then remove `BSCJ_AGENCY_PAGE` before
any rebuild.

## Checks

All on this computer, with a fake calendar, fake storage and fake email. This is not proof about the live accounts.

- 807 tests, types and lint pass on `36e366a`. Production builds with the agency pages on and off.
- The checks from here down were made on `373fee5`. Only words changed after it.
- `node test/support/marketing-only-check.mjs`: 18 of 18, including one booking, one calendar entry of 45 minutes, no
  duplicate on repeat, every internal link working, nothing outside contacted.
- In a browser: home panel to confirmed booking on a 375px phone; six `/book` links; loading, no free dates, diary
  unavailable then retried, slot just taken; changing service while times load; no field or button hidden by the bars.
- Eight phone sizes from 320x568 to 430x932: the whole panel and its button are above the bottom bar.
- 15 pages at 320, 375, 390 with text at 200%, 768, 1280 and 1440: nothing runs off the side. Automated accessibility
  checks found one item, the orange in the BSCJ logo, which contrast rules exempt.
- Keyboard: no focused control hidden on the home, booking and landlord pages. Reduced motion: nothing moves.
- Not checked: a physical iPhone or Android phone, a screen reader, and the live accounts.

Pictures: `docs/session-2026-12-27/evidence/`. The round "N" in some corners is a development tool, not part of the site.
