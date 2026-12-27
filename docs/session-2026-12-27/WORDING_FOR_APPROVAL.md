# Terms and privacy: wording for approval

> **Applied on `release/public-website`, 27 December 2026.** What was published and what was left out is in
> `docs/PUBLIC_RELEASE_CANDIDATE.md`. This file is the working history.

27 December 2026, updated the same day with the owner's answers. **Review draft. The terms and privacy pages have not
been changed.** Text in **[square brackets]** is an unanswered fact and
must not be published. Not legal advice; neither page has been reviewed by a solicitor.

**Confirmed by the owner:** the engineer works with BSCJ as a subcontractor, with no written agreement yet; there is no formal deletion process
today; routine information should be reviewed at around one year (a proposal, not yet in force); and private landlords get
two choices, "I'll choose a time and arrange access" or "Ask BSCJ to arrange a time with my tenant". Only the first is on
this website. **ICO: not answered. Nothing here claims registration or exemption.**

This replaces the two earlier proposals (`TERMS_TENANT_ACCESS_PROPOSAL.md` and `PRIVACY.md`, 22 to 24 December). The
earlier terms proposal treated private landlords like agencies. That was wrong and is withdrawn.

## What a private booking does today

1. The customer picks the date and time. It is confirmed at once. BSCJ does not arrange it.
2. "Tenant name" and "Tenant phone" appear for a landlord or letting agent. Both are **optional**. The note under the
   number says "In case we need to reach them about the visit." A letting agent sees "So we can arrange access directly
   with them."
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
> **If you are a private landlord**, you choose the appointment time when you book. Please tell your tenant about it and
> make sure that someone can let the engineer in. If you give us your tenant's details, we use them only if we need to
> reach them about the visit.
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

The other version, where BSCJ confirms the time with a private landlord's tenant, is withdrawn: the owner has chosen that
the landlord does it.

### Extra terms, only if "Ask BSCJ to arrange a time with my tenant" is switched on

Do not publish these with this release. They need an adviser as well as the owner, because they say when the contract
starts and how the 14-day right to cancel works when the date is chosen later.

> **If you ask us to arrange a time with your tenant**, sending the request does not book an appointment or reserve a time.
> We check it and then contact your tenant, using the details you give us, so that they can choose a time. The appointment
> is confirmed when they choose one, and we email you the date. You are the customer and you pay the price shown when you
> sent the request. Your tenant does not. You can withdraw the request, free of charge, by calling or messaging us.
> **[When the contract is made, and how the cancellation period is counted: adviser.]**

### Two lines that must match

- **Section 7**, second paragraph. Now: "If you are a landlord or letting agent booking on behalf of a tenant, give us the
  tenant's name and number so we can arrange access directly with them." Proposed: "If a tenant will be letting us in, you
  can give us their name and number when you book. Section 8 explains how we use them."
- **Section 16**, second point. Now: "Make sure someone aged 18 or over is there to let the engineer in." Proposed: add
  "unless you are a letting agent and have agreed another way in with us".

### Website lines corrected

Done in `36e366a`. Words only, no design change.

| Where | Now says |
| --- | --- |
| "Letting the engineer in", tenant box | The landlord tells the tenant the time, and can give a number in case BSCJ needs to reach them |
| Same section, "Nobody lives there" | Someone aged 18 or over still needs to be there; call first if that is difficult |
| Booking form, under tenant phone | "In case we need to reach them about the visit." Letting agents keep the old note, which is right for them |
| Question "Does someone need to be at the property?" | Matches the above |

## Privacy page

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

### The subcontractor

**Confirmed:** the engineer works with BSCJ as a subcontractor. There is **no written agreement**. They have their own login
to the platform. The login was checked, read only, on 27 December: it has the restricted engineer role.

| Channel | What it carries | Does the engineer see it? |
| --- | --- | --- |
| Platform login (pilot) | For **assigned jobs only**: address, time, service, reference; customer's and tenant's name and phone; access note; key details while the job is open; the gas safety record. **Not** prices, invoices, email addresses or other customers | Yes |
| Website calendar entry | Customer name, phone, email and type; address; tenant name and phone; access notes; appliances; **price**; terms and early-start lines | **Not confirmed** |
| Booking notice email to BSCJ | The same contact, address, tenant and access details | **Not confirmed**, only if forwarded |
| Calls, texts, WhatsApp | Not recorded anywhere | **Not confirmed** |

