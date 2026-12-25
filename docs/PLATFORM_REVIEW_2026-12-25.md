# Where BSCJ stands, and the January launch plan

25 December 2026. This replaces older status lists where they differ. "Built" means the code exists. "Tested here" means
it passed on this computer with made-up data. **"Live" means it was seen working on the real services**, and very little is.

## In short

- **The system can take one small agency from first import to a paid invoice.** Every step is built and tested here.
- **What holds up January is decisions and live checks, not features.** Most are the owner's and small: prices, terms, policies.
- **Nothing built since `f010415` is on the pilot yet.** Its database is ready (22 of 22 changes, 25 December).

## Progress by area

| Area | State | Still open |
| --- | --- | --- |
| Public website and booking | Live | The new agency pages wait for approval and a terms date |
| Agency portal: properties, renewals, jobs, certificates, invoices | Tested here | Nobody outside BSCJ has used it |
| Agency onboarding and spreadsheet import | Tested here | One real export, with the agency on screen |
| Tenant picks a time by link | Tested here | A real email arriving |
| Booking many properties at once | New, tested here | 25 at a time |
| Agreed prices for an agency | New, tested here | The prices themselves |
| Further work: found, priced, approved | New, tested here | Not invoiced by itself (see Risks) |
| Property register and certificate downloads | New, tested here | Real file storage |
| Cancellation email to the tenant | New, tested here, off unless ticked | Agencies are not emailed |
| Adding a website booking to the jobs | New, tested here | Two real bookings wait to be added |
| Office, engineer and phone certificate screens | Tested here | An engineer using it on a real visit |
| Certificate review, release and correction | Tested here | One real release; three engineer questions |
| Invoices: single, monthly, void, payment recorded | Tested here | Business details and terms entered live |
| Google Calendar on the pilot | Tested here with a stand-in | One real appointment made, moved and cancelled |
| Owner dashboard | Tested here | On the pilot after the next release |
| Security: roles, agency separation, audit log, sign-in limits, second step, stopping lost phones | Tested here | Turn on the second step after the security key is added |
| Backup | A restore point exists | A real restore has never been tried |

## Left out on purpose

| Not built | Why | When to look again |
| --- | --- | --- |
| Route planning, several engineers, live tracking | There is one engineer | A second engineer |
| Online card payment for agencies | Needs a decision and a reviewed code change | Agencies ask |
| Automatic renewal reminders, texts, WhatsApp | Needs a policy, a provider and permission from tenants | After the first agency's first month |
| Fixflo and PayProp links | Nobody has asked. The register download covers handing data over | A paying agency asks |
| Reading old PDFs and scans | Unreliable for safety records | Not planned |
| What a boiler service includes | Not confirmed by BSCJ | When confirmed |

## What is outstanding, in order

**1. Stops the first paying agency**

| | Needs | Who |
| --- | --- | --- |
| 1 | ~~Sign-in on the pilot confirmed~~ Done, 25 December | |
| 2 | Security key added, then the new version released to the pilot | Owner, then Claude once approved |
| 3 | The agency's prices, or "list prices" | Owner |
| 4 | Business details on the pilot: legal name, footer, how to pay | Owner |
| 5 | Who is invoiced, and monthly terms agreed in writing | Owner and agency |
| 6 | Insurance confirmed in BSCJ SOLUTIONS LTD's name, and which Gas Safe registration the work is done under | Owner |
| 7 | One real email received and one real calendar appointment made and cancelled | Claude, once approved |
| 8 | Engineer's answers: which boiler details are required; when "N/A" is allowed; what to record when a check cannot be done | Engineer |

**2. Settle before the first month ends**

- Payment terms for single-job invoices. Without them those invoices cannot be issued.
- What to do for a tenant with no email, and whether BSCJ holds agency keys.
- CP12 renewal interval, and who is reminded.
- ICO registration number, how long records are kept, and the privacy wording.
- Whether agencies want an email when a visit is cancelled.
- Whether engineers should see the amount they may spend without asking. Today they ring the office.

