# Terms and privacy: wording for approval

27 December 2026. **Review draft. No page has been changed.** Text in **[square brackets]** is an unanswered fact and
must not be published. Not legal advice; neither page has been reviewed by a solicitor.

This replaces the two earlier proposals (`TERMS_TENANT_ACCESS_PROPOSAL.md` and `PRIVACY.md`, 22 to 24 December). The
earlier terms proposal treated private landlords like agencies. That was wrong and is withdrawn.

## What a private booking does today

1. The customer picks the date and time. It is confirmed at once. BSCJ does not arrange it.
2. "Tenant name" and "Tenant phone" appear for a landlord or letting agent. Both are **optional**. The note under the
   number says "So we can arrange access directly with them."
3. The website sends **nothing** to the tenant. The details go into the calendar entry and the email to BSCJ. Any
   contact is somebody at BSCJ doing it by hand.
4. The confirmation page and email tell the customer that someone aged 18 or over must let the engineer in. They do not
   mention the tenant.
5. A letting agent can use the same form, so the terms have to cover them too.

## Terms, section 8

### Now (the live site has the same words)

> **8. Access to the property**
>
> Someone aged 18 or over must be at the property to let the engineer in and to give access to the boiler, the gas meter
> and every gas appliance being checked. If you are a landlord, arranging that with your tenant is your responsibility.
>
> Please also tell us in advance about anything that affects getting to the property or the appliances — parking
> restrictions, key safes, gated access, pets, or an appliance that is boxed in.

### Proposed

> **8. Access to the property**
>
> Someone aged 18 or over must be at the property to let the engineer in and to give access to the boiler, the gas meter
> and every gas appliance being checked or serviced.
>
> **[Private landlords: paragraph A or B]**
>
> **If you are a letting agent**, give us the tenant's contact details and we will contact them to arrange or confirm the
> appointment. If nobody can be there, you can agree another way in with us beforehand, such as collecting keys or using
> an access code.
>
> Arranging an appointment does not guarantee access. We cannot make anyone agree to a visit or be at home. Section 14
> explains what happens if we cannot get in.
>
> Please also tell us in advance about anything that affects getting to the property or the appliances, such as parking
> restrictions, key safes, gated access, pets, or an appliance that is boxed in.

**A. The landlord tells the tenant**

> **If you are a private landlord**, you choose the appointment time when you book. Please tell your tenant about it and
> make sure that someone can let the engineer in. If you give us your tenant's details, we use them only if we need to
> reach them about the visit.

**B. BSCJ tells the tenant**

> **If you are a private landlord**, you choose the appointment time when you book. If you give us your tenant's details,
> we will contact them to confirm it, and tell you if we cannot reach them. You are still responsible for making sure
> that someone can let the engineer in. If you do not give us their details, please tell your tenant yourself.

B is a promise of work by hand on every such booking, because nothing in the website does it.

### Two lines that must match

- **Section 7**, second paragraph. Now: "If you are a landlord or letting agent booking on behalf of a tenant, give us the
  tenant's name and number so we can arrange access directly with them." Proposed: "If a tenant will be letting us in, you
  can give us their name and number when you book. Section 8 explains how we use them."
- **Section 16**, second point. Now: "Make sure someone aged 18 or over is there to let the engineer in." Proposed: add
  "unless you are a letting agent and have agreed another way in with us".

### Website lines to correct in the final candidate

Candidate `373fee5` says more than has been decided about private landlords. Words only; no design change.

| Where | Now | A | B |
| --- | --- | --- | --- |
| "Letting the engineer in", tenant box | "BSCJ contacts them about the appointment, so you do not have to pass messages on." | "Tell them the time you booked. You can give us their number in case we need to reach them." | "Give us their name and number and we will contact them to confirm the time. Someone still needs to be there." |
| Same section, "Nobody lives there" | "Talk to us before you book, so that we can agree how to get in." | "Someone aged 18 or over still needs to be there. If that is difficult, call us before you book." | Same as A |
| Booking form, under tenant phone | "So we can arrange access directly with them." | "In case we need to reach them about the visit." | "So we can confirm the appointment with them." |
| Question "Does someone need to be at the property?" | "...so we can arrange the visit directly with them." | Match A | Match B |

For a letting agent the form's note stays "So we can arrange access directly with them." The agency pages already match.

## Privacy page

### Where details really go (read from the code)

