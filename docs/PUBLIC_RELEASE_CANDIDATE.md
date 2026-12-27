# Public website: final release version

27 December 2026. **Prepared, not published.** Publishing needs the owner's approval of the rollout.

| | |
| --- | --- |
| Branch | `release/public-website` (on this computer only) |
| Made from | `750cecb` (approved design, phone layout, private booking) and `5c46770` (eight a day held at the moment of confirming), plus the terms and privacy wording |
| Live now | `main` at `ea3ccdd`, released 31 August 2026 |
| Terms and privacy date | **27 December 2026.** If it goes live on another day, change `TERMS_VERSION` in `src/lib/booking/terms.ts` and `lastUpdated` in `src/lib/business.ts` to that day |

Tenant arranging, the agency portal and the office platform are not in it and it does not need them.

## Terms and privacy: what changed

- **Terms 7, 8 and 16:** a private landlord chooses the time and tells their tenant; BSCJ contacts a letting agent's tenant.
  They used to contradict each other.
- **Terms 5 and 23:** "three services" (it said two), and the cancellation form covers whichever service was booked.
- **Privacy:** no longer describes an embedded Google form that was removed. Names every company that handles a booking,
  says a subcontracted engineer is given the booking details, says some information is handled abroad, and says plainly
  that there is no fixed period or automatic deletion for everything else.
- **Left out on purpose:** ICO status, insurance, a Gas Safe number, any deletion promise. Not reviewed by a solicitor.

The live terms stay readable at `/terms/2026-08-31`. Nobody's existing booking changes.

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

**Unchanged, checked by comparison with the live commit:** prices, appointment lengths, hours, the limit of eight, notice,
30-minute holds, calendar, duplicate protection, email and all dependencies. **Changed:** the limit is now also held at the
moment of confirming (`DAILY_LIMIT_RELEASE.md`). `/book` and `/book?src=qr` still
open on the £45 certificate.

## Which page an advert should open

| Advert is about | Address |
| --- | --- |
| Gas safety certificate, CP12 | `/gas-safety-certificate-wolverhampton` |
| Boiler service | `/gas-safety-and-boiler-servicing` |
| Prices, or both together | `/landlords-and-homeowners` |
| Straight to booking | `/book`, `/book?product=boiler-service`, `/book?product=cp12-boiler-service` |

No further landing page is needed.

## Next, not now: the second landlord choice

Branch `work/public-tenant-option`, commit `164e602`, is this candidate plus the two choices on `/book` and
`/landlords-and-homeowners`. The second choice is a plain link to the platform. This website sends the platform nothing
and holds no key to it.

The link appears only if `BSCJ_TENANT_REQUEST_ORIGIN` is set when the site is built. **Do not set it** until the platform
candidate has been released and accepted: `docs/TENANT_ARRANGING_CANDIDATE.md` on `work/tenant-arranging`.

## Configuration

- **`BSCJ_AGENCY_PAGE=1` is needed, on Production, before the merge.** It is read while the site is built. Without it the
  build shows the old-style private homepage and the agency pages are "not found" (checked: both builds work).
- `BSCJ_PORTAL_URL` is the platform's bare https address. Set it, for Production, only when the platform with the one login page is live. "Login" then opens it directly. Unset, "Login" opens a page saying access is by arrangement.
- Nothing else changes. Existing Google, Upstash and Resend settings stay as they are.

## Release day

1. If it is not 27 December, change the two dates above. Leave `PREVIOUS_TERMS_VERSION` alone. Run tests, types, lint and
   build.
2. Confirm GitHub's `main` is still `ea3ccdd`.
3. Add `BSCJ_AGENCY_PAGE` = `1` for Production in Vercel, project `bscj-gas-website`.
4. Push `release/public-website` and merge it into GitHub's `main`. **Never push this computer's `main`**: it holds the
   unapproved change `6bd7c91` to hours and daily limit. The candidate does not contain it.
5. Wait for the Production deployment to be Ready.
6. Look, without choosing a time (choosing one places a real hold): the homepage on a phone and a computer, a printed QR
   card, the three `/book` links above, `/terms` showing that day's date, `/portal` not found.

A Preview build of the pushed branch uses the **real** calendar, so do not choose a time there either.

**To undo it:** Vercel, Deployments, the `ea3ccdd` Production deployment, Instant Rollback. There is no database. If the
platform has by then been told `BSCJ_WEBSITE_DAY_PLACES=shared-1`, close tenant arranging and clear that first.
Existing bookings are calendar entries and are not affected in either direction. Then remove `BSCJ_AGENCY_PAGE` before
any rebuild.

## Checks

All on this computer, with a fake calendar, fake storage and fake email. This is not proof about the live accounts.

- The combined code was tested before the wording was added (835 tests), and the branch was confirmed identical to it.
- After the wording: 838 tests, types, lint and the production build with the agency pages on. `marketing-only-check.mjs`
  18 of 18, including one booking, one calendar entry and one customer email.
- Home, booking, terms, old terms and privacy open at phone and computer width with no sideways scrolling or page errors.
- Layout, large text, keyboard and accessibility checks were made on `373fee5`. No page design has changed since.
- Not checked: a physical phone, a screen reader, and the live accounts.

Pictures: `docs/session-2026-12-27/evidence/`.
