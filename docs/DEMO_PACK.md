# Careers-fair demonstration pack (10 November 2026)

**Demonstration only.** Fictional agency, fictional data, throwaway local database. Not approval for a live customer launch, a deployment or the pilot migration.

## 1. Start it (laptop)

```bash
cd /Users/tegjot/Projects/bscj-gas-website   # the folder on branch v2-compliance-platform
npm run demo            # about a minute; leave the terminal open
```

Wait for the "DEMONSTRATION — fictional data" banner. Then open <http://127.0.0.1:3210/portal/login>.

| Who | Sign in at | Email |
| --- | --- | --- |
| Agency (Westfield Lettings (DEMO)) | `/portal/login` | `agent@demo.example.invalid` |
| Office | `/admin/login` | `admin@demo.example.invalid` |
| Engineer (phone form) | `/admin/login` | `engineer@demo.example.invalid` |
| Other agency (isolation check) | `/portal/login` | `other-agent@demo.example.invalid` |

Password for every account: `demo-password-not-a-secret`.

- **Restore the fixtures between demonstrations** (about 15 seconds, no restart; sign in again afterwards): `npm run demo:reset`
- **Stop:** Ctrl-C in the demo terminal, or `npm run demo:stop`.
- Dates are relative to the day you start or reset, so overdue and upcoming renewals stay believable. The sample certificate is a fixed drawing dated 20 October 2026 (see below).
- Nothing is connected: no email, calendar, payment or SMS. The database is an embedded loopback-only server that disappears on stop.

### On a physical phone
`127.0.0.1` on a phone is the phone itself, so it will not reach the laptop. It needs extra setup that has **not** been done or approved here: the laptop and phone on the same trusted Wi-Fi, the server bound to the laptop's LAN address (the harness binds `127.0.0.1` only), and the origin setting changed to match. That exposes an unauthenticated-looking dev server to the network, so do it only on a private network you trust, and never over a public tunnel. The simpler option is the browser's phone-size view on the laptop, or the PDF fallback.

## 2. The three-minute walkthrough (agency, signed in as the agency)

1. **Dashboard (30 s).** "This is the portfolio at a glance." Point to Overdue 2, Due within 60 days 5, No date on file 2. Open the first overdue row: 14 Orchard Close, a request already received.
2. **Property (30 s).** Click **14 Orchard Close**. Landlord, tenant, occupancy, certificate date, and the job already raised, on one page.
3. **Request work at a vacant property (60 s).** Portfolio, **18 Mason Way** (vacant, due in 9 days), **Book work**. Choose **Collect keys**; occupancy is already Vacant. Fill the holder, address and hours, **Book this work**. Land on the new job: "Access arranged — we will fix the appointment". Say: no tenant is invited and nobody has to schedule. (Alternatively choose **Key safe**: the code is stored encrypted and never shown to the agency.)
4. **Existing job (30 s).** Jobs list. Open **22 Foundry Lane** (keys, awaiting appointment) and **5 Canal Street** (appointment agreed with the tenant). Status words say what happens next.
5. **Completed example (30 s).** Portfolio, **16 Linden Grove**, open the job, **Open the certificate** (marked DEMO, NOT VALID), then Invoices, open **BSCJ-001000** and **Download the invoice** (DEMONSTRATION, nothing payable).

Run `npm run demo:reset` afterwards, because step 3 creates a job.

### Optional engineer segment (separate, keep it out of the main run)
Sign out, sign in as `engineer@demo.example.invalid`. Open **44 Pear Tree Drive** (today). Show the phone-width form (browser phone-size view): details, appliances, checks, signature, preview. Nothing is pre-answered. The generated sample PDF is the Linden Grove certificate from step 5.

## 3. Thirty-second introduction
"I'm a gas engineer in Wolverhampton. I've built a portal for letting agents so you stop chasing. You see every property and which certificates are due, request work for tenanted or empty properties, we coordinate access, and when it's done the certificate and invoice are in one place. Can I show you three minutes of it?"

## 4. Three discovery questions
1. How do you track which properties have gas safety certificates coming due, and who does the chasing?
2. When a property is empty, how do you currently get keys or access arranged for an engineer?
3. Where do certificates and invoices end up now, and how long does it take to find one when a landlord asks?

## 5. Follow-up message (do not send until you choose to)
> Hi [name], good to meet you at [event]. As promised, here's the short walkthrough of the agency portal: properties and renewals, requesting work (including empty properties and key access), and keeping certificates and invoices together. Happy to talk through how it would fit your portfolio, and what we'd need from you to try it with a handful of properties. Best, [your name]

## 6. Demonstrated now versus pending before real onboarding

**Demonstrated now (fictional data, local):** dashboard and renewals; portfolio and property records; requests for occupied and vacant properties; key collection and key-safe access without tenant scheduling; job progress and access status; a sample certificate and invoice; the phone certificate form.

**Say plainly, not yet:** email, calendar and payment services are not connected in this demo, so nothing is sent or paid. Online payment is not available; invoices state how they would be paid. The portal is not live for real agencies.

**Pending, kept separate:**
- Jagjeet's remaining appliance-policy decisions.
- Stage B real-email acceptance (inbox chosen; no resources created, nothing sent).
- First agency paying is a provisional preference, not a global billing change.
- Private `ACCESS_SECRET_KEY` setup, a fresh Neon restore branch and approval to release migration `0016` to the pilot.
- Live payments, agent pricing, legal entity, terms and VAT status, and other commercial details.

Do not promise guaranteed compliance, delivery already proven, live payments, unconfirmed pricing or immediate onboarding.

## 7. Portable fallback
`docs/demo/fallback/BSCJ-demo-walkthrough.pdf` — one PDF, opens offline, only fictional data: dashboard, property, vacant-access request and result, jobs and job progress, sample certificate and invoice, phone views, and the engineer form. Rebuild it with `npm run demo` in one terminal and `npm run demo:capture` in another (it restores the fixtures at the end). A one-off `DEMO_MAKE_CERT=1 npm run demo:capture` redraws the sample certificate with the real generator.

## 8. Known things that could interrupt the demo
- The first page after starting is slow (development build compiles on demand): click through the five pages once before you present.
- After `demo:reset` you are signed out; sign in again.
- Sign out of the agency before the engineer or office segment.
- The development build is not the production build; speed on the day is not representative.