**3. Worth doing next, after a real agency has used it**

- Invoice approved further work from the job, instead of by hand.
- Email the agency when it has something to answer. Today it sees it only when it signs in.
- Let the office email the monthly invoice from the system.
- Copy the two old certificate and invoice generators somewhere safe. They exist on one computer only.

## Risks to know about

| Risk | What happens | What to do |
| --- | --- | --- |
| **Further work holds the job open** | A job is not finished, so not invoiced, until the extra work is done, declined or withdrawn | Settle it the same week. If it will take longer, withdraw it and book it as its own job |
| **The second step is locked with the server key** | Adding `ACCESS_SECRET_KEY` after turning it on locks that account out | Add the key first. The way back is in `OPERATIONS_SECURITY.md` |
| **The pilot is one step behind** | Its screens are the old ones until the next release | Take no bookings on it until step 2 above |
| **Changes in the office do not reach the website's calendar** | A website booking moved in the office stays at the old time there, if the two calendars differ | Change both until the calendar is shared |
| **One person knows the system** | A fault on a visit day has nobody else to deal with it | Keep `OPERATIONS_RUNBOOK.md` printed |

## January plan for the first agency

| When | What | Done when |
| --- | --- | --- |
| **Before the new year** | Confirm sign-in. Add the security key. Release the new version to the pilot. Enter Business details | The owner sees the new dashboard, and turns on the second step |
| **First week** | One real email and one real calendar appointment, to BSCJ's own addresses. Add the two website bookings. Engineer's three answers | Each is seen arriving, then tidied away |
| **Second week** | One complete rehearsal by the owner and the engineer: a BSCJ-owned or willing property, on the engineer's own phone, to a reviewed certificate | A certificate and an invoice the owner would be happy to send |
| **Second or third week** | Meet the agency: `AGENCY_MEETING_CHECKLIST.md`. Agree prices, who pays and tenant contact. Preview its export together | Agreed in writing |
| **Then** | Import, set prices, invite one user, and start with **three to five properties** | The first certificate is released and opened by the agency |
| **End of the first month** | Prepare the monthly invoice and send the PDF by hand | Paid and recorded |

**Who to look for:** a newer, independent agency with 20 to 150 managed properties, a spreadsheet, and nobody whose job is
compliance. The offer is that BSCJ looks after the gas dates and the tenants. They keep the software they have.

**Do not start if** the certificate has not been checked by the engineer, insurance is not confirmed, or a real email has not been seen to arrive.

## How this was checked

On this computer, with made-up data, after everything was joined:

- 2,866 unit tests and 856 database tests pass, types are clean, lint has no errors, and the production build completes.
  After the database run only page layout, form labels and documents changed.
- Browser: the 17 dashboard checks, and 13 new ones that go through every new feature as the owner, an agency and an
  engineer. They include pressing twice, an old page, a used sign-in code, and people opening pages that are not theirs.
- No database change was needed for any of it. The 22 already on the pilot are enough.
- New pages fit a 320-pixel phone. At double text size on that width, the agency's dashboard still scrolls sideways and
  four other pages do so slightly.

**Not checked:** any real email, calendar, file storage or phone. Nothing was sent, deployed or changed live.

### Faults found and fixed on the way

| Was | Now |
| --- | --- |
| Password guessing at sign-in had no limit | 20 tries per account and 60 per place in ten minutes |
| A signed-in session could be renewed for ever | It ends eight hours after signing in |
| An engineer's access could not be stopped | **Engineers**, open them, **Stop access** |
| If agreed prices could not be read, a job was fixed at the full price | The booking is refused, with "try again" |
| Moving a visit within a day could lose the new confirmation email | Each time gets its own |
| A visit waiting on further work could not go to another engineer | It can |

Failed sign-ins are limited but not listed in the audit log.
