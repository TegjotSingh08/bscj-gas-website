# Privacy page: what is wrong and proposed wording

23 December 2026. **A draft for the owner. `src/app/privacy/page.tsx` has not been changed.** Its text is the same as
on the live site, so the live site has these gaps too. The data flows were read from the code of this branch. The
settings inside Google, Resend, Upstash, Postcodes.io and Vercel were not looked at. This is not legal advice.

Anything in **[square brackets]** must be confirmed by the owner before it is published.

## Where the page and the website differ

| # | The page says (line in `page.tsx`) | What the website does | Evidence |
| --- | --- | --- | --- |
| 1 | Booking uses "Google Calendar Appointment Scheduling", and details are typed into Google's form (105) | BSCJ's own form takes the booking and creates an entry in BSCJ's Google Calendar. Google's page is only an emergency link when live times cannot load | `src/app/api/book`, `src/lib/google/calendar.ts`, `components/booking/BookingFallback.tsx` |
| 2 | An "embedded Google booking calendar may set cookies" (167) | There is no embedded calendar. The site sets no cookies and stores nothing in the browser | No use of cookies, local or session storage in `src` |
| 3 | Names Google, Vercel and WhatsApp only (105 to 122) | Also uses Resend, Upstash and Postcodes.io, below | `src/lib/email/send.ts`, `src/lib/kv`, `src/lib/address/postcodes-io.ts` |
| 4 | Does not mention internet (IP) addresses | Counts requests by IP address to stop misuse: 60 seconds for viewing times, 10 minutes for holding, booking and postcode checks | `src/lib/booking/rate-limit.ts` |
| 5 | Collects "number and type" of appliances (48) | The form asks for the number only | `components/booking/DetailsForm.tsx` |
| 6 | Omits the rest of the booking record | Also records customer type, the price, the terms version accepted, and any request to start within the cancellation period | `src/app/api/book` |
| 7 | Does not say who receives the details to do the work | The page says nothing about whether the engineer is part of BSCJ or a separate business | Owner to confirm |
| 8 | BSCJ must keep gas safety records for two years, "legal obligation" (79) | The two-year duty in the 1998 Regulations is placed on the landlord. Whether BSCJ has a duty of its own needs checking | Adviser to confirm |
| 9 | Accounting records are kept six years; enquiries deleted "once no longer needed" (129) | Nothing in the website deletes calendar entries, emails or enquiries. Whether it is done by hand is unknown | No deletion in code |
| 10 | No ICO registration number | Recorded as unconfirmed | `src/lib/business.ts`, `legal.icoRegistrationNumber` |

## Where booking details go

| Service | What it receives | How long |
| --- | --- | --- |
| Google Calendar | Name, phone, email, customer type, address, tenant name and phone, access notes, number of appliances, price, terms accepted | No automatic deletion. **[actual period]** |
| Resend | The confirmation to the customer; a notification to BSCJ with contact, address, access and tenant details | **[Resend's setting]** |
| Google Workspace | Those emails when they arrive, and replies | **[actual period]** |
| Upstash | A random code for the held time; a random code linked to the calendar entry after booking; request counts by IP address; postcode results. No name, email or phone | 30 minutes; 1 hour; 60 seconds or 10 minutes; 24 hours |
| Postcodes.io | The postcode only, sent by our server | **[their policy]** |
| Vercel | Runs the site, so handles every request. If an email fails, the site logs the booking reference and the reason only | **[Vercel log period]** |

## Proposed wording

**What we collect** (replace the first item, add the last two)

> **Booking details**: your name, telephone number, email address, whether you are a homeowner, landlord or agent, the
> property address, the number of gas appliances, and any access or parking notes you give us.
>
> **Your agreement**: the price, the version of our terms you accepted, and whether you asked us to start
> within the cancellation period.
>
> **Technical details**: your internet (IP) address, used for a short time to limit repeated requests and
> protect the booking service.

**Who else handles your information** (replace the section)

> When you book on this website, your details are saved as an appointment in our Google Calendar. If you gave us a
> tenant's details, they are saved with it. Our email is provided through Google Workspace.
>
> These companies help us run the website and take bookings:
>
> - **Vercel** hosts this website.
> - **Resend** sends your confirmation email and tells us about your booking.
> - **Upstash** holds your chosen time while you book, and helps prevent misuse. We do not send it your name, email
>   address or telephone number.
> - **Postcodes.io** checks that a postcode exists and is in our area. We send it the postcode only.
>
> **[We share the details needed for the visit with the Gas Safe registered engineer who carries out the work.
> Confirm: is the engineer part of BSCJ or a separate business?]**
>
> **[Some of these companies may handle information outside the UK. Confirm where, and on what terms.]**
>
> If you message us on WhatsApp, that conversation is handled by WhatsApp under its own terms.

**How long we keep it** (replace the section; do not publish until the periods are real)

> A held time is released after 30 minutes if you do not book. Records of repeated requests are kept for up to
> 10 minutes. **[Appointments and booking emails: period.] [Certificates: period and reason.] [Accounting records:
> confirm six years is what happens.] [Enquiries that do not become bookings: period.]**

**Cookies** (replace the section)

> This website does not set cookies. If you follow a link to another service, such as Google or WhatsApp, that
> service may set its own.

**Our legal basis** (change one item)

> **[To meet our legal duties: list only duties that are BSCJ's own, once confirmed.]**

**Tenants.** "Only to arrange access for the safety check" also has to cover a boiler service. Suggested: "only to
arrange access for the work you booked". How tenants are contacted depends on question 3 in [`CLAIMS.md`](CLAIMS.md).

## Facts to confirm

1. Is the engineer part of BSCJ SOLUTIONS LTD or a separate business that receives customers' details? Do not
   publish a name.
2. Is BSCJ SOLUTIONS LTD registered with the ICO, and what is the number?
3. How long are appointments, booking emails, certificates, accounts and unanswered enquiries really kept, and who deletes them?
4. Are data processing terms accepted with Google, Vercel, Resend and Upstash, and where do they hold data?
5. Who checks the legal basis wording, especially the two-year rule?

**When the wording is approved:** change the page and `lastUpdated` in `src/lib/business.ts` together.

**Before the portal is used:** revisit the page. The portal also uses Neon (records), Vercel Blob (files), Stripe
(payments), Twilio (text messages, if turned on) and 7-day recovery notes in Upstash that contain customer details.

## Added 24 December 2026

The owner confirmed that BSCJ contacts tenants to arrange appointments. The page says tenant details are used "only to
arrange access", which matches. Still to confirm: **[how tenants are contacted (phone, text, WhatsApp, email), who does
it, and where any record of those calls or messages is kept]**. The agency system also stores key-collection details and
access codes. That is not part of this website, and must be added to the page before agencies use it.

The office dashboard being built separately adds two things to that list, neither live: a page that reads website
bookings back from Google Calendar for the office, and a record of how a call to a tenant went (one of four fixed
answers, no free text). They are listed in `docs/OWNER_DASHBOARD.md` on the system branch.
