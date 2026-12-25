# Where BSCJ stands, and the January launch plan

25 December 2026. This replaces older status lists where they differ. "Built" means the code exists. "Tested here" means
it passed on this computer with made-up data. **"Live" means it was seen working on the real services**, and very little is.

## In short

- **The system can take one small agency from first import to a paid invoice.** Every step is built and tested here.
- **What holds up January is decisions and live checks, not features.** Most are the owner's and small: prices, terms, policies.
- **The pilot runs `a0ddcc1`**, accepted by the owner on 25 December.
- **A newer version is ready on this computer and is not on the pilot.** It needs one database change first (`0022`). See `RELEASE_CANDIDATE_2026-12-25.md`.

## Progress by area

| Word used | Meaning |
| --- | --- |
| **Built** | The code exists |
| **Tested here** | It passed on this computer with made-up data |
| **On the pilot** | That code is deployed there. It does not mean anybody has used it |
| **Accepted live** | Somebody saw it work on the real services |
| **Waiting for a decision** | It works, but must not be used until BSCJ decides something |

| Area | State | Still open |
| --- | --- | --- |
| Public website and booking | Accepted live | The new agency pages wait for approval and a terms date |
| Office sign-in and dashboard; list of website bookings | Accepted live, 25 December | |
| Agency portal, import, renewals, jobs, certificates, invoices | On the pilot | Nobody outside BSCJ has used it |
| Tenant picks a time by link | On the pilot | A real email arriving |
| Booking many properties, record downloads, second sign-in step | On the pilot | Real use |
| Agreed prices for an agency | On the pilot. Waiting for a decision | The prices themselves |
| Engineer and phone certificate screens | On the pilot | An engineer using it on a real visit |
| Certificate review and release | On the pilot. Waiting for a decision | Three engineer questions; one real release |
| Invoices: single, monthly, void, payment recorded | On the pilot. Waiting for a decision | Business details and terms entered live |
| Google Calendar on the pilot | On the pilot | One real appointment made, moved and cancelled |
| Backup | A restore point exists | A real restore has never been tried |
| **Website bookings know whose calendar they are in.** The office cannot pretend to move one, and can check it against the entry | Tested here | Next pilot release |
| **Mark a website booking as a test**, and undo it | Tested here | Next pilot release |
| **Approved further work goes on the draft invoice**, once, at the approved amount | Tested here | Next pilot release. If the agency approved it and somebody else is billed, it waits until that payer's agreement is recorded |
| **Email the agency** about an approval, a visit it must unblock, or a cancellation | Tested here | Next pilot release; one real email |
| **Renewal follow-up**: one agency's due work, then request it for them | Tested here | Next pilot release. No reminder timetable is agreed |
| Failed sign-ins in the audit log | Tested here | Next pilot release |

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
| 2 | ~~Security key added, then the new version released to the pilot~~ Done and accepted, 25 December | |
| 3 | The agency's prices, or "list prices" | Owner |
| 4 | Business details on the pilot: legal name, footer, how to pay | Owner |
| 5 | Who is invoiced, and monthly terms agreed in writing | Owner and agency |
| 6 | Insurance confirmed in BSCJ SOLUTIONS LTD's name, and which Gas Safe registration the work is done under | Owner |
| 7 | Privacy: the ICO registration number, the privacy wording, how long records and key-safe codes are kept, and what BSCJ and the agency each do with tenant details. **Before the first tenant's details are entered** | Owner |
| 8 | One real email received and one real calendar appointment made and cancelled | Claude, once approved |
| 9 | Engineer's answers: which boiler details are required; when "N/A" is allowed; what to record when a check cannot be done | Engineer |

**2. Settle before the first month ends**

- Payment terms for single-job invoices. Without them those invoices cannot be issued.
- What to do for a tenant with no email, and whether BSCJ holds agency keys.
- CP12 renewal interval, and who is reminded.
- When to email an agency and when to ring. The office can now do both; nothing goes by itself.
- Who pays for further work the agency approved when the landlord is billed for the job. It is held, not charged, until the payer's agreement is recorded. Decide what evidence is enough, ideally in the agency agreement.
- Whether engineers should see the amount they may spend without asking. Today they ring the office.

**3. Worth doing next, after a real agency has used it**

- Invoice further work finished after its job was already invoiced. Today the Invoices page lists it, to deal with by hand.
- Block the time in this office's calendar when a website booking is added. Today do that by hand.
- Let the office email the monthly invoice from the system.
- Copy the two old certificate and invoice generators somewhere safe. They exist on one computer only.

## Risks to know about

