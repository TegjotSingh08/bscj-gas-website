# B2B website repositioning: assessment, preview and release checklist

15 December 2026. Branch `v2-compliance-platform`. **Nothing has been deployed, no DNS changed, no live data touched.** The separate BSCJ acquisition repository was not opened.

## 1. Architecture assessment

One Next.js application serves everything. Public pages sit in `src/app/(site)`; the private areas are `/portal` (agency), `/engineer`, `/admin` (office), `/schedule` (tenants) and `/pay`. Postgres (Drizzle, migrations 0001 to 0021) is the operational record; Google Calendar is availability only; Resend sends email; Stripe handles payments, all switched off by default.

| Area | Implemented | Demonstrated | Live-verified |
| --- | --- | --- | --- |
| Public V1 site and self-booking | Yes | Yes | Yes (pilot) |
| Agency portal (portfolio, import, renewals, jobs, invoices) | Yes | Locally, fictional data | Pilot accounts only |
| Engineer portal (phone certificate record) | Yes | Locally | One pilot submission |
| Admin portal (allocation, certificate review/release, invoices, billing) | Yes | Locally | Partly on the pilot |
| Tenant self-scheduling | Yes | Locally | First journey seen 21 Sep |
| Email delivery, sandbox payment, calendar/Redis holds, SMS | Built | **Stubs only** | **No** (Stage B proposed, not run) |
| Online card payment, monthly invoice emailing | Built or partly built | Stub / sandbox | **No**; launch workflow is manual PDF |

Authentication: Auth.js credentials, scrypt hashes, role in the database. `middleware.ts` is only a cookie-presence gate; **every private page and action re-checks a verified session, role and organisation**. Agency data is scoped by organisation in the data layer (integration tests cover rival-agency refusal). Accounts are opened by BSCJ and each user sets a password from an emailed link; `/account/forgot` handles recovery; there is no open registration.

## 2. What changed in this branch

A single switch, `BSCJ_AGENCY_PAGE=1`, publishes the B2B site. **With it absent the public site is exactly the existing private-customer site** (checked: homepage unchanged, seven sitemap URLs, new routes answer 404). It is read at build time, so the homepage, navigation and pages always agree; turning it on is the variable plus a redeploy.

When on:

- B2B homepage with the line "Your entire property portfolio. One gas safety solution."
- `/letting-agents` (existing URL, now the estate-agency page, indexable and in the sitemap), `/portfolio-management`, `/how-it-works`, `/gas-safety-and-boiler-servicing`, `/landlords-and-homeowners`, `/about` (B2B version), `/commercial-enquiries`, `/request-a-demo`, `/agency-login`.
- Header: Agency login and Request a demo always visible; mobile menu keeps "Book a certificate" for individuals. `/book`, `/gas-safety-certificate-wolverhampton`, `/contact`, `/privacy`, `/terms` and all URLs are unchanged, so organic booking and SEO are preserved.
- Real portal screenshots (`public/demo/`) from the demonstration environment, each captioned "Demonstration data", fictional agency.
- Entity wording (revised): BSCJ Gas & Heating is the service brand; BSCJ SOLUTIONS LTD operates the platform and customer relationship. No other business is named publicly, and no registration or insurance is attributed to BSCJ SOLUTIONS LTD. Delivery line: "We coordinate your gas safety inspections and boiler servicing, with work carried out by Gas Safe registered engineers."
- No testimonials, customers, portfolio sizes, savings or agency prices. Not-yet-available items (online payment, monthly invoicing, self-registration, automatic tenant reminders) are listed on `/portfolio-management`.
- Demonstration request is a prefilled `mailto:` plus phone and WhatsApp. No form, so no new data collection, backend or privacy surface.

Revised 15 December: the public marketing guard test is restored without exceptions. **Flag for you:** `/terms` and `/privacy` still do not name the provider; if contract wording ever needs the actual provider identified, that is a separate, deliberate change. Engineer profiles, certificates and internal records are untouched.

## 3. Portal access: recommendation

Keep the portal at `/portal` on the existing domain for now. One origin means one session cookie, the existing origin validation and email links already work, and the middleware gate already covers it. A `portal.` subdomain is worth doing later (cleaner separation, cookie scoping, easier WAF rules), but it needs DNS, `BSCJ_APP_ORIGIN`, cookie domain and email-link changes, and a re-test of sign-in and set-password flows. It is not a launch blocker.

- Agencies: "Agency login" in the header and `/agency-login` lead to `/portal/login`, which is `noindex`.
- Engineers and office staff use `/admin/login`. It is deliberately **not linked** from the public site; staff bookmark it. This avoids advertising a privileged entry point.
- No localhost, test credentials or demo data are exposed. The demo banner only appears when `BSCJ_DISPOSABLE_DB=1`.

## 4. Preview

```bash
BSCJ_AGENCY_PAGE=1 npm run build && BSCJ_AGENCY_PAGE=1 npx next start -p 3055
```

Open http://localhost:3055. For a shareable preview, set `BSCJ_AGENCY_PAGE=1` on a Vercel **Preview** environment only (not Production) and deploy a branch preview. Do that only when you approve it.

## 5. Release checklist (nothing below is done unless ticked)

**Website**
- [ ] You review the preview and approve wording.
- [ ] Solicitor review of terms (open since August).
- [ ] Confirm what BSCJ may say about Gas Safe, insurance and ICO registration for the company (none are confirmed for BSCJ SOLUTIONS LTD; the site makes no such claim).
- [ ] Set `BSCJ_AGENCY_PAGE=1` on Production and redeploy.
- [ ] Submit the updated sitemap to Search Console; check redirects and canonicals.

**V2 portal, before onboarding a real agency**
- [ ] Neon restore point; apply migrations through 0021 with `npm run db:release-check` then `db:migrate` (`docs/RELEASE_HANDOVER.md`).
- [ ] Confirm Vercel environment variables, origin (`BSCJ_APP_ORIGIN`) and deployed commit.
- [ ] Stage B acceptance: real email delivery to a controlled inbox, calendar and Redis against test resources. Stub success is **not** evidence of delivery.
- [ ] Live payment stays off (`BSCJ_PAYMENTS_ENABLED` unset) until a company account and Stage C are approved; sandbox success is not live payment.
- [ ] Single-job payment terms (not supplied) and company bank account.
- [ ] Agency pricing agreed per agency; configured in BSCJ, not published.
- [ ] Create admin and engineer accounts; configure each agency's import profile from its real export; open the agency account and test password set and recovery.
- [ ] Owner decisions still open: CP12 renewal policy, landlord address required or not, phone-only tenants, two appliance-policy questions.

**Not decided by this work:** deployment, DNS, migration of live data, sending any email or text.

Wording note: portal functionality is described as "Available to demonstrate" (shown locally with fictional data). There is no evidence of real customer use on the marketing pages, and none is claimed.