**Website bookings are not on the platform**, so the login does not explain how the engineer learns about them. That has to
be answered before the privacy page can be exact.

**Goes further than needed:** finished jobs stay readable for good, and a code typed into the ordinary access note is not
hidden or encrypted. Details and suggestions: `docs/ENGINEER_ACCESS_REVIEW.md` on `work/tenant-arranging`.

**Data-protection role: not decided.** "Subcontractor" does not settle it. If they only act on BSCJ's instructions with
customers' information, the law requires a written contract, and there is none. A draft for review is
`docs/SUBCONTRACTOR_AGREEMENT_DRAFT.md` on the same branch.

### How tenants are contacted

- **This website:** no message goes to a tenant. BSCJ may ring or message by hand if there is a problem.
- **Agency jobs, and the new landlord request if it is switched on:** BSCJ emails a private booking link, or staff send a
  prepared message themselves. The platform records that contact was made and when. It does not send texts or WhatsApps.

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
> booked. We may call or message them if there is a problem with the visit.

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
> **The engineer.** The work is carried out by an engineer who works with us as a subcontractor. We give them what they need
> for your visit: the address, the time, the service, access instructions, and a name and number to call. **[Anything else
> they receive, such as through a shared calendar. Their data-protection role, once decided.]**
>
> **[Information handled outside the UK: which companies, where, and the protection in place.]**

**How long we keep it**

> If you do not finish booking, your chosen time is released after 30 minutes. Counts of repeated requests are kept for up
> to 10 minutes. **[Then the approved periods from the table below. Until they are approved and somebody is carrying them
> out, the page should say: "We do not yet have fixed periods for everything else. You can ask us to delete your details,
> and we will tell you if there is something we have to keep, and why."]**

**Cookies**

> This website does not set cookies. If you follow a link to another service, such as Google or WhatsApp, that service may
> set its own.

Everything else stays: who we are, no selling or advertising use, your rights, how to complain, and changes. The "Last
updated" date becomes the release day. If advertising tools or customer lists are ever used, the page must change first.

## How long to keep things: proposal for approval

**Nothing is deleted automatically today, and nothing here switches that on.** "Review" means a person looks and decides.
A review is put off while there is an unpaid invoice, a complaint, a claim or unfinished work.

| Information | Proposal | Why |
| --- | --- | --- |
| Key-safe and gate codes | Remove when the job ends. Today the platform hides them from the engineer at that point but still stores them | No use afterwards, and the most harmful if seen |
| Access notes, key holders, tenant name and number | Review 12 months after the visit | The owner's one-year figure. Covers a follow-up or the next yearly check |
| Calendar entries, booking emails, WhatsApp messages | Review 12 months after the visit | They hold copies of the same details, so clearing one place is not enough |
| Enquiries and requests that never became a visit | Review 12 months after the last contact | Same |
| Customer name, address and job record | While they are a customer, then with their invoices | Needed to make sense of invoices and certificates |
| Gas safety certificates | Keep at least 2 years **[adviser: longer, and whose duty]** | Landlords must keep each record for 2 years. BSCJ's own duty is not confirmed |
| Invoices, payments, refunds | Keep 6 years from the end of the financial year **[accountant to confirm]** | Usual company tax record period |
| Complaints, disputes, failed access evidence | Keep until settled, then 6 years **[adviser]** | Usual time limit for contract claims |
| Terms accepted, cancellations, who did what and when | Keep with the invoice it belongs to | Evidence of what was agreed |

**Renewals.** Each yearly check is a new job with its own certificate and invoice. It never replaces or removes last
year's. The one-year review clears contact details that are no longer needed, not certificates or accounts.

### Facts still needed

1. **ICO**: is BSCJ SOLUTIONS LTD registered, or checked and exempt? The number, if there is one.
2. **Subcontractor**: how do they get the details of a website booking (shared calendar, forwarded email, call or message)?
   What do they keep outside the platform, and for how long? Is the contract with them personally or with a company?
3. **Retention**: yes or no to the table above, and who does the review.
4. **Suppliers**: have the data terms with Google, Vercel, Resend and Upstash been accepted, and where do they hold data?
5. **Adviser**: who will check the legal basis wording? The page now says BSCJ must keep gas safety records for two years.
   In the 1998 Regulations that duty is written for landlords.

## Once approved

Apply the wording, archive nothing new (the live `2026-08-31` terms are already archived), set `TERMS_VERSION` and the
privacy date to the real release day, rerun the checks, and report the exact final commit.