| Risk | What happens | What to do |
| --- | --- | --- |
| **Further work holds the job open** | A job is not finished, so not invoiced, until the extra work is done, declined or withdrawn | Settle it the same week. If it will take longer, withdraw it and book it as its own job. In the next version, finished work goes on that job's draft invoice |
| **The second step is locked with the server key** | Adding `ACCESS_SECRET_KEY` after turning it on locks that account out | Add the key first. The way back is in `OPERATIONS_SECURITY.md` |
| **On the pilot today, moving an added website booking does not move it on the website** | The office would show a time the customer does not have | Do not move or cancel an added website booking there. The next version refuses, and shows how to do it |
| **One person knows the system** | A fault on a visit day has nobody else to deal with it | Keep `OPERATIONS_RUNBOOK.md` printed |

## January plan for the first agency

| When | What | Done when |
| --- | --- | --- |
| **Before the new year** | Sign-in, security key and first release: done. Release the next version (`PILOT_RECOVERY.md`, part C). Enter Business details | The owner sees Renewal follow-up, and turns on the second step |
| **First week** | One real email and one real calendar appointment, to BSCJ's own addresses. Add the two website bookings. Engineer's three answers | Each is seen arriving, then tidied away |
| **Second week** | One complete rehearsal by the owner and the engineer: a BSCJ-owned or willing property, on the engineer's own phone, to a reviewed certificate | A certificate and an invoice the owner would be happy to send |
| **Second or third week** | Meet the agency: `AGENCY_MEETING_CHECKLIST.md`. Agree prices, who pays and tenant contact. Preview its export together | Agreed in writing |
| **Then** | Privacy items settled. Import, set prices, invite one user, and start with **three to five properties** | The first certificate is released and opened by the agency |
| **End of the first month** | Prepare the monthly invoice and send the PDF by hand | Paid and recorded |

**Who to look for:** a newer, independent agency with 20 to 150 managed properties, a spreadsheet, and nobody whose job is
compliance. The offer is that BSCJ looks after the gas dates and the tenants. They keep the software they have.

**Do not start if** the certificate has not been checked by the engineer, insurance is not confirmed, or a real email has not been seen to arrive.

## How this was checked

**The version on the pilot (`a0ddcc1`)**, on this computer before release: 2,866 unit tests, 856 database tests, build, and 30
browser checks. After release the pilot's pages, refusals and record counts were checked and the owner signed in.

**The next version**, on this computer, with made-up data:

- **After the final operational review:** 2,897 unit tests and 616 related database tests pass (54 for billing and the website calendar, 562 for everything beside them). The complete database suite was not repeated.
- 2,895 unit tests, types, lint (no errors, one old warning) and the production build pass on the final code.
- The complete database suite passed once after everything was joined: **918 of 918**. After it, one protection was added (a
  website booking with no source record is never treated as ours); the 220 tests around bookings, access and calendars were run
  again and pass. Wording and page layout changed after that, not rules.
- Browser: the 17 dashboard checks, the 13 feature checks, and a new journey: renewal requested for an agency; a website booking
  moved in its own calendar, checked, then confirmed here; further work priced, asked about by one email, one item approved and one
  declined; the visit finished; the draft at £45.00 + £120.00 = £165.00.
- Things going wrong on purpose: two people pressing at once; an old page; an answer, price, address or agency changing after an
  email was queued; a send nobody can be sure of; a calendar that cannot be read; another agency and an engineer trying each page.
- The new pages and the draft invoice fit a 320-pixel phone at double text size, and the agency dashboard no longer scrolls sideways.
  Four older pages still do so by 2 to 36 pixels at that size: engineer's job, renewals, records and one agency's page.

**Not checked:** any real email, calendar, file storage or phone, for either version. The steps are ready in `EXTERNAL_ACCEPTANCE.md`.

### Faults found and fixed on the way

| Was | Now |
| --- | --- |
| Password guessing at sign-in had no limit | 20 tries per account and 60 per place in ten minutes |
| A signed-in session could be renewed for ever | It ends eight hours after signing in |
| An engineer's access could not be stopped | **Engineers**, open them, **Stop access** |
| If agreed prices could not be read, a job was fixed at the full price | The booking is refused, with "try again" |
| Moving a visit within a day could lose the new confirmation email | Each time gets its own |
| A visit waiting on further work could not go to another engineer | It can |
| An added website booking could be moved here while its real entry stayed put | Refused, with the way to do it (next version) |
| The description box on an invoice line was one letter wide on a laptop | It has its own row (next version) |

Failed sign-ins were not in the audit log when this was released. They are in the next version: a few lines an hour for each real account, never what was typed.