| Goes to | What |
| --- | --- |
| Google Calendar | Name, phone, email, type of customer, address, tenant name and phone, access notes, number of appliances, price, terms accepted, early-start request |
| Resend, then Google Workspace | Confirmation to the customer. Notice to BSCJ with contact, address, tenant and access details |
| Upstash | The held time and a random code; request counts by internet address. No name, email or phone |
| Postcodes.io | The postcode only |
| Vercel | Hosts the site. If an email fails, the log keeps the booking reference and reason only |
| Google's own booking page | Only if the customer uses the "Alternative booking page" link |

Access notes can include a key safe or gate code, because the form suggests it. Those codes then sit in the calendar and
in the email to BSCJ until somebody deletes them.

### Proposed wording (sections that change)

**What we collect**

> - **Booking details**: your name, telephone number, email address, whether you are a homeowner, landlord, letting agent
>   or tenant, the property address, the service you chose, the number of gas appliances where we need it, and any access
>   or parking notes. Notes may include a key safe or gate code if you choose to give us one.
> - **Tenant details**: if a tenant will be letting us in, the name and telephone number you give us for them.
> - **Your agreement**: the price, the version of our terms you accepted, and whether you asked us to start within the
>   cancellation period.
> - **Technical details**: your internet (IP) address, used for a few minutes to limit repeated requests and protect the
>   booking service.
> - **Enquiry details**: whatever you tell us when you call, message or email.
> - **Job records**: the results of the work and any certificate issued.

**Why we use it and our legal basis** (first item unchanged; the rest)

> - **To arrange access with a tenant**: contacting the person who will let us in. Legal basis: legitimate interests.
> - **To protect the booking service**: limiting repeated requests. Legal basis: legitimate interests.
> - **To meet our legal duties**: keeping the business records that tax law requires. Legal basis: legal obligation.
>   **[Gas safety records: BSCJ's own duty and reason, once an adviser confirms it.]**
> - **To answer your enquiries**: replying when you contact us. Legal basis: legitimate interests.

**If you give us a tenant's details**

> Please make sure they know you have done so and why. We use those details only to arrange access for the work you
> booked. **[How we contact them: phone, text, WhatsApp or email.]**

**Who else handles your information**

> When you book on this website, your details are saved as an appointment in our Google Calendar. If you gave us a
> tenant's details or access notes, they are saved with it. Our email is provided through Google Workspace.
>
> These companies help us run the website and take bookings:
>
> - **Vercel** hosts this website.
> - **Resend** sends your confirmation email and tells us about your booking.
> - **Upstash** holds your chosen time while you book and helps prevent misuse. We do not send it your name, email address
>   or telephone number.
> - **Postcodes.io** checks that a postcode exists and is in our area. We send it the postcode only.
>
> If you use our alternative booking page instead, that page belongs to Google and you give your details to Google
> directly. If you message us on WhatsApp, that conversation is handled by WhatsApp under its own terms.
>
> **[Engineer: what is shared, and the engineer's business relationship with BSCJ.]**
>
> **[Information handled outside the UK: which companies, where, and the protection in place.]**

**How long we keep it**

> If you do not finish booking, your chosen time is released after 30 minutes. Counts of repeated requests are kept for up
> to 10 minutes. **[Appointments, tenant details and booking emails: period.] [Access codes: period.] [Certificates:
> period.] [Accounting records: period.] [Enquiries that do not become bookings: period.]**

**Cookies**

> This website does not set cookies. If you follow a link to another service, such as Google or WhatsApp, that service may
> set its own.

Everything else stays: who we are, no selling or advertising use, your rights, how to complain, and changes. The "Last
updated" date becomes the release day. If advertising tools or customer lists are ever used, the page must change first.

### Facts still needed

1. **ICO**: is BSCJ SOLUTIONS LTD registered, or checked and exempt? The number, if there is one.
2. **Engineer**: how does the engineer's business work with BSCJ, and which customer details does it receive and keep? No
   name will be published.
3. **Retention**: how long each is really kept, and who deletes it: appointments and booking emails (with tenant details),
   access codes, certificates, accounting records, enquiries and WhatsApp messages.
4. **Tenants**: how BSCJ contacts them, and where any note of that is kept.
5. **Suppliers**: have the data terms with Google, Vercel, Resend and Upstash been accepted, and where do they hold data?
6. **Adviser**: who will check the legal basis wording? The page now says BSCJ must keep gas safety records for two years.
   In the 1998 Regulations that duty is written for landlords.

## Once approved

Apply the wording, archive nothing new (the live `2026-08-31` terms are already archived), set `TERMS_VERSION` and the
privacy date to the real release day, rerun the checks, and report the exact final commit.
